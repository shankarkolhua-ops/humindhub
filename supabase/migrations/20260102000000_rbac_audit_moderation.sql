-- HumindHub platform core: roles & permissions, account lifecycle, audit log, generalised reports,
-- appeals, notifications, and fixes to privilege holes in the initial schema.
--
-- Design rules enforced here (not in the UI):
--   * Every privileged action goes through a SECURITY DEFINER function that checks a permission AND
--     writes an audit_log row in the same transaction. Staff have no direct write path to other
--     users' rows, so an unaudited privileged change is impossible from the API.
--   * Staff permissions only apply to sessions at AAL2 (2FA verified). A stolen password alone does
--     not unlock the Control Centre.
--   * Moderation never hard-deletes. Content is hidden/removed (reversible on appeal); only owners
--     delete their own content.
--   * There is no RLS path that lets any staff role read private messages.

-- ---------------------------------------------------------------------------------------------
-- 1. Roles
-- ---------------------------------------------------------------------------------------------
alter table profiles drop constraint profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('super_admin', 'admin', 'moderator', 'contributor', 'user'));

alter table profiles
  add column status text not null default 'active'
    check (status in ('active', 'suspended', 'banned', 'deactivated')),
  add column suspended_until timestamptz,
  add column visibility text not null default 'public' check (visibility in ('public', 'members')),
  add column onboarded boolean not null default true,
  add column last_seen_at timestamptz;

create function role_rank(r text) returns int language sql immutable as $$
  select case r when 'super_admin' then 4 when 'admin' then 3 when 'moderator' then 2
                when 'contributor' then 1 else 0 end
$$;

create table role_permissions (
  role text not null,
  permission text not null,
  primary key (role, permission)
);
insert into role_permissions (role, permission)
select r, p from (values
  -- moderator
  ('moderator', 'reports.review'), ('moderator', 'content.moderate'), ('moderator', 'users.view'),
  ('moderator', 'users.suspend'), ('moderator', 'moderation.history'), ('moderator', 'stories.feature'),
  -- admin
  ('admin', 'reports.review'), ('admin', 'content.moderate'), ('admin', 'users.view'),
  ('admin', 'users.suspend'), ('admin', 'moderation.history'), ('admin', 'stories.feature'),
  ('admin', 'users.view_email'), ('admin', 'users.ban'), ('admin', 'roles.assign_basic'),
  ('admin', 'categories.manage'), ('admin', 'analytics.view'), ('admin', 'system.view'),
  ('admin', 'audit.view'), ('admin', 'appeals.review'), ('admin', 'tickets.view'),
  ('admin', 'privacy.request'),
  -- super admin
  ('super_admin', 'reports.review'), ('super_admin', 'content.moderate'), ('super_admin', 'users.view'),
  ('super_admin', 'users.suspend'), ('super_admin', 'moderation.history'), ('super_admin', 'stories.feature'),
  ('super_admin', 'users.view_email'), ('super_admin', 'users.ban'), ('super_admin', 'roles.assign_basic'),
  ('super_admin', 'categories.manage'), ('super_admin', 'analytics.view'), ('super_admin', 'system.view'),
  ('super_admin', 'audit.view'), ('super_admin', 'appeals.review'), ('super_admin', 'tickets.view'),
  ('super_admin', 'privacy.request'), ('super_admin', 'roles.assign_all'), ('super_admin', 'privacy.approve')
) v(r, p);

alter table role_permissions enable row level security;
create policy "permissions readable" on role_permissions for select using (true);

-- Permission check. Staff permissions require a 2FA-verified (aal2) session.
create function has_perm(p text) returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (
    select 1 from profiles pr join role_permissions rp on rp.role = pr.role
     where pr.id = auth.uid() and pr.status = 'active' and rp.permission = p)
$$;

-- Kept for compatibility with the initial schema's policies; now means "can moderate content".
create or replace function is_admin() returns boolean language sql stable security definer
set search_path = public as $$ select has_perm('content.moderate') $$;

