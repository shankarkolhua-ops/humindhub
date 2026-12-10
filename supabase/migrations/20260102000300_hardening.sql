-- Least privilege for the API roles.

-- Internal helpers and trigger functions must not be callable through PostgREST (/rpc).
do $$
declare f text;
begin
  foreach f in array array[
    'write_audit(text,text,text,text,uuid,text,jsonb)',
    'notify(uuid,text,text,text,text)',
    'has_verified_mfa(uuid)',
    'audit_log_immutable()', 'rate_limit()', 'rate_limit_by()', 'log_role_change()', 'handle_new_user()',
    'check_username()', 'stories_derive()', 'story_counters()', 'story_comments_guard()', 'reports_fill()',
    'on_follow_notify()', 'on_comment_notify()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Self-service account functions are for signed-in users only.
do $$
declare f text;
begin
  foreach f in array array[
    'my_profile()', 'touch_last_seen()', 'my_sessions()', 'revoke_session(uuid)', 'deactivate_my_account()',
    'reactivate_my_account()', 'delete_my_account(text)', 'export_my_data()', 'my_moderation_actions()',
    'submit_appeal(bigint,text)', 'publish_story(uuid)', 'unpublish_story(uuid)', 'my_story_stats(integer)',
    'log_app_event(text,text,text)', 'start_dm(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- TRUNCATE bypasses RLS; REFERENCES/TRIGGER are never needed by API roles.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Anonymous visitors only ever write support tickets and (via RPC) anonymous story view counts.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'support_tickets' loop
    execute format('revoke insert, update, delete on public.%I from anon', t);
  end loop;
end $$;
