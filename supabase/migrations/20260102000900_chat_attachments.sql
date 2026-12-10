-- Private attachments and voice notes in Messages.
-- Files live in a PRIVATE bucket under <conversation_id>/<sender_id>/<file>. Only members of that
-- conversation can read them (through short-lived signed URLs); only the sender can upload into
-- their own folder of a conversation they belong to, and delete their own files. Staff get no read
-- access: there is no policy for them, exactly as for message text.

alter table messages
  add column attachment_path text,
  add column attachment_type text,
  add column attachment_name text,
  add column attachment_size int;
alter table messages alter column body set default '';
alter table messages drop constraint if exists messages_body_check;
alter table messages add constraint messages_body_check
  check (char_length(body) <= 1000 and (char_length(body) >= 1 or attachment_path is not null));
alter table messages add constraint messages_attachment_check check (
  attachment_path is null or (
    attachment_path ~ ('^' || conversation_id::text || '/' || user_id::text || '/[A-Za-z0-9._-]{1,120}$')
    and char_length(coalesce(attachment_type, '')) between 3 and 100
    and char_length(coalesce(attachment_name, '')) between 1 and 200
    and attachment_size between 1 and 26214400));
-- Attachments are fixed once sent (only body/edited stay updatable, per the existing column grants).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 26214400, array[
  'image/png','image/jpeg','image/gif','image/webp','image/avif',
  'video/mp4','video/webm','video/quicktime','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav',
  'application/pdf','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- CASE (not AND) so the uuid cast only runs for well-formed chat paths.
create or replace function public.chat_path_member(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when (storage.foldername(p_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then exists (select 1 from members m where m.conversation_id = ((storage.foldername(p_name))[1])::uuid
                                             and m.user_id = auth.uid())
    else false end
$$;
revoke execute on function public.chat_path_member(text) from public, anon;
grant execute on function public.chat_path_member(text) to authenticated;

create policy "chat read members" on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.chat_path_member(name) and public.mfa_ok());
create policy "chat upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[2] = auth.uid()::text
              and public.chat_path_member(name) and public.can_write() and public.mfa_ok());
create policy "chat delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (storage.foldername(name))[2] = auth.uid()::text);

-- Export: messages the user sent now include attachment metadata. (Same function as before otherwise.)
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
                      'created_at', created_at, 'edited', edited, 'attachment_name', attachment_name,
                      'attachment_type', attachment_type, 'attachment_size', attachment_size) order by created_at)
                      from messages where user_id = auth.uid()), '[]'),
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
