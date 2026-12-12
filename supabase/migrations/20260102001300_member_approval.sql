-- Member approval: a new account waits until staff approve it.
--
-- Reading stays open to everyone (see 20260102001200_public_reading.sql). An account that is waiting
-- ('pending') or was not approved ('rejected') can sign in, read, edit its own profile, save posts,
-- report content, contact support, and export or delete its data. It cannot post, comment, like,
-- follow, message, create or join groups, publish stories or upload files.
--
-- Every member write path already requires can_write(), which only passes for status 'active' (or a
-- lapsed suspension), so the new statuses are refused there without touching each policy. The one
-- write path that did not check it, uploads to the public 'media' bucket, gets the check below.

-- 1. Statuses. New accounts start as 'pending'; existing accounts keep their status.
alter table profiles drop constraint profiles_status_check;
alter table profiles add constraint profiles_status_check
  check (status in ('pending', 'active', 'suspended', 'banned', 'deactivated', 'rejected'));
alter table profiles alter column status set default 'pending';

-- 2. Accounts that were never approved are visible only to themselves and to staff who can view
--    users. Written as an allow-list, so a status added later is hidden until someone decides otherwise.
--    "Members only" profiles are for approved members: a waiting account sees them as a visitor would,
--    so signing up is not a way around that privacy setting.
create function is_approved() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status not in ('pending', 'rejected'))
$$;
drop policy "profiles read" on profiles;
create policy "profiles read" on profiles for select using (
  id = (select auth.uid())
  or (select has_perm('users.view'))
  or (status in ('active', 'suspended') and (visibility = 'public' or (select is_approved()))));

-- 3. New accounts no longer join the starter study rooms at sign-up (members can read a room's
--    messages); they join when approved. Otherwise unchanged from 20260102000600_study_groups.sql.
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
  return new;
end $$;

-- 4. Uploads to the public media bucket need an account that can write (approved, not suspended).
--    Chat attachments already require it.
create policy "media upload active" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'media' or public.can_write());

-- 5. Who may approve: Super Admin and Admin (2FA session required, as for every staff permission).
insert into role_permissions (role, permission) values ('super_admin', 'users.approve'), ('admin', 'users.approve')
on conflict do nothing;

-- 6. Account notices (approved / not approved) come from HumindHub, not from a named staff member.
alter table notifications drop constraint notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('follow', 'comment', 'story_comment', 'reply', 'recommend', 'moderation', 'appeal', 'account'));

create function join_starter_rooms(p_user uuid) returns void language sql security definer
set search_path = public as $$
  insert into members (conversation_id, user_id)
  select id, p_user from conversations where is_group and auto_join
  on conflict do nothing
$$;
revoke execute on function join_starter_rooms(uuid) from public, anon, authenticated;

