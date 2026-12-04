-- HumindHub schema. Run this whole file once in Supabase -> SQL Editor.
create extension if not exists pgcrypto;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  name text not null check (char_length(name) between 1 and 40),
  bio text not null default '' check (char_length(bio) <= 200),
  avatar_url text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);
create table posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('learn','env','talk')),
  category text,
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 10 and 3000),
  area text check (char_length(area) <= 80),
  status text not null default 'open' check (status in ('open','in_progress','solved')),
  media_url text, media_type text, media_name text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create table comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create table likes (post_id uuid references posts(id) on delete cascade, user_id uuid references profiles(id) on delete cascade, primary key (post_id, user_id));
create table bookmarks (post_id uuid references posts(id) on delete cascade, user_id uuid references profiles(id) on delete cascade, primary key (post_id, user_id));
create table follows (
  follower_id uuid references profiles(id) on delete cascade,
  following_id uuid references profiles(id) on delete cascade,
  primary key (follower_id, following_id), check (follower_id <> following_id)
);
create table reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles(id) on delete cascade,
  post_id uuid not null references posts(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 300),
  created_at timestamptz not null default now()
);
create table support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,
  email text not null check (char_length(email) between 5 and 200),
  category text not null, subject text not null check (char_length(subject) between 3 and 100),
  message text not null check (char_length(message) between 10 and 2000),
  created_at timestamptz not null default now()
);
create table conversations (id uuid primary key default gen_random_uuid(), name text, is_group boolean not null default false, created_at timestamptz not null default now());
create table members (conversation_id uuid references conversations(id) on delete cascade, user_id uuid references profiles(id) on delete cascade, primary key (conversation_id, user_id));
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  edited boolean not null default false,
  created_at timestamptz not null default now()
);
create index on posts (kind, created_at desc);
create index on comments (post_id, created_at);
create index on messages (conversation_id, created_at);

insert into conversations (name, is_group) values ('General', true), ('Study help', true), ('Environment', true);

-- helpers
create function is_admin() returns boolean language sql security definer stable set search_path = public
as $$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;
create function is_member(cid uuid) returns boolean language sql security definer stable set search_path = public
as $$ select exists (select 1 from members where conversation_id = cid and user_id = auth.uid()) $$;

-- create a profile automatically on sign-up and join the public study rooms
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, name) values (
    new.id,
    lower(coalesce(new.raw_user_meta_data->>'username', 'user' || substr(replace(new.id::text,'-',''),1,8))),
    coalesce(nullif(new.raw_user_meta_data->>'name',''), 'Member'));
  insert into members (conversation_id, user_id) select id, new.id from conversations where is_group;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- open (or reuse) a private 1-to-1 chat
create function start_dm(other uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if other = auth.uid() then raise exception 'You cannot message yourself'; end if;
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

-- spam protection: per-user rate limits enforced in the database
create function rate_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  execute format('select count(*) from %I where user_id = $1 and created_at > now() - ($2 || '' seconds'')::interval', TG_TABLE_NAME)
    into n using new.user_id, TG_ARGV[1];
  if n >= TG_ARGV[0]::int then raise exception 'Rate limit reached. Please slow down.'; end if;
  return new;
end $$;
create trigger rl_posts before insert on posts for each row execute function rate_limit('10','3600');
create trigger rl_comments before insert on comments for each row execute function rate_limit('30','600');
create trigger rl_messages before insert on messages for each row execute function rate_limit('60','60');

-- row level security
alter table profiles enable row level security;       alter table posts enable row level security;
alter table comments enable row level security;       alter table likes enable row level security;
alter table bookmarks enable row level security;      alter table follows enable row level security;
alter table reports enable row level security;        alter table support_tickets enable row level security;
alter table conversations enable row level security;  alter table members enable row level security;
alter table messages enable row level security;

revoke update on profiles from anon, authenticated;
grant update (username, name, bio, avatar_url) on profiles to authenticated;

create policy "profiles read" on profiles for select using (true);
create policy "profiles edit own" on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "posts read" on posts for select using (not hidden or user_id = auth.uid() or is_admin());
create policy "posts insert" on posts for insert to authenticated with check (user_id = auth.uid());
create policy "posts update" on posts for update to authenticated using (user_id = auth.uid() or is_admin()) with check (user_id = auth.uid() or is_admin());
create policy "posts delete" on posts for delete to authenticated using (user_id = auth.uid() or is_admin());
create policy "comments read" on comments for select using (true);
create policy "comments insert" on comments for insert to authenticated with check (user_id = auth.uid());
create policy "comments delete" on comments for delete to authenticated using (user_id = auth.uid() or is_admin());
create policy "likes read" on likes for select using (true);
create policy "likes insert" on likes for insert to authenticated with check (user_id = auth.uid());
create policy "likes delete" on likes for delete to authenticated using (user_id = auth.uid());
create policy "bookmarks own" on bookmarks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "follows read" on follows for select using (true);
create policy "follows insert" on follows for insert to authenticated with check (follower_id = auth.uid());
create policy "follows delete" on follows for delete to authenticated using (follower_id = auth.uid());
create policy "reports insert" on reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "reports admin read" on reports for select to authenticated using (is_admin());
create policy "reports admin delete" on reports for delete to authenticated using (is_admin());
create policy "tickets insert" on support_tickets for insert to anon, authenticated with check (user_id is null or user_id = auth.uid());
create policy "tickets admin read" on support_tickets for select to authenticated using (is_admin());
create policy "conversations read" on conversations for select to authenticated using (is_member(id));
create policy "members read" on members for select to authenticated using (is_member(conversation_id));
create policy "messages read" on messages for select to authenticated using (is_member(conversation_id));
create policy "messages insert" on messages for insert to authenticated with check (user_id = auth.uid() and is_member(conversation_id));
create policy "messages update" on messages for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "messages delete" on messages for delete to authenticated using (user_id = auth.uid() or is_admin());

-- file storage (notes, photos, videos, voice): anyone can view, members upload into their own folder
insert into storage.buckets (id, name, public, file_size_limit) values ('media', 'media', true, 26214400) on conflict (id) do nothing;
create policy "media read" on storage.objects for select using (bucket_id = 'media');
create policy "media upload" on storage.objects for insert to authenticated with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media delete own" on storage.objects for delete to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- real-time chat
alter publication supabase_realtime add table messages;

-- To make yourself admin after signing up (replace the username):
-- update profiles set role = 'admin' where username = 'your_username';
