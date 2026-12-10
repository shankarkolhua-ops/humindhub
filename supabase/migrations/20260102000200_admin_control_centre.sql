-- Control Centre: every function checks a permission (which implies a 2FA session) and every
-- state-changing function writes to audit_log in the same transaction.
-- Nothing here returns message bodies, passwords, tokens or MFA secrets.

create function require_perm(p text) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not has_perm(p) then
    raise exception 'Not authorised (requires % and a two-factor verified session).', p using errcode = '42501';
  end if;
end $$;

-- Rank check: staff may only act on accounts strictly below their own role.
create function outranks(p_target uuid) returns boolean language sql stable security definer set search_path = public as $$
  select role_rank((select role from profiles where id = auth.uid())) > role_rank((select role from profiles where id = p_target))
$$;

-- ---------------------------------------------------------------------------------------------
-- Overview & analytics (aggregates only)
-- ---------------------------------------------------------------------------------------------
create function admin_overview() returns jsonb language plpgsql stable security definer
set search_path = public, auth, storage as $$
declare r jsonb;
begin
  perform require_perm('analytics.view');
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from profiles),
      'new_24h', (select count(*) from profiles where created_at > now() - interval '24 hours'),
      'new_7d', (select count(*) from profiles where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from profiles where created_at > now() - interval '30 days'),
      'active_24h', (select count(*) from profiles where last_seen_at > now() - interval '24 hours'),
      'active_7d', (select count(*) from profiles where last_seen_at > now() - interval '7 days'),
      'active_30d', (select count(*) from profiles where last_seen_at > now() - interval '30 days'),
      'email_verified', (select count(*) from auth.users where email_confirmed_at is not null),
      'mfa_enabled', (select count(distinct user_id) from auth.mfa_factors where status = 'verified'),
      'contributors', (select count(*) from profiles where role = 'contributor'),
      'staff', (select count(*) from profiles where role in ('moderator', 'admin', 'super_admin')),
      'suspended', (select count(*) from profiles where status = 'suspended' and (suspended_until is null or suspended_until > now())),
      'banned', (select count(*) from profiles where status = 'banned'),
      'deactivated', (select count(*) from profiles where status = 'deactivated'),
      'deleted', (select count(*) from audit_log where action = 'account.deleted'),
      'reported_accounts_30d', (select count(distinct target_user_id) from reports where created_at > now() - interval '30 days')
    ),
    'content', jsonb_build_object(
      'posts', (select count(*) from posts),
      'learning_resources', (select count(*) from posts where kind = 'learn'),
      'documents', (select count(*) from posts where media_url is not null and media_type is not null
                     and media_type !~ '^(image|video|audio)/'),
      'environment_reports', (select count(*) from posts where kind = 'env'),
      'environment_solved', (select count(*) from posts where kind = 'env' and status = 'solved'),
      'discussions', (select count(*) from posts where kind = 'talk'),
      'comments', (select count(*) from comments),
      'stories_published', (select count(*) from stories where status = 'published'),
      'stories_draft', (select count(*) from stories where status = 'draft'),
      'stories_removed', (select count(*) from stories where status = 'removed'),
      'story_comments', (select count(*) from story_comments),
      'study_groups', (select count(*) from conversations where is_group),
      'direct_conversations', (select count(*) from conversations where not is_group),
      'messages_total', (select count(*) from messages),
      'messages_24h', (select count(*) from messages where created_at > now() - interval '24 hours'),
      'hidden_posts', (select count(*) from posts where hidden)
    ),
    'queues', jsonb_build_object(
      'open_reports', (select count(*) from reports where status = 'open'),
      'pending_appeals', (select count(*) from appeals where status = 'pending'),
      'open_tickets', (select count(*) from support_tickets where status = 'open'),
      'copyright_reports_open', (select count(*) from reports where status = 'open' and category in ('copyright', 'plagiarism'))
    ),
    'storage', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'objects', n, 'bytes', b)) from (
        select bucket_id, count(*) n, coalesce(sum((metadata ->> 'size')::bigint), 0) b
          from storage.objects group by bucket_id) s), '[]'),
    'top_groups_7d', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'messages', n, 'members', m)) from (
        select c.name, count(ms.id) n, (select count(*) from members where conversation_id = c.id) m
          from conversations c left join messages ms on ms.conversation_id = c.id and ms.created_at > now() - interval '7 days'
         where c.is_group group by c.id order by n desc, m desc limit 5) g), '[]'),
    'top_post_categories_30d', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'category', category, 'posts', n)) from (
        select kind, category, count(*) n from posts where created_at > now() - interval '30 days'
         group by kind, category order by n desc limit 8) t), '[]'),
    'top_story_categories', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'stories', n, 'reads', rd)) from (
        select category, count(*) n, sum(reads) rd from stories where status = 'published'
         group by category order by n desc, rd desc limit 10) t), '[]'),
    'top_tags', coalesce((select jsonb_agg(jsonb_build_object('tag', tag, 'stories', n)) from (
        select unnest(tags) tag, count(*) n from stories where status = 'published' group by 1 order by 2 desc limit 10) t), '[]')
  ) into r;
  return r;