-- 7. The join-request queue: accounts with a verified email that are waiting (or were not approved).
--    Oldest first, so people are seen in the order they asked.
create function admin_join_requests(p_status text default 'pending', p_limit int default 50, p_offset int default 0)
returns table (id uuid, username text, name text, bio text, email text, onboarded boolean, status text,
  created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = public, auth as $$
declare show_email boolean := has_perm('users.view_email');
begin
  perform require_perm('users.approve');
  if p_status not in ('pending', 'rejected') then raise exception 'Unknown status.'; end if;
  return query
  select p.id, p.username, p.name, p.bio,
         case when show_email then u.email::text else null end,
         p.onboarded, p.status, p.created_at, count(*) over ()
    from profiles p join auth.users u on u.id = p.id
   where p.status = p_status and u.email_confirmed_at is not null
   order by p.created_at asc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create function admin_pending_count() returns bigint language plpgsql stable security definer
set search_path = public, auth as $$
begin
  perform require_perm('users.approve');
  return (select count(*) from profiles p join auth.users u on u.id = p.id
           where p.status = 'pending' and u.email_confirmed_at is not null);
end $$;

-- 8. Approve or reject. A rejected account can be approved later if that was a mistake.
create function admin_approve_user(p_user uuid) returns void language plpgsql security definer
set search_path = public, auth as $$
declare st text; v_confirmed timestamptz;
begin
  perform require_perm('users.approve');
  select p.status, u.email_confirmed_at into st, v_confirmed
    from profiles p join auth.users u on u.id = p.id where p.id = p_user for update of p;
  if st is null then raise exception 'Account not found.'; end if;
  if st not in ('pending', 'rejected') then raise exception 'This account is not waiting for approval.'; end if;
  if v_confirmed is null then raise exception 'This person has not verified their email yet.'; end if;
  if not outranks(p_user) then raise exception 'You can only act on accounts below your role.'; end if;
  update profiles set status = 'active' where id = p_user;
  perform join_starter_rooms(p_user);
  perform write_audit('user', 'user.approved', 'profile', p_user::text, p_user, null,
                      jsonb_build_object('previous_status', st));
  insert into notifications (user_id, actor_id, type, target_type, preview)
  values (p_user, null, 'account', 'account',
          'Your account is approved. Welcome! You can now post, reply, message and join study groups.');
end $$;

create function admin_reject_user(p_user uuid, p_reason text) returns void language plpgsql security definer
set search_path = public as $$
declare st text;
begin
  perform require_perm('users.approve');
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  select status into st from profiles where id = p_user for update;
  if st is null then raise exception 'Account not found.'; end if;
  if st <> 'pending' then raise exception 'This account is not waiting for approval.'; end if;
  if not outranks(p_user) then raise exception 'You can only act on accounts below your role.'; end if;
  update profiles set status = 'rejected' where id = p_user;
  -- The reason is for staff (audit log); the person gets a neutral notice.
  perform write_audit('user', 'user.rejected', 'profile', p_user::text, p_user, p_reason);
  insert into notifications (user_id, actor_id, type, target_type, preview)
  values (p_user, null, 'account', 'account',
          'Your request to join was not approved. You can still read everything, or delete your account in Settings.');
end $$;

-- 9. Moderation acts on members only. Suspending or banning an account that was never approved would
--    let a later restore or appeal (which set the status back to 'active') skip approval.
--    Otherwise unchanged from 20260102000400_mfa_enforcement.sql.
create or replace function mod_suspend_user(p_user uuid, p_days int, p_reason text, p_report uuid default null) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_until timestamptz; v_ban boolean := p_days is null or p_days <= 0;
begin
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  if v_ban then perform require_perm('users.ban'); else perform require_perm('users.suspend'); end if;
  if p_user = auth.uid() then raise exception 'You cannot suspend yourself.'; end if;
  if not outranks(p_user) then raise exception 'You can only act on accounts below your role.'; end if;
  if (select status from profiles where id = p_user) in ('pending', 'rejected') then
    raise exception 'This account has not been approved. Reject it from Join requests instead.';
  end if;
  if not v_ban and p_days > 30 and not has_perm('users.ban') then raise exception 'Moderators can suspend for up to 30 days.'; end if;
  if not v_ban and p_days > 365 then raise exception 'Use a ban for more than 365 days.'; end if;
  v_until := case when v_ban then null else now() + make_interval(days => p_days) end;
  update profiles set status = case when v_ban then 'banned' else 'suspended' end, suspended_until = v_until where id = p_user;
  if v_ban then
    update auth.users set banned_until = 'infinity'::timestamptz where id = p_user;
    delete from auth.sessions where user_id = p_user;
  end if;
  if p_report is not null then
    update reports set status = 'actioned', handled_by = auth.uid(), handled_at = now(), resolution = p_reason
     where id = p_report and status = 'open';
  end if;
  perform write_audit('moderation', case when v_ban then 'user.banned' else 'user.suspended' end, 'profile',
                      p_user::text, p_user, p_reason, jsonb_build_object('days', p_days, 'until', v_until, 'report_id', p_report));
  perform notify(p_user, 'moderation', 'account', null,
    case when v_ban then 'Your account has been banned.'
         else 'Your account is read-only until ' || to_char(v_until, 'YYYY-MM-DD HH24:MI UTC') || '. You can appeal from Settings.' end);
end $$;

-- 10. The first owner. Run once from the Supabase SQL editor (as the database owner), after the owner
--     has signed up and opened the verification email:
--       select bootstrap_owner('owner@example.com');
--     Refuses if an owner already exists or the email is not verified. Not callable from the app.
create function bootstrap_owner(p_email text) returns uuid language plpgsql security definer
set search_path = public, auth as $$
declare v uuid; v_confirmed timestamptz;
begin
  if exists (select 1 from profiles where role = 'super_admin') then
    raise exception 'An owner (Super Admin) already exists. Assign roles from the Control Centre instead.';
  end if;
  select id, email_confirmed_at into v, v_confirmed from auth.users where lower(email) = lower(trim(p_email));
  if v is null then raise exception 'No account uses that email. Sign up first.'; end if;
  if v_confirmed is null then raise exception 'That email is not verified yet. Open the verification email first.'; end if;
  update profiles set role = 'super_admin', status = 'active' where id = v;   -- role change is audited by trigger
  perform join_starter_rooms(v);
  perform write_audit('user', 'owner.bootstrapped', 'profile', v::text, v, null);
  return v;
end $$;
revoke execute on function bootstrap_owner(text) from public, anon, authenticated;

-- Staff functions: callable by signed-in users (each checks its own permission), never by visitors.
revoke execute on function admin_join_requests(text, int, int), admin_pending_count(),
  admin_approve_user(uuid), admin_reject_user(uuid, text) from public, anon;
grant execute on function admin_join_requests(text, int, int), admin_pending_count(),
  admin_approve_user(uuid), admin_reject_user(uuid, text) to authenticated;
