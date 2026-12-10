-- HumindHub Stories: long-form publishing, reader interactions, privacy-respecting analytics.
--
-- Content is stored as a structured ProseMirror/TipTap JSON document and rendered through an
-- allow-list renderer. No user HTML is ever stored or injected, which removes stored XSS by design.
-- Word count / reading time / excerpt / search vector are computed by the database from the
-- document, so they cannot be spoofed by a client.

create table story_categories (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 2 and 40),
  description text not null default '' check (char_length(description) <= 200),
  sort int not null default 0,
  active boolean not null default true
);
insert into story_categories (slug, name, description, sort) values
  ('education', 'Education', 'Learning, teaching and study methods', 1),
  ('science', 'Science', 'Discoveries, experiments and explanations', 2),
  ('technology', 'Technology', 'Software, hardware and how things work', 3),
  ('artificial-intelligence', 'Artificial Intelligence', 'Machine learning, AI tools and their impact', 4),
  ('environment', 'Environment', 'Climate, nature and local action', 5),
  ('research', 'Research', 'Papers, methods and findings', 6),
  ('literature', 'Literature', 'Books, reading and literary essays', 7),
  ('personal-development', 'Personal Development', 'Habits, wellbeing and growth', 8),
  ('career-and-skills', 'Career and Skills', 'Jobs, internships and practical skills', 9),
  ('creative-writing', 'Creative Writing', 'Short stories, poetry and fiction', 10);
alter table story_categories enable row level security;
revoke insert, update, delete on story_categories from anon, authenticated;
create policy "categories read" on story_categories for select using (true);

create table stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  slug text unique,
  title text not null default '' check (char_length(title) <= 150),
  subtitle text not null default '' check (char_length(subtitle) <= 250),
  cover_url text check (cover_url is null or (cover_url ~ '^https?://' and char_length(cover_url) <= 600)),
  content jsonb not null default '{"type":"doc","content":[]}'
    check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 500000),
  plain_text text not null default '',
  excerpt text not null default '',
  word_count int not null default 0,
  reading_minutes int not null default 0,
  category text references story_categories(slug) on update cascade,
  tags text[] not null default '{}' check (cardinality(tags) <= 5),
  seo_title text not null default '' check (char_length(seo_title) <= 70),
  seo_description text not null default '' check (char_length(seo_description) <= 170),
  status text not null default 'draft' check (status in ('draft', 'published', 'removed')),
  ai_disclosure text not null default 'none' check (ai_disclosure in ('none', 'assisted', 'generated')),
  original_confirmed boolean not null default false,
  canonical_url text check (canonical_url is null or (canonical_url ~ '^https?://' and char_length(canonical_url) <= 500)),
  allow_comments boolean not null default true,
  views int not null default 0,
  reads int not null default 0,
  recommends int not null default 0,
  comments_count int not null default 0,
  published_at timestamptz,
  featured_at timestamptz,
  featured_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector
);
create index on stories (user_id, updated_at desc);
create index on stories (status, published_at desc);
create index on stories (category, published_at desc) where status = 'published';
create index on stories (featured_at desc) where featured_at is not null and status = 'published';
create index on stories using gin (tags);
create index on stories using gin (search);

