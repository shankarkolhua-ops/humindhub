-- Make two-factor authentication real at the data layer: once a user has a verified factor, a
-- password-only (aal1) session can read or write nothing of theirs through the API. Without this,
-- an attacker with a stolen password could skip the 2FA screen and call the API directly.
--
-- Suspensions are read-only (the user can still sign in, see why, and appeal); bans block sign-in.

create function mfa_ok() returns boolean language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or auth.uid() is null
      or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
$$;

create function require_mfa_ok() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not mfa_ok() then raise exception 'Two-factor verification required.' using errcode = '42501'; end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','posts','comments','likes','bookmarks','follows','reports','support_tickets',
    'conversations','members','messages','appeals','notifications','stories','story_recommends','story_bookmarks',
    'story_comments','reading_history','story_stats_daily','audit_log','app_events','privacy_requests'] loop
    execute format('create policy "mfa required" on public.%I as restrictive for all to authenticated
                    using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t);
  end loop;
end $$;

-- Security-definer entry points bypass RLS, so they check explicitly.
create or replace function start_dm(other uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  perform require_mfa_ok();
  if other = auth.uid() then raise exception 'You cannot message yourself'; end if;
  if not can_write() then raise exception 'Your account cannot send messages right now.'; end if;
  if not exists (select 1 from profiles where id = other and status = 'active') then raise exception 'User not available.'; end if;
  select m1.conversation_id into c from members m1
    join members m2 on m2.conversation_id = m1.conversation_id
    join conversations v on v.id = m1.conversation_id
   where not v.is_group and m1.user_id = auth.uid() and m2.user_id = other limit 1;
  if c is null then
    insert into conversations (is_group) values (false) returning id into c;
    insert into members values (c, auth.uid()), (c, other);
  end if;
  return c;
end $$;

create or replace function my_profile() returns profiles language sql stable security definer set search_path = public as $$
  select * from profiles where id = auth.uid()
$$;  -- intentionally available at aal1 so the client can show the 2FA prompt with the user's name

create or replace function export_my_data() returns jsonb language plpgsql stable security definer
set search_path = public, auth as $$
begin
  perform require_mfa_ok();
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('email', email, 'created_at', created_at, 'last_sign_in_at', last_sign_in_at,
                 'email_confirmed_at', email_confirmed_at) from auth.users where id = auth.uid()),
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'posts', coalesce((select jsonb_agg(to_jsonb(x)) from posts x where user_id = auth.uid()), '[]'),
    'comments', coalesce((select jsonb_agg(to_jsonb(x)) from comments x where user_id = auth.uid()), '[]'),
    'stories', coalesce((select jsonb_agg(to_jsonb(x) - 'search') from stories x where user_id = auth.uid()), '[]'),
    'story_comments', coalesce((select jsonb_agg(to_jsonb(x)) from story_comments x where user_id = auth.uid()), '[]'),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('conversation_id', conversation_id, 'body', body,
                      'created_at', created_at)) from messages where user_id = auth.uid()), '[]'),
    'following', coalesce((select jsonb_agg(p.username) from follows f join profiles p on p.id = f.following_id
                  where f.follower_id = auth.uid()), '[]'),
    'bookmarked_posts', coalesce((select jsonb_agg(post_id) from bookmarks where user_id = auth.uid()), '[]'),
    'bookmarked_stories', coalesce((select jsonb_agg(story_id) from story_bookmarks where user_id = auth.uid()), '[]'),
    'reading_history', coalesce((select jsonb_agg(to_jsonb(h)) from reading_history h where user_id = auth.uid()), '[]'),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('target_type', target_type, 'target_id', target_id,
                      'category', category, 'status', status, 'created_at', created_at)) from reports
                      where reporter_id = auth.uid()), '[]'),
    'moderation_decisions', coalesce((select jsonb_agg(to_jsonb(m)) from my_moderation_actions() m), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n)) from notifications n where user_id = auth.uid()), '[]')
  );
end $$;

create or replace function my_sessions() returns table (
  id uuid, created_at timestamptz, last_active timestamptz, user_agent text, ip_hint text, aal text, current boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform require_mfa_ok();
  return query
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at),
         left(s.user_agent, 200),
         case when s.ip is null then null when family(s.ip) = 4 then host(set_masklen(s.ip, 24)) || '/24'
              else host(set_masklen(s.ip, 48)) || '/48' end,
         s.aal::text, s.id::text = (auth.jwt() ->> 'session_id')
    from auth.sessions s
   where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
   order by 3 desc;
end $$;

create or replace function revoke_session(p_session uuid) returns void language plpgsql security definer
set search_path = public, auth as $$
begin
  perform require_mfa_ok();
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end $$;

-- Wrap publish/unpublish/appeal with the 2FA check.
alter function publish_story(uuid) rename to publish_story_inner;
create function publish_story(p_id uuid) returns text language plpgsql security definer set search_path = public as $$
begin perform require_mfa_ok(); return publish_story_inner(p_id); end $$;
alter function unpublish_story(uuid) rename to unpublish_story_inner;
create function unpublish_story(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform require_mfa_ok(); perform unpublish_story_inner(p_id); end $$;
alter function submit_appeal(bigint, text) rename to submit_appeal_inner;
create function submit_appeal(p_audit_id bigint, p_message text) returns uuid language plpgsql security definer
set search_path = public as $$ begin perform require_mfa_ok(); return submit_appeal_inner(p_audit_id, p_message); end $$;

-- Suspension = read-only (can sign in and appeal). Ban = sign-in blocked and sessions ended.
create or replace function mod_suspend_user(p_user uuid, p_days int, p_reason text, p_report uuid default null) returns void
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

revoke execute on function public.publish_story_inner(uuid), public.unpublish_story_inner(uuid),
  public.submit_appeal_inner(bigint, text) from public, anon, authenticated;
revoke execute on function public.publish_story(uuid), public.unpublish_story(uuid), public.submit_appeal(bigint, text),
  public.start_dm(uuid), public.export_my_data(), public.my_sessions(), public.revoke_session(uuid) from public, anon;
grant execute on function public.publish_story(uuid), public.unpublish_story(uuid), public.submit_appeal(bigint, text),
  public.start_dm(uuid), public.export_my_data(), public.my_sessions(), public.revoke_session(uuid) to authenticated;
