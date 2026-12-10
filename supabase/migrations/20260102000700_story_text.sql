-- Story plain text: join the text of inline nodes within a block directly and separate blocks with
-- a space. The previous jsonpath version put a space between every text node, so a word split by
-- formatting ("**bold**ness") or punctuation after a link counted twice, and the stored word count
-- and reading time could differ from what the editor shows.
create or replace function tiptap_text(n jsonb) returns text language plpgsql immutable
set search_path = public as $$
begin
  if jsonb_typeof(n) <> 'object' then return ''; end if;
  if n ? 'text' then return coalesce(n ->> 'text', ''); end if;
  if jsonb_typeof(n -> 'content') <> 'array' then return ' '; end if;   -- leaf block: image, video, rule, break
  return (select coalesce(string_agg(tiptap_text(c), '' order by i), '')
            from jsonb_array_elements(n -> 'content') with ordinality t(c, i)) || ' ';
end $$;
-- Pure function; the stories trigger runs it as the writing user, so authenticated keeps EXECUTE.
revoke execute on function tiptap_text(jsonb) from public, anon;
grant execute on function tiptap_text(jsonb) to authenticated;

create or replace function stories_derive() returns trigger language plpgsql set search_path = public as $$
declare t text; clean text[] := '{}'; x text;
begin
  if tg_op = 'INSERT' or new.content is distinct from old.content then
    t := tiptap_text(coalesce(new.content, '{}'::jsonb));
    new.plain_text := left(trim(regexp_replace(t, '\s+', ' ', 'g')), 200000);
    new.word_count := coalesce(array_length(regexp_split_to_array(nullif(new.plain_text, ''), '\s+'), 1), 0);
    new.reading_minutes := greatest(1, ceil(new.word_count / 230.0))::int;
    new.excerpt := left(new.plain_text, 240);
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

-- Recompute existing rows without touching updated_at (open editors use it to detect conflicts).
alter table stories disable trigger stories_derive;
update stories s set plain_text = d.pt,
  word_count = coalesce(array_length(regexp_split_to_array(nullif(d.pt, ''), '\s+'), 1), 0),
  reading_minutes = greatest(1, ceil(coalesce(array_length(regexp_split_to_array(nullif(d.pt, ''), '\s+'), 1), 0) / 230.0))::int,
  excerpt = left(d.pt, 240),
  search = setweight(to_tsvector('simple', coalesce(s.title, '')), 'A') ||
           setweight(to_tsvector('simple', coalesce(s.subtitle, '')), 'B') ||
           setweight(to_tsvector('simple', array_to_string(s.tags, ' ')), 'B') ||
           setweight(to_tsvector('simple', left(d.pt, 100000)), 'C')
from (select id, left(trim(regexp_replace(tiptap_text(coalesce(content, '{}'::jsonb)), '\s+', ' ', 'g')), 200000) pt from stories) d
where d.id = s.id;
alter table stories enable trigger stories_derive;
