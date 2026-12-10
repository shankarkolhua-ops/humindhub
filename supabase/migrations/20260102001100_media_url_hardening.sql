-- User-supplied media URLs may only name a file in the owner's own folder of the public `media`
-- bucket (where the storage policies already force every upload to go).
--
-- Closes two holes found in review, both reachable by any signed-in user writing straight to the API:
--   1. posts.media_url accepted any text, e.g. `javascript:...`, and non-image attachments are
--      rendered as a link: a stored-XSS primitive (stopped in Chromium today only by the link's
--      target=_blank + noopener, which is not a security boundary to rely on).
--   2. avatar, post and cover URLs could point at third-party servers, so every viewer's browser
--      would report their IP address and viewing time to that server (tracking pixels).
--
-- The host part is shape-checked but not pinned: the database does not know its own public URL.
-- The app renders only this project's storage URLs (lib/urls.js) and its Content-Security-Policy
-- refuses images and media from any other origin, so a foreign host never loads.

-- Shape: http(s)://host[:port]/storage/v1/object/public/media/<owner uuid>/<1-4 path segments>.
-- Segments cannot start with a dot, so `..` traversal and hidden names are impossible.
-- (Inlined in each constraint rather than wrapped in a function, so nothing new is exposed over RPC.)

-- 1. Neutralise rows that the app itself could never have written (it only stores upload URLs).
update public.posts set media_url = null, media_type = null, media_name = null
where media_url is not null
  and not (char_length(media_url) <= 600 and media_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                          || user_id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$'));
update public.posts set media_type = left(media_type, 100), media_name = left(media_name, 200)
where char_length(media_type) > 100 or char_length(media_name) > 200;

update public.profiles set avatar_url = null
where avatar_url is not null
  and not (char_length(avatar_url) <= 600 and avatar_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                            || id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$'));

alter table public.stories disable trigger stories_derive;  -- keep updated_at/derived fields untouched
update public.stories set cover_url = null
where cover_url is not null
  and not (char_length(cover_url) <= 600 and cover_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                          || user_id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$'));
alter table public.stories enable trigger stories_derive;

-- 2. Enforce from now on.
alter table public.posts
  add constraint posts_media_url_check check (media_url is null or (
    char_length(media_url) <= 600 and media_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                   || user_id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$'))),
  add constraint posts_media_type_check check (char_length(media_type) <= 100),
  add constraint posts_media_name_check check (char_length(media_name) <= 200);

alter table public.profiles
  add constraint profiles_avatar_url_check check (avatar_url is null or (
    char_length(avatar_url) <= 600 and avatar_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                     || id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$')));

alter table public.stories drop constraint if exists stories_cover_url_check;
alter table public.stories
  add constraint stories_cover_url_check check (cover_url is null or (
    char_length(cover_url) <= 600 and cover_url ~ ('^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/media/'
                                                   || user_id::text || '(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$')));