-- Can the current user create content? Expired suspensions lapse automatically.
create function can_write() returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid()
     and (status = 'active' or (status = 'suspended' and suspended_until is not null and suspended_until <= now())))
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Audit log (append-only)
-- ---------------------------------------------------------------------------------------------
create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,                -- no FK: the record must survive account deletion
  actor_username text,
  actor_role text,
  category text not null check (category in ('moderation', 'user', 'role', 'content', 'system', 'privacy', 'account')),
  action text not null,
  target_type text,
  target_id text,
  target_user_id uuid,
  reason text check (char_length(reason) <= 1000),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on audit_log (created_at desc);
create index on audit_log (target_user_id, created_at desc);
create index on audit_log (category, created_at desc);

create function audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_no_update before update or delete on audit_log
  for each row execute function audit_log_immutable();
create trigger audit_log_no_truncate before truncate on audit_log
  for each statement execute function audit_log_immutable();

create function write_audit(p_category text, p_action text, p_target_type text, p_target_id text,
  p_target_user uuid, p_reason text, p_meta jsonb default '{}') returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_name text; v_role text;
begin
  select username, role into v_name, v_role from profiles where id = auth.uid();
  insert into audit_log (actor_id, actor_username, actor_role, category, action, target_type, target_id,
                         target_user_id, reason, metadata)
  values (auth.uid(), v_name, v_role, p_category, p_action, p_target_type, p_target_id, p_target_user,
          left(p_reason, 1000), coalesce(p_meta, '{}'))
  returning id into v_id;
  return v_id;
end $$;

alter table audit_log enable row level security;
create policy "audit read" on audit_log for select to authenticated using (
  (select has_perm('audit.view'))
  or (category = 'moderation' and (select has_perm('moderation.history'))));