-- Derived fields, tag normalisation, timestamps.
create function stories_derive() returns trigger language plpgsql as $$
declare t text; clean text[] := '{}'; x text;
begin
  if tg_op = 'INSERT' or new.content is distinct from old.content then
    select coalesce(string_agg(v #>> '{}', ' '), '') into t
      from jsonb_path_query(new.content, 'strict $.**.text') v;
    new.plain_text := left(regexp_replace(t, '\s+', ' ', 'g'), 200000);
    new.word_count := coalesce(array_length(regexp_split_to_array(nullif(trim(new.plain_text), ''), '\s+'), 1), 0);
    new.reading_minutes := greatest(1, ceil(new.word_count / 230.0))::int;
    new.excerpt := left(trim(new.plain_text), 240);
  end if;
  foreach x in array coalesce(new.tags, '{}') loop
    x := lower(regexp_replace(trim(x), '\s+', '-', 'g'));
    if x ~ '^[a-z0-9][a-z0-9-]{0,29}$' and not x = any (clean) then clean := clean || x; end if;
  end loop;
  new.tags := clean[1:5];
  new.search := setweight(to_tsvector('simple', coalesce(new.title, '')), 'A') ||
                setweight(to_tsvector('simple', coalesce(new.subtitle, '')), 'B') ||
                setweight(to_tsvector('simple', array_to_string(new.tags, ' ')), 'B') ||
                setweight(to_tsvector('simple', left(new.plain_text, 100000)), 'C');
  new.updated_at := now();
  return new;
end $$;
create trigger stories_derive before insert or update on stories for each row execute function stories_derive();
create trigger rl_stories before insert on stories for each row execute function rate_limit('30', '86400');

alter table stories enable row level security;
revoke insert, update, delete, truncate on stories from anon, authenticated;
grant insert (user_id, title, subtitle, cover_url, content, category, tags, seo_title, seo_description,
              ai_disclosure, original_confirmed, canonical_url, allow_comments) on stories to authenticated;
grant update (title, subtitle, cover_url, content, category, tags, seo_title, seo_description,
              ai_disclosure, original_confirmed, canonical_url, allow_comments) on stories to authenticated;
grant delete on stories to authenticated;

create policy "stories read" on stories for select using (
  status = 'published' or user_id = (select auth.uid()) or (select has_perm('content.moderate')));
create policy "stories insert own" on stories for insert to authenticated with check (user_id = (select auth.uid()));
create policy "stories update own" on stories for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "stories delete own" on stories for delete to authenticated using (user_id = (select auth.uid()));
create policy "active stories insert" on stories as restrictive for insert to authenticated with check ((select can_write()));
create policy "active stories update" on stories as restrictive for update to authenticated using ((select can_write()));

-- Publishing is a server-side state transition with validation.
create function publish_story(p_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare s stories; v_slug text;
begin
  select * into s from stories where id = p_id for update;
  if s.id is null or s.user_id <> auth.uid() then raise exception 'Story not found.'; end if;
  if not can_write() then raise exception 'Your account cannot publish right now.'; end if;
  if s.status = 'removed' then raise exception 'This story was removed by moderators. You can appeal the decision.'; end if;
  if char_length(trim(s.title)) < 3 then raise exception 'Add a title (at least 3 characters).'; end if;
  if s.word_count < 30 then raise exception 'Write at least 30 words before publishing.'; end if;
  if s.category is null then raise exception 'Choose a category.'; end if;
  if not s.original_confirmed then raise exception 'Confirm that you own the rights to publish this work.'; end if;
  v_slug := coalesce(s.slug, trim(both '-' from left(regexp_replace(lower(s.title), '[^a-z0-9]+', '-', 'g'), 60))
                     || '-' || substr(md5(s.id::text), 1, 6));
  if v_slug ~ '^-' or v_slug = '' then v_slug := 'story-' || substr(md5(s.id::text), 1, 10); end if;
  update stories set status = 'published', slug = v_slug, published_at = coalesce(published_at, now()) where id = p_id;
  return v_slug;
end $$;

create function unpublish_story(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update stories set status = 'draft' where id = p_id and user_id = auth.uid() and status = 'published';
  if not found then raise exception 'Story not found or not published.'; end if;
end $$;

-- Recommends (one per reader per story)
create table story_recommends (
  story_id uuid not null references stories(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
create index on story_recommends (user_id);
alter table story_recommends enable row level security;
revoke update on story_recommends from anon, authenticated;
create policy "recommends read" on story_recommends for select using (true);
create policy "recommends insert" on story_recommends for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from stories s where s.id = story_id and s.status = 'published'));
create policy "recommends delete" on story_recommends for delete to authenticated using (user_id = (select auth.uid()));
create policy "active recommends" on story_recommends as restrictive for insert to authenticated with check ((select can_write()));

create table story_bookmarks (
  story_id uuid not null references stories(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
alter table story_bookmarks enable row level security;
revoke update on story_bookmarks from anon, authenticated;
create policy "story bookmarks own" on story_bookmarks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Comments with one level of replies
create table story_comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  parent_id uuid references story_comments(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  hidden boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);
create index on story_comments (story_id, created_at);
alter table story_comments enable row level security;
revoke update on story_comments from anon, authenticated;
grant update (body) on story_comments to authenticated;
create policy "story comments read" on story_comments for select using (
  (not hidden or user_id = (select auth.uid()) or (select has_perm('content.moderate')))
  and exists (select 1 from stories s where s.id = story_id));  -- inherits story visibility via its RLS
create policy "story comments insert" on story_comments for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from stories s where s.id = story_id and s.status = 'published' and s.allow_comments));
create policy "story comments update own" on story_comments for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "story comments delete own" on story_comments for delete to authenticated using (user_id = (select auth.uid()));
create policy "active story comments" on story_comments as restrictive for insert to authenticated with check ((select can_write()));
create trigger rl_story_comments before insert on story_comments for each row execute function rate_limit('30', '600');

create function story_comments_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare p story_comments;
begin
  if tg_op = 'UPDATE' then
    new.edited_at := now();
    return new;
  end if;
  if new.parent_id is not null then
    select * into p from story_comments where id = new.parent_id;
    if p.id is null or p.story_id <> new.story_id then raise exception 'Invalid reply target.'; end if;
    if p.parent_id is not null then new.parent_id := p.parent_id; end if;  -- flatten to one level
  end if;
  new.hidden := false;
  return new;
end $$;
create trigger story_comments_guard before insert or update on story_comments
  for each row execute function story_comments_guard();

-- Counters and notifications
create function story_counters() returns trigger language plpgsql security definer set search_path = public as $$
declare s stories; parent_author uuid;
begin
  if tg_table_name = 'story_recommends' then
    if tg_op = 'INSERT' then
      update stories set recommends = recommends + 1 where id = new.story_id returning * into s;
      perform notify(s.user_id, 'recommend', 'story', s.slug, s.title);
    else
      update stories set recommends = greatest(recommends - 1, 0) where id = old.story_id;
    end if;
  elsif tg_table_name = 'story_comments' then
    if tg_op = 'INSERT' then
      update stories set comments_count = comments_count + 1 where id = new.story_id returning * into s;
      perform notify(s.user_id, 'story_comment', 'story', s.slug, new.body);
      if new.parent_id is not null then
        select user_id into parent_author from story_comments where id = new.parent_id;
        if parent_author is distinct from s.user_id then
          perform notify(parent_author, 'reply', 'story', s.slug, new.body);
        end if;
      end if;
    else
      update stories set comments_count = greatest(comments_count - 1, 0) where id = old.story_id;
    end if;
  end if;
  return null;
end $$;
create trigger story_recommends_count after insert or delete on story_recommends for each row execute function story_counters();
create trigger story_comments_count after insert or delete on story_comments for each row execute function story_counters();

-- Reading history (private to the reader) and daily aggregate stats (no per-reader rows exposed)
create table reading_history (
  user_id uuid not null references profiles(id) on delete cascade,
  story_id uuid not null references stories(id) on delete cascade,
  progress smallint not null default 0 check (progress between 0 and 100),
  completed boolean not null default false,
  first_read_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (user_id, story_id)
);
create index on reading_history (user_id, last_read_at desc);
alter table reading_history enable row level security;
revoke insert, update on reading_history from anon, authenticated;
create policy "history own read" on reading_history for select to authenticated using (user_id = (select auth.uid()));
create policy "history own delete" on reading_history for delete to authenticated using (user_id = (select auth.uid()));

create table story_stats_daily (
  story_id uuid not null references stories(id) on delete cascade,
  day date not null default current_date,
  views int not null default 0,
  reads int not null default 0,
  primary key (story_id, day)
);
alter table story_stats_daily enable row level security;
revoke insert, update, delete on story_stats_daily from anon, authenticated;
create policy "stats author read" on story_stats_daily for select to authenticated using (
  exists (select 1 from stories s where s.id = story_id and s.user_id = (select auth.uid()))
  or (select has_perm('analytics.view')));

-- A view counts once per signed-in reader per day; authors viewing their own story are not counted.
-- Anonymous views cannot be deduplicated server-side without storing IP-like identifiers, which we
-- deliberately do not do; the client deduplicates per browser session.
create function record_story_view(p_story uuid) returns void language plpgsql security definer set search_path = public as $$
declare s stories; h reading_history;
begin
  select * into s from stories where id = p_story and status = 'published';
  if s.id is null or s.user_id = auth.uid() then return; end if;
  if auth.uid() is not null then
    select * into h from reading_history where user_id = auth.uid() and story_id = p_story;
    if h.user_id is not null and h.last_read_at::date = current_date then
      update reading_history set last_read_at = now() where user_id = auth.uid() and story_id = p_story;
      return;
    end if;
    insert into reading_history (user_id, story_id) values (auth.uid(), p_story)
      on conflict (user_id, story_id) do update set last_read_at = now();
  end if;
  update stories set views = views + 1 where id = p_story;
  insert into story_stats_daily (story_id, views) values (p_story, 1)
    on conflict (story_id, day) do update set views = story_stats_daily.views + 1;
end $$;

-- A "read" = the reader reached the end of the article (client sends progress >= 90).
create function record_story_progress(p_story uuid, p_progress int) returns void language plpgsql security definer
set search_path = public as $$
declare s stories; was_completed boolean := false; pr int := least(greatest(coalesce(p_progress, 0), 0), 100);
begin
  select * into s from stories where id = p_story and status = 'published';
  if s.id is null or s.user_id = auth.uid() then return; end if;
  if auth.uid() is not null then
    select completed into was_completed from reading_history where user_id = auth.uid() and story_id = p_story;
    insert into reading_history (user_id, story_id, progress, completed) values (auth.uid(), p_story, pr, pr >= 90)
      on conflict (user_id, story_id) do update set progress = greatest(reading_history.progress, excluded.progress),
        completed = reading_history.completed or excluded.completed, last_read_at = now();
    if coalesce(was_completed, false) or pr < 90 then return; end if;
  elsif pr < 90 then
    return;
  end if;
  update stories set reads = reads + 1 where id = p_story;
  insert into story_stats_daily (story_id, reads) values (p_story, 1)
    on conflict (story_id, day) do update set reads = story_stats_daily.reads + 1;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Discovery
-- ---------------------------------------------------------------------------------------------
create function trending_stories(p_limit int default 10) returns setof stories language sql stable
set search_path = public as $$
  select * from stories
   where status = 'published' and published_at > now() - interval '30 days'
   order by (recommends * 3 + comments_count * 2 + reads + views * 0.1)
            / power(extract(epoch from (now() - published_at)) / 3600 + 2, 1.3) desc, published_at desc
   limit least(p_limit, 50)
$$;

create function related_stories(p_story uuid, p_limit int default 4) returns setof stories language sql stable
set search_path = public as $$
  select r.* from stories r, stories s
   where s.id = p_story and r.id <> s.id and r.status = 'published'
     and (r.category = s.category or r.tags && s.tags)
   order by cardinality(array(select unnest(r.tags) intersect select unnest(s.tags))) desc,
            (r.category = s.category) desc, r.recommends desc, r.published_at desc
   limit least(p_limit, 12)
$$;

-- Signed-in: followed authors + categories from reading history; falls back to trending.
create function recommended_stories(p_limit int default 10) returns setof stories language sql stable
security invoker set search_path = public as $$
  with cats as (
    select s.category from reading_history h join stories s on s.id = h.story_id
     where h.user_id = auth.uid() group by s.category order by count(*) desc limit 3)
  select st.* from stories st
   where st.status = 'published' and st.user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000')
     and not exists (select 1 from reading_history h where h.user_id = auth.uid() and h.story_id = st.id)
     and (st.user_id in (select following_id from follows where follower_id = auth.uid())
          or st.category in (select category from cats))
   order by (st.user_id in (select following_id from follows where follower_id = auth.uid())) desc,
            st.published_at desc
   limit least(p_limit, 50)
$$;

create function search_stories(p_query text, p_limit int default 20) returns setof stories language sql stable
set search_path = public as $$
  select * from stories
   where status = 'published' and search @@ websearch_to_tsquery('simple', p_query)
   order by ts_rank(search, websearch_to_tsquery('simple', p_query)) desc, published_at desc
   limit least(p_limit, 50)
$$;

-- Author analytics for the signed-in author only.
create function my_story_stats(p_days int default 30) returns table (day date, views bigint, reads bigint)
language sql stable security definer set search_path = public as $$
  select d::date, coalesce(sum(x.views), 0), coalesce(sum(x.reads), 0)
    from generate_series(current_date - (least(p_days, 365) - 1), current_date, interval '1 day') d
    left join story_stats_daily x on x.day = d::date
     and x.story_id in (select id from stories where user_id = auth.uid())
   group by d order by d
$$;

-- ---------------------------------------------------------------------------------------------
-- Reports: resolve the owner of whatever is being reported (all content types now exist)
-- ---------------------------------------------------------------------------------------------
create function reports_fill() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.target_user_id := case new.target_type
    when 'post' then (select user_id from posts where id = new.target_id)
    when 'comment' then (select user_id from comments where id = new.target_id)
    when 'story' then (select user_id from stories where id = new.target_id)
    when 'story_comment' then (select user_id from story_comments where id = new.target_id)
    when 'profile' then (select id from profiles where id = new.target_id) end;
  if new.target_user_id is null then raise exception 'The reported item does not exist.'; end if;
  if new.target_type = 'post' then new.post_id := new.target_id; else new.post_id := null; end if;
  new.status := 'open'; new.handled_by := null; new.handled_at := null; new.resolution := null;
  return new;
end $$;
create trigger reports_fill before insert on reports for each row execute function reports_fill();