end $$;

create function admin_growth(p_days int default 30) returns table (
  day date, signups bigint, posts bigint, stories bigint, messages bigint, reports bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_perm('analytics.view');
  return query
  select d::date,
    (select count(*) from profiles where created_at::date = d::date),
    (select count(*) from posts where created_at::date = d::date),
    (select count(*) from stories where published_at::date = d::date),
    (select count(*) from messages where created_at::date = d::date),
    (select count(*) from reports where created_at::date = d::date)
  from generate_series(current_date - (least(greatest(p_days, 1), 365) - 1), current_date, interval '1 day') d
  order by 1;
end $$;

-- ---------------------------------------------------------------------------------------------
-- System monitoring
-- ---------------------------------------------------------------------------------------------
create table app_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('client_error', 'upload_failed', 'api_error')),
  message text not null check (char_length(message) <= 300),
  path text check (char_length(path) <= 200),
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on app_events (created_at desc);
alter table app_events enable row level security;
revoke all on app_events from anon, authenticated;
create policy "events staff read" on app_events for select to authenticated using ((select has_perm('system.view')));
grant select on app_events to authenticated;

-- Signed-in clients report their own failures (rate limited, 30-day retention enforced on write).
create function log_app_event(p_kind text, p_message text, p_path text) returns void language plpgsql
security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if (select count(*) from app_events where user_id = auth.uid() and created_at > now() - interval '10 minutes') >= 20 then
    return;
  end if;
  delete from app_events where created_at < now() - interval '30 days';
  insert into app_events (kind, message, path) values (p_kind, left(coalesce(p_message, ''), 300), left(p_path, 200));
end $$;