-- Role changes are always logged, including ones made directly in the SQL editor (actor = null).
create function log_role_change() returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.role is distinct from old.role then
    insert into audit_log (actor_id, category, action, target_type, target_id, target_user_id, metadata)
    values (auth.uid(), 'role', 'role.changed', 'profile', new.id::text, new.id,
            jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  return new;
end $$;
create trigger profiles_role_audit after update of role on profiles
  for each row execute function log_role_change();

-- ---------------------------------------------------------------------------------------------
-- 3. Profiles: privacy, usernames, onboarding
-- ---------------------------------------------------------------------------------------------
create function reserved_username(u text) returns boolean language sql immutable as $$
  select lower(u) = any (array['admin','administrator','root','system','support','help','humindhub',
    'moderator','mod','staff','official','security','api','settings','stories','write','null',
    'undefined','login','signup','explore','notifications','privacy','terms','about'])
$$;

create function check_username() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' or new.username is distinct from old.username) and reserved_username(new.username) then
    raise exception 'That username is reserved.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_username_check before insert or update of username on profiles
  for each row execute function check_username();

create function username_available(u text) returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce(u ~ '^[a-z0-9_]{3,20}$', false) and not reserved_username(u)
     and not exists (select 1 from profiles where username = u)
$$;

-- Robust profile creation: sanitise metadata, avoid collisions instead of failing sign-up.
create or replace function handle_new_user() returns trigger language plpgsql security definer
set search_path = public as $$
declare
  base text; u text; n int := 0; ok boolean := true; nm text;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', ''), '[^a-zA-Z0-9_]', '', 'g'));
  if base !~ '^[a-z0-9_]{3,20}$' or reserved_username(base) then
    base := 'user' || substr(replace(new.id::text, '-', ''), 1, 8);
    ok := false;
  end if;
  u := base;
  while exists (select 1 from profiles where username = u) loop
    n := n + 1; u := left(base, 16) || n::text; ok := false;
  end loop;
  nm := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Member'), 40);
  insert into profiles (id, username, name, onboarded) values (new.id, u, nm, ok);
  insert into members (conversation_id, user_id) select id, new.id from conversations where is_group;
  return new;
end $$;

-- Column-level privileges: last_seen_at and suspended_until are never readable by other users.
revoke select, insert, update, delete on profiles from anon, authenticated;
grant select (id, username, name, bio, avatar_url, role, status, visibility, created_at) on profiles to anon, authenticated;
grant update (username, name, bio, avatar_url, visibility, onboarded) on profiles to authenticated;

drop policy "profiles read" on profiles;
create policy "profiles read" on profiles for select using (
  id = (select auth.uid())
  or (select has_perm('users.view'))
  or (status not in ('deactivated', 'banned') and (visibility = 'public' or (select auth.uid()) is not null)));

-- Own full profile, including private fields.
create function my_profile() returns profiles language sql stable security definer
set search_path = public as $$ select * from profiles where id = auth.uid() $$;

-- Coarse last-seen (hour granularity, at most one write per hour per user).
create function touch_last_seen() returns void language sql security definer
set search_path = public as $$
  update profiles set last_seen_at = date_trunc('hour', now())
   where id = auth.uid() and (last_seen_at is null or last_seen_at < date_trunc('hour', now()))
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Fix privilege holes in the initial schema
-- ---------------------------------------------------------------------------------------------
-- (a) Owners could un-hide moderated posts, and could change kind/user_id. Restrict columns.
revoke update on posts from anon, authenticated;
grant update (category, title, body, area, status, media_url, media_type, media_name) on posts to authenticated;
drop policy "posts update" on posts;
drop policy "posts delete" on posts;
create policy "posts update own" on posts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "posts delete own" on posts for delete to authenticated using (user_id = (select auth.uid()));

-- (b) Message authors could move a message into a conversation they are not a member of by
--     updating conversation_id. Only body/edited may change. Staff can no longer delete DMs.
revoke update on messages from anon, authenticated;
grant update (body, edited) on messages to authenticated;
drop policy "messages delete" on messages;
create policy "messages delete own" on messages for delete to authenticated using (user_id = (select auth.uid()));

-- (c) Comments: moderation hides instead of deleting.
alter table comments add column hidden boolean not null default false;
revoke update on comments from anon, authenticated;
drop policy "comments read" on comments;
drop policy "comments delete" on comments;
create policy "comments read" on comments for select using (
  not hidden or user_id = (select auth.uid()) or (select has_perm('content.moderate')));
create policy "comments delete own" on comments for delete to authenticated using (user_id = (select auth.uid()));

-- (d) Suspended / banned / deactivated accounts cannot create content (restrictive = AND-ed).
create policy "active posts" on posts as restrictive for insert to authenticated with check ((select can_write()));
create policy "active comments" on comments as restrictive for insert to authenticated with check ((select can_write()));
create policy "active messages" on messages as restrictive for insert to authenticated with check ((select can_write()));
create policy "active likes" on likes as restrictive for insert to authenticated with check ((select can_write()));
create policy "active follows" on follows as restrictive for insert to authenticated with check ((select can_write()));

-- (e) Uploads: block HTML/SVG and other active content types in the public bucket.
update storage.buckets set allowed_mime_types = array[
  'image/png','image/jpeg','image/gif','image/webp','image/avif',
  'video/mp4','video/webm','video/quicktime','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav',
  'application/pdf','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
] where id = 'media';

-- ---------------------------------------------------------------------------------------------
-- 5. Reports (any content type) — table shape generalised, old rows preserved
-- ---------------------------------------------------------------------------------------------
alter table reports alter column post_id drop not null;
alter table reports
  add column target_type text,
  add column target_id uuid,
  add column target_user_id uuid references profiles(id) on delete set null,
  add column category text not null default 'other' check (category in ('spam','abuse','hate','harassment',
    'misinformation','plagiarism','copyright','political','sexual','violence','privacy','other')),
  add column evidence_url text check (evidence_url is null or (evidence_url ~ '^https?://' and char_length(evidence_url) <= 500)),
  add column status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  add column handled_by uuid references profiles(id) on delete set null,
  add column handled_at timestamptz,
  add column resolution text check (char_length(resolution) <= 1000);
update reports r set target_type = 'post', target_id = r.post_id,
  target_user_id = (select user_id from posts where id = r.post_id);
alter table reports alter column target_type set not null, alter column target_id set not null;
alter table reports add constraint reports_target_type_check
  check (target_type in ('post', 'comment', 'story', 'story_comment', 'profile'));
delete from reports a using reports b
 where a.ctid < b.ctid and a.reporter_id = b.reporter_id and a.target_type = b.target_type and a.target_id = b.target_id;
create unique index reports_one_per_target on reports (reporter_id, target_type, target_id);
create index on reports (status, created_at desc);
create index on reports (target_user_id);

drop policy "reports admin read" on reports;
drop policy "reports admin delete" on reports;
create policy "reports read" on reports for select to authenticated using (
  reporter_id = (select auth.uid()) or (select has_perm('reports.review')));
revoke update, delete on reports from anon, authenticated;

-- Generic per-user rate limit for tables whose owner column is not user_id.
create function rate_limit_by() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; who uuid;
begin
  who := (to_jsonb(new) ->> tg_argv[0])::uuid;
  execute format('select count(*) from %I where %I = $1 and created_at > now() - ($2 || '' seconds'')::interval',
                 tg_table_name, tg_argv[0]) into n using who, tg_argv[2];
  if n >= tg_argv[1]::int then raise exception 'Rate limit reached. Please slow down.'; end if;
  return new;
end $$;
create trigger rl_reports before insert on reports for each row execute function rate_limit_by('reporter_id', '20', '3600');

-- ---------------------------------------------------------------------------------------------
-- 6. Appeals
-- ---------------------------------------------------------------------------------------------
create table appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  audit_id bigint not null unique references audit_log(id),
  message text not null check (char_length(message) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending', 'upheld', 'overturned')),
  reviewer_id uuid references profiles(id) on delete set null,
  response text check (char_length(response) <= 1000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index on appeals (status, created_at);
alter table appeals enable row level security;
revoke insert, update, delete on appeals from anon, authenticated;
create policy "appeals read" on appeals for select to authenticated using (
  user_id = (select auth.uid()) or (select has_perm('appeals.review')));

-- Moderation decisions about me, without revealing which staff member acted.
create function my_moderation_actions() returns table (
  id bigint, action text, target_type text, target_id text, reason text, created_at timestamptz,
  appeal_status text)
language sql stable security definer set search_path = public as $$
  select a.id, a.action, a.target_type, a.target_id, a.reason, a.created_at, ap.status
    from audit_log a left join appeals ap on ap.audit_id = a.id
   where a.target_user_id = auth.uid() and a.category = 'moderation'
     and a.action in ('content.hidden', 'user.suspended', 'user.banned', 'story.removed')
   order by a.created_at desc limit 100
$$;

create function submit_appeal(p_audit_id bigint, p_message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_row audit_log;
begin
  select * into v_row from audit_log where id = p_audit_id;
  if v_row.id is null or v_row.target_user_id is distinct from auth.uid() or v_row.category <> 'moderation'
     or v_row.action not in ('content.hidden', 'user.suspended', 'user.banned', 'story.removed') then
    raise exception 'You can only appeal moderation decisions about your own account or content.';
  end if;
  if v_row.created_at < now() - interval '60 days' then raise exception 'The 60-day appeal window has closed.'; end if;
  insert into appeals (user_id, audit_id, message) values (auth.uid(), p_audit_id, trim(p_message))
  returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'You have already appealed this decision.';
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7. Notifications
-- ---------------------------------------------------------------------------------------------
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  actor_id uuid references profiles(id) on delete cascade,
  type text not null check (type in ('follow', 'comment', 'story_comment', 'reply', 'recommend', 'moderation', 'appeal')),
  target_type text,
  target_id text,
  preview text check (char_length(preview) <= 160),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc);
alter table notifications enable row level security;
revoke insert, update on notifications from anon, authenticated;
grant update (read_at) on notifications to authenticated;
create policy "notifications own read" on notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications own update" on notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications own delete" on notifications for delete to authenticated using (user_id = (select auth.uid()));
alter publication supabase_realtime add table notifications;

create function notify(p_user uuid, p_type text, p_target_type text, p_target_id text, p_preview text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, actor_id, type, target_type, target_id, preview)
  select p_user, auth.uid(), p_type, p_target_type, p_target_id, left(p_preview, 160)
   where p_user is not null and p_user is distinct from auth.uid()
$$;

create function on_follow_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin perform notify(new.following_id, 'follow', 'profile', new.follower_id::text, null); return new; end $$;
create trigger follows_notify after insert on follows for each row execute function on_follow_notify();

create function on_comment_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify((select user_id from posts where id = new.post_id), 'comment', 'post', new.post_id::text, new.body);
  return new;
end $$;
create trigger comments_notify after insert on comments for each row execute function on_comment_notify();

-- ---------------------------------------------------------------------------------------------
-- 8. Sessions & account lifecycle (self-service)
-- ---------------------------------------------------------------------------------------------
create function my_sessions() returns table (
  id uuid, created_at timestamptz, last_active timestamptz, user_agent text, ip_hint text, aal text, current boolean)
language sql stable security definer set search_path = public, auth as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at),
         left(s.user_agent, 200),
         -- coarse network hint only: /24 for IPv4, /48 for IPv6
         case when s.ip is null then null when family(s.ip) = 4 then host(set_masklen(s.ip, 24)) || '/24'
              else host(set_masklen(s.ip, 48)) || '/48' end,
         s.aal::text, s.id::text = (auth.jwt() ->> 'session_id')
    from auth.sessions s
   where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
   order by 3 desc
$$;

-- Revoking deletes the session and its refresh tokens; that device's current access token stays
-- valid until it expires (jwt_expiry, 1 hour), after which it cannot refresh.
create function revoke_session(p_session uuid) returns void language plpgsql security definer
set search_path = public, auth as $$
begin
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end $$;

create function has_verified_mfa(p_user uuid) returns boolean language sql stable security definer
set search_path = public, auth as $$
  select exists (select 1 from auth.mfa_factors where user_id = p_user and status = 'verified')
$$;

create function deactivate_my_account() returns void language plpgsql security definer set search_path = public as $$
begin
  if has_verified_mfa(auth.uid()) and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Verify your two-factor code first.';
  end if;
  update profiles set status = 'deactivated' where id = auth.uid() and status = 'active';
  if not found then raise exception 'Only active accounts can be deactivated.'; end if;
end $$;

create function reactivate_my_account() returns void language sql security definer set search_path = public as $$
  update profiles set status = 'active' where id = auth.uid() and status = 'deactivated'
$$;

-- Permanent deletion. Cascades to profile, posts, comments, stories, messages, follows, bookmarks,
-- notifications. Files in storage are removed by the client first (storage API enforces ownership).
create function delete_my_account(p_confirm text) returns void language plpgsql security definer
set search_path = public, auth as $$
declare v_role text;
begin
  if p_confirm is distinct from 'DELETE' then raise exception 'Type DELETE to confirm.'; end if;
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if has_verified_mfa(auth.uid()) and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Verify your two-factor code first.';
  end if;
  select role into v_role from profiles where id = auth.uid();
  if v_role = 'super_admin' and (select count(*) from profiles where role = 'super_admin') <= 1 then
    raise exception 'You are the last super admin. Appoint another super admin first.';
  end if;
  -- Minimal record: no username or email is retained.
  insert into audit_log (actor_id, category, action, target_type, target_id)
  values (null, 'account', 'account.deleted', 'profile', null);
  delete from auth.users where id = auth.uid();
end $$;

create function export_my_data() returns jsonb language sql stable security definer
set search_path = public, auth as $$
  select jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('email', email, 'created_at', created_at, 'last_sign_in_at', last_sign_in_at,
                 'email_confirmed_at', email_confirmed_at) from auth.users where id = auth.uid()),
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'posts', coalesce((select jsonb_agg(to_jsonb(x)) from posts x where user_id = auth.uid()), '[]'),
    'comments', coalesce((select jsonb_agg(to_jsonb(x)) from comments x where user_id = auth.uid()), '[]'),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('conversation_id', conversation_id, 'body', body,
                      'created_at', created_at)) from messages where user_id = auth.uid()), '[]'),
    'following', coalesce((select jsonb_agg(p.username) from follows f join profiles p on p.id = f.following_id
                  where f.follower_id = auth.uid()), '[]'),
    'bookmarked_posts', coalesce((select jsonb_agg(post_id) from bookmarks where user_id = auth.uid()), '[]'),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('target_type', target_type, 'target_id', target_id,
                      'category', category, 'status', status, 'created_at', created_at)) from reports
                      where reporter_id = auth.uid()), '[]'),
    'moderation_decisions', coalesce((select jsonb_agg(to_jsonb(m)) from my_moderation_actions() m), '[]')
  )
$$;

-- Support tickets get a status.
alter table support_tickets add column status text not null default 'open' check (status in ('open', 'closed'));
drop policy "tickets admin read" on support_tickets;
create policy "tickets read" on support_tickets for select to authenticated using (
  (select has_perm('tickets.view')) or (user_id is not null and user_id = (select auth.uid())));
revoke update, delete on support_tickets from anon, authenticated;