create function admin_system_status() returns jsonb language plpgsql stable security definer
set search_path = public, auth, storage, pg_catalog as $$
declare r jsonb;
begin
  perform require_perm('system.view');
  select jsonb_build_object(
    'checked_at', now(),
    'db_started_at', pg_postmaster_start_time(),
    'db_version', current_setting('server_version'),
    'db_size_bytes', pg_database_size(current_database()),
    'connections', (select count(*) from pg_stat_activity where datname = current_database()),
    'max_connections', current_setting('max_connections')::int,
    'cache_hit_ratio', (select round(sum(blks_hit) * 100.0 / nullif(sum(blks_hit) + sum(blks_read), 0), 2)
                          from pg_stat_database where datname = current_database()),
    'largest_tables', (select jsonb_agg(t) from (
        select c.relname as name, pg_total_relation_size(c.oid) as bytes, c.reltuples::bigint as approx_rows
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' order by 2 desc limit 8) t),
    'errors_24h', (select count(*) from app_events where kind <> 'upload_failed' and created_at > now() - interval '24 hours'),
    'failed_uploads_24h', (select count(*) from app_events where kind = 'upload_failed' and created_at > now() - interval '24 hours'),
    'recent_events', coalesce((select jsonb_agg(e) from (
        select id, kind, message, path, created_at from app_events order by created_at desc limit 50) e), '[]'),
    'security', jsonb_build_object(
      'staff_without_mfa', coalesce((select jsonb_agg(username) from profiles p
          where role in ('moderator', 'admin', 'super_admin') and not exists (
            select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified')), '[]'),
      'role_changes_7d', (select count(*) from audit_log where category = 'role' and created_at > now() - interval '7 days'),
      'accounts_reported_3plus_7d', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'reports', n)) from (
          select target_user_id, count(*) n from reports where created_at > now() - interval '7 days'
           group by 1 having count(*) >= 3 order by 2 desc limit 20) x join profiles p on p.id = x.target_user_id), '[]'),
      'unconfirmed_signups_7d', (select count(*) from auth.users where email_confirmed_at is null
                                   and created_at > now() - interval '7 days')
    )
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------------------------------
-- User management
-- ---------------------------------------------------------------------------------------------
create function admin_list_users(p_query text default '', p_role text default null, p_status text default null,
  p_limit int default 50, p_offset int default 0)
returns table (id uuid, username text, name text, email text, role text, status text, suspended_until timestamptz,
  created_at timestamptz, last_seen_at timestamptz, email_confirmed boolean, mfa_enabled boolean,
  posts bigint, stories bigint, reports_received bigint, total bigint)
language plpgsql stable security definer set search_path = public, auth as $$
declare show_email boolean := has_perm('users.view_email'); q text := lower(trim(coalesce(p_query, '')));
begin
  perform require_perm('users.view');
  return query
  select p.id, p.username, p.name,
         case when show_email then u.email::text else null end,
         p.role, p.status, p.suspended_until, p.created_at, p.last_seen_at,
         u.email_confirmed_at is not null,
         exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified'),
         (select count(*) from posts where user_id = p.id),
         (select count(*) from stories s where s.user_id = p.id and s.status = 'published'),
         (select count(*) from reports r where r.target_user_id = p.id),
         count(*) over ()
    from profiles p join auth.users u on u.id = p.id
   where (q = '' or p.username like '%' || q || '%' or lower(p.name) like '%' || q || '%'
          or (show_email and lower(u.email) like '%' || q || '%'))
     and (p_role is null or p.role = p_role)
     and (p_status is null or p.status = p_status)
   order by p.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Opening a single account's record is logged (privacy access trail).
create function admin_user_detail(p_user uuid) returns jsonb language plpgsql security definer
set search_path = public, auth as $$
declare r jsonb;
begin
  perform require_perm('users.view');
  perform write_audit('privacy', 'user.record_viewed', 'profile', p_user::text, p_user, null);
  select jsonb_build_object(
    'profile', jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name, 'bio', p.bio, 'role', p.role,
       'status', p.status, 'suspended_until', p.suspended_until, 'visibility', p.visibility,
       'created_at', p.created_at, 'last_seen_at', p.last_seen_at),
    'account', jsonb_build_object(
       'email', case when has_perm('users.view_email') then u.email else null end,
       'email_confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at,
       'providers', u.raw_app_meta_data -> 'providers',
       'mfa_enabled', exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified'),
       'active_sessions', (select count(*) from auth.sessions s where s.user_id = p.id and (s.not_after is null or s.not_after > now()))),
    'activity', jsonb_build_object(
       'posts', (select count(*) from posts where user_id = p.id),
       'comments', (select count(*) from comments where user_id = p.id),
       'stories_published', (select count(*) from stories where user_id = p.id and status = 'published'),
       'stories_draft', (select count(*) from stories where user_id = p.id and status = 'draft'),
       'messages_sent', (select count(*) from messages where user_id = p.id),
       'followers', (select count(*) from follows where following_id = p.id),
       'following', (select count(*) from follows where follower_id = p.id),
       'reports_filed', (select count(*) from reports where reporter_id = p.id),
       'reports_received', (select count(*) from reports where target_user_id = p.id)),
    'moderation_history', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'reason', a.reason,
       'actor', a.actor_username, 'created_at', a.created_at) order by a.created_at desc)
       from audit_log a where a.target_user_id = p.id and a.category in ('moderation', 'role')), '[]')
  ) into r
  from profiles p join auth.users u on u.id = p.id where p.id = p_user;
  if r is null then raise exception 'User not found.'; end if;
  return r;
end $$;

create function admin_set_role(p_user uuid, p_role text, p_reason text) returns void language plpgsql
security definer set search_path = public as $$
declare cur text;
begin
  if p_role not in ('super_admin', 'admin', 'moderator', 'contributor', 'user') then raise exception 'Unknown role.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own role.'; end if;
  select role into cur from profiles where id = p_user;
  if cur is null then raise exception 'User not found.'; end if;
  if has_perm('roles.assign_all') then
    null;
  elsif has_perm('roles.assign_basic') then
    if p_role not in ('moderator', 'contributor', 'user') or not outranks(p_user) then
      raise exception 'Admins can only assign moderator, contributor or user to accounts below admin.';
    end if;
  else
    perform require_perm('roles.assign_basic');
  end if;
  if cur = 'super_admin' and p_role <> 'super_admin' and (select count(*) from profiles where role = 'super_admin') <= 1 then
    raise exception 'Cannot demote the last super admin.';
  end if;
  update profiles set role = p_role where id = p_user;   -- profiles_role_audit trigger logs from/to
  perform write_audit('role', 'role.assigned', 'profile', p_user::text, p_user, p_reason,
                      jsonb_build_object('from', cur, 'to', p_role));
end $$;

-- Suspend (temporary) or ban (permanent). Also blocks sign-in at the auth layer and ends sessions.
create function mod_suspend_user(p_user uuid, p_days int, p_reason text, p_report uuid default null) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_until timestamptz; v_ban boolean := p_days is null or p_days <= 0;
begin
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  if v_ban then perform require_perm('users.ban'); else perform require_perm('users.suspend'); end if;
  if p_user = auth.uid() then raise exception 'You cannot suspend yourself.'; end if;
  if not outranks(p_user) then raise exception 'You can only act on accounts below your role.'; end if;
  if not v_ban and p_days > 30 and not has_perm('users.ban') then raise exception 'Moderators can suspend for up to 30 days.'; end if;
  if not v_ban and p_days > 365 then raise exception 'Use a ban for more than 365 days.'; end if;
  v_until := case when v_ban then null else now() + make_interval(days => p_days) end;
  update profiles set status = case when v_ban then 'banned' else 'suspended' end, suspended_until = v_until where id = p_user;
  update auth.users set banned_until = coalesce(v_until, 'infinity'::timestamptz) where id = p_user;
  delete from auth.sessions where user_id = p_user;
  if p_report is not null then
    update reports set status = 'actioned', handled_by = auth.uid(), handled_at = now(), resolution = p_reason
     where id = p_report and status = 'open';
  end if;
  perform write_audit('moderation', case when v_ban then 'user.banned' else 'user.suspended' end, 'profile',
                      p_user::text, p_user, p_reason, jsonb_build_object('days', p_days, 'until', v_until, 'report_id', p_report));
  perform notify(p_user, 'moderation', 'account', null,
    case when v_ban then 'Your account has been banned. You can appeal from Settings.'
         else 'Your account is suspended until ' || to_char(v_until, 'YYYY-MM-DD HH24:MI UTC') || '. You can appeal from Settings.' end);
end $$;

create function mod_restore_user(p_user uuid, p_reason text) returns void language plpgsql security definer
set search_path = public, auth as $$
declare st text;
begin
  perform require_perm('users.suspend');
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  select status into st from profiles where id = p_user;
  if st = 'banned' then perform require_perm('users.ban'); end if;
  if st not in ('suspended', 'banned') then raise exception 'Account is not suspended or banned.'; end if;
  if not outranks(p_user) then raise exception 'You can only act on accounts below your role.'; end if;
  update profiles set status = 'active', suspended_until = null where id = p_user;
  update auth.users set banned_until = null where id = p_user;
  perform write_audit('moderation', 'user.restored', 'profile', p_user::text, p_user, p_reason);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Content moderation (reversible)
-- ---------------------------------------------------------------------------------------------
create function mod_set_content(p_type text, p_id uuid, p_hide boolean, p_reason text, p_report uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_title text;
begin
  perform require_perm('content.moderate');
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (5+ characters).'; end if;
  if p_type = 'post' then
    update posts set hidden = p_hide where id = p_id returning user_id, title into v_owner, v_title;
  elsif p_type = 'comment' then
    update comments set hidden = p_hide where id = p_id returning user_id, left(body, 60) into v_owner, v_title;
  elsif p_type = 'story_comment' then
    update story_comments set hidden = p_hide where id = p_id returning user_id, left(body, 60) into v_owner, v_title;
  elsif p_type = 'story' then
    if p_hide then
      update stories set status = 'removed' where id = p_id and status = 'published' returning user_id, title into v_owner, v_title;
    else
      update stories set status = 'published' where id = p_id and status = 'removed' returning user_id, title into v_owner, v_title;
    end if;
  else
    raise exception 'Unknown content type.';
  end if;
  if v_owner is null then raise exception 'Content not found or already in that state.'; end if;
  if v_owner = auth.uid() then raise exception 'Ask another moderator to act on your own content.'; end if;
  if not outranks(v_owner) and role_rank((select role from profiles where id = v_owner)) >= 2 then
    raise exception 'You cannot moderate content by staff of equal or higher role.';
  end if;
  if p_report is not null then
    update reports set status = 'actioned', handled_by = auth.uid(), handled_at = now(), resolution = p_reason
     where id = p_report and status = 'open';
  end if;
  perform write_audit('moderation',
    case when p_type = 'story' and p_hide then 'story.removed' when p_hide then 'content.hidden' else 'content.restored' end,
    p_type, p_id::text, v_owner, p_reason, jsonb_build_object('report_id', p_report, 'title', v_title));
  if p_hide then
    perform notify(v_owner, 'moderation', p_type, p_id::text,
      'Your ' || replace(p_type, '_', ' ') || ' "' || coalesce(v_title, '') || '" was removed: ' || left(p_reason, 60));
  end if;
end $$;

create function mod_resolve_report(p_report uuid, p_status text, p_resolution text) returns void
language plpgsql security definer set search_path = public as $$
declare r reports;
begin
  perform require_perm('reports.review');
  if p_status not in ('actioned', 'dismissed') then raise exception 'Status must be actioned or dismissed.'; end if;
  update reports set status = p_status, handled_by = auth.uid(), handled_at = now(), resolution = left(p_resolution, 1000)
   where id = p_report and status = 'open' returning * into r;
  if r.id is null then raise exception 'Report not found or already handled.'; end if;
  perform write_audit('moderation', 'report.' || p_status, r.target_type, r.target_id::text, r.target_user_id,
                      p_resolution, jsonb_build_object('report_id', r.id, 'category', r.category));
end $$;

-- Report queue with enough context to decide, without exposing reporter identity to the reported user.
create function mod_report_queue(p_status text default 'open', p_limit int default 50) returns table (
  id uuid, target_type text, target_id uuid, category text, reason text, evidence_url text, status text,
  created_at timestamptz, reporter text, target_username text, target_user_id uuid,
  content_title text, content_excerpt text, content_hidden boolean, reports_on_target bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_perm('reports.review');
  return query
  select r.id, r.target_type, r.target_id, r.category, r.reason, r.evidence_url, r.status, r.created_at,
         rp.username, tp.username, r.target_user_id,
         case r.target_type when 'post' then (select title from posts where posts.id = r.target_id)
                            when 'story' then (select title from stories where stories.id = r.target_id)
                            when 'profile' then tp.name else null end,
         left(case r.target_type when 'post' then (select body from posts where posts.id = r.target_id)
                            when 'comment' then (select body from comments where comments.id = r.target_id)
                            when 'story' then (select excerpt from stories where stories.id = r.target_id)
                            when 'story_comment' then (select body from story_comments where story_comments.id = r.target_id)
                            when 'profile' then tp.bio end, 400),
         case r.target_type when 'post' then (select hidden from posts where posts.id = r.target_id)
                            when 'comment' then (select hidden from comments where comments.id = r.target_id)
                            when 'story' then (select status = 'removed' from stories where stories.id = r.target_id)
                            when 'story_comment' then (select hidden from story_comments where story_comments.id = r.target_id)
                            else null end,
         (select count(*) from reports r2 where r2.target_type = r.target_type and r2.target_id = r.target_id)
    from reports r
    left join profiles rp on rp.id = r.reporter_id
    left join profiles tp on tp.id = r.target_user_id
   where p_status is null or r.status = p_status
   order by r.created_at desc limit least(p_limit, 200);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Appeals review (reviewer must not be the person who took the original action)
-- ---------------------------------------------------------------------------------------------
create function admin_review_appeal(p_appeal uuid, p_decision text, p_response text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare ap appeals; a audit_log;
begin
  perform require_perm('appeals.review');
  if p_decision not in ('upheld', 'overturned') then raise exception 'Decision must be upheld or overturned.'; end if;
  if char_length(trim(coalesce(p_response, ''))) < 5 then raise exception 'Write a response to the user (5+ characters).'; end if;
  select * into ap from appeals where id = p_appeal and status = 'pending' for update;
  if ap.id is null then raise exception 'Appeal not found or already decided.'; end if;
  select * into a from audit_log where id = ap.audit_id;
  if a.actor_id = auth.uid() then raise exception 'A different staff member must review appeals of your own decisions.'; end if;
  if p_decision = 'overturned' then
    if a.action in ('user.suspended', 'user.banned') then
      update profiles set status = 'active', suspended_until = null where id = a.target_user_id and status in ('suspended', 'banned');
      update auth.users set banned_until = null where id = a.target_user_id;
    elsif a.action = 'story.removed' then
      update stories set status = 'published' where id = a.target_id::uuid and status = 'removed';
    elsif a.action = 'content.hidden' then
      if a.target_type = 'post' then update posts set hidden = false where id = a.target_id::uuid;
      elsif a.target_type = 'comment' then update comments set hidden = false where id = a.target_id::uuid;
      elsif a.target_type = 'story_comment' then update story_comments set hidden = false where id = a.target_id::uuid;
      end if;
    end if;
  end if;
  update appeals set status = p_decision, reviewer_id = auth.uid(), response = p_response, reviewed_at = now() where id = ap.id;
  perform write_audit('moderation', 'appeal.' || p_decision, a.target_type, a.target_id, a.target_user_id, p_response,
                      jsonb_build_object('appeal_id', ap.id, 'original_audit_id', a.id));
  perform notify(ap.user_id, 'appeal', 'appeal', ap.id::text,
    case when p_decision = 'overturned' then 'Your appeal was accepted and the decision reversed.'
         else 'Your appeal was reviewed and the decision upheld.' end);
end $$;

create function admin_appeal_queue(p_status text default 'pending') returns table (
  id uuid, username text, message text, status text, created_at timestamptz, action text, target_type text,
  target_id text, original_reason text, original_actor text, original_at timestamptz, response text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_perm('appeals.review');
  return query
  select ap.id, p.username, ap.message, ap.status, ap.created_at, a.action, a.target_type, a.target_id, a.reason,
         a.actor_username, a.created_at, ap.response
    from appeals ap join audit_log a on a.id = ap.audit_id left join profiles p on p.id = ap.user_id
   where p_status is null or ap.status = p_status
   order by ap.created_at limit 200;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Editorial
-- ---------------------------------------------------------------------------------------------
create function admin_feature_story(p_story uuid, p_featured boolean) returns void language plpgsql
security definer set search_path = public as $$
declare v_owner uuid;
begin
  perform require_perm('stories.feature');
  update stories set featured_at = case when p_featured then now() else null end,
                     featured_by = case when p_featured then auth.uid() else null end
   where id = p_story and status = 'published' returning user_id into v_owner;
  if v_owner is null then raise exception 'Only published stories can be featured.'; end if;
  perform write_audit('content', case when p_featured then 'story.featured' else 'story.unfeatured' end,
                      'story', p_story::text, v_owner, null);
end $$;

create function admin_upsert_category(p_slug text, p_name text, p_description text, p_sort int, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_perm('categories.manage');
  insert into story_categories (slug, name, description, sort, active)
  values (p_slug, p_name, coalesce(p_description, ''), coalesce(p_sort, 0), coalesce(p_active, true))
  on conflict (slug) do update set name = excluded.name, description = excluded.description,
    sort = excluded.sort, active = excluded.active;
  perform write_audit('content', 'category.saved', 'category', p_slug, null, null,
                      jsonb_build_object('name', p_name, 'active', p_active));
end $$;

create function admin_close_ticket(p_ticket uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_perm('tickets.view');
  update support_tickets set status = 'closed' where id = p_ticket and status = 'open';
  if not found then raise exception 'Ticket not found or already closed.'; end if;
  perform write_audit('system', 'ticket.closed', 'ticket', p_ticket::text, null, null);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Sensitive data access: documented two-person process. Approval records authorisation; it does
-- NOT grant in-app access to private messages (no such code path exists). Fulfilment happens
-- outside the app by the database operator, under legal review, and is recorded here.
-- ---------------------------------------------------------------------------------------------
create table privacy_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references profiles(id) on delete restrict,
  target_user_id uuid references profiles(id) on delete set null,
  scope text not null check (scope in ('account_metadata', 'content', 'messages', 'other')),
  legal_basis text not null check (char_length(legal_basis) between 10 and 1000),
  reference text check (char_length(reference) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'fulfilled')),
  decided_by uuid references profiles(id) on delete set null,
  decision_note text check (char_length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table privacy_requests enable row level security;
revoke all on privacy_requests from anon, authenticated;
grant select on privacy_requests to authenticated;
create policy "privacy requests read" on privacy_requests for select to authenticated using (
  (select has_perm('privacy.approve')) or (requester_id = (select auth.uid()) and (select has_perm('privacy.request'))));

create function admin_request_privacy_access(p_user uuid, p_scope text, p_basis text, p_reference text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform require_perm('privacy.request');
  insert into privacy_requests (requester_id, target_user_id, scope, legal_basis, reference)
  values (auth.uid(), p_user, p_scope, p_basis, p_reference) returning id into v;
  perform write_audit('privacy', 'privacy.requested', 'privacy_request', v::text, p_user, p_basis,
                      jsonb_build_object('scope', p_scope, 'reference', p_reference));
  return v;
end $$;

create function admin_decide_privacy_access(p_request uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r privacy_requests;
begin
  perform require_perm('privacy.approve');
  if p_status not in ('approved', 'rejected', 'fulfilled') then raise exception 'Invalid status.'; end if;
  select * into r from privacy_requests where id = p_request for update;
  if r.id is null then raise exception 'Request not found.'; end if;
  if r.requester_id = auth.uid() then raise exception 'A different super admin must decide this request.'; end if;
  if p_status in ('approved', 'rejected') and r.status <> 'pending' then raise exception 'Request already decided.'; end if;
  if p_status = 'fulfilled' and r.status <> 'approved' then raise exception 'Only approved requests can be fulfilled.'; end if;
  update privacy_requests set status = p_status, decided_by = auth.uid(), decision_note = p_note, decided_at = now() where id = r.id;
  perform write_audit('privacy', 'privacy.' || p_status, 'privacy_request', r.id::text, r.target_user_id, p_note);
end $$;
