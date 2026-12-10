-- Study groups: members can create public (anyone may join) or private (owner adds members) groups.
-- Group messages stay readable by members only; non-members see only the directory entry.
alter table conversations
  add column description text not null default '' check (char_length(description) <= 300),
  add column subject text check (char_length(subject) <= 40),
  add column is_public boolean not null default true,
  add column auto_join boolean not null default false,
  add column created_by uuid references profiles(id) on delete set null;
update conversations set auto_join = true where is_group;   -- the original seeded rooms
alter table conversations add constraint conversations_group_name check (not is_group or char_length(name) between 3 and 60);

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
  insert into members (conversation_id, user_id) select id, new.id from conversations where is_group and auto_join;
  return new;
end $$;

create function group_directory() returns table (id uuid, name text, subject text, description text, is_public boolean,
  members bigint, is_member boolean, is_owner boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.subject, c.description, c.is_public,
         (select count(*) from members m where m.conversation_id = c.id),
         exists (select 1 from members m where m.conversation_id = c.id and m.user_id = auth.uid()),
         c.created_by = auth.uid(), c.created_at
    from conversations c
   where c.is_group and (c.is_public or exists (select 1 from members m where m.conversation_id = c.id and m.user_id = auth.uid()))
   order by 7 desc, 6 desc, c.created_at desc
   limit 300
$$;

create function create_group(p_name text, p_subject text, p_description text, p_public boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform require_mfa_ok();
  if not can_write() then raise exception 'Your account cannot create groups right now.'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 3 and 60 then raise exception 'Group name must be 3–60 characters.'; end if;
  if (select count(*) from conversations where created_by = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can create up to 5 groups per day.';
  end if;
  insert into conversations (name, subject, description, is_group, is_public, created_by)
  values (trim(p_name), nullif(trim(left(coalesce(p_subject, ''), 40)), ''), left(coalesce(trim(p_description), ''), 300), true,
          coalesce(p_public, true), auth.uid())
  returning id into v;
  insert into members values (v, auth.uid());
  return v;
end $$;

create function join_group(p_group uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_mfa_ok();
  if not can_write() then raise exception 'Your account cannot join groups right now.'; end if;
  if not exists (select 1 from conversations where id = p_group and is_group and is_public) then
    raise exception 'Group not found or private.';
  end if;
  insert into members values (p_group, auth.uid()) on conflict do nothing;
end $$;

create function leave_group(p_group uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_mfa_ok();
  delete from members m using conversations c
   where m.conversation_id = p_group and m.user_id = auth.uid() and c.id = m.conversation_id and c.is_group;
end $$;

create function add_group_member(p_group uuid, p_username text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform require_mfa_ok();
  if not exists (select 1 from conversations where id = p_group and is_group and created_by = auth.uid()) then
    raise exception 'Only the group owner can add members.';
  end if;
  select id into v from profiles where username = lower(trim(p_username)) and status = 'active';
  if v is null then raise exception 'User not found.'; end if;
  insert into members values (p_group, v) on conflict do nothing;
end $$;

revoke execute on function group_directory(), create_group(text, text, text, boolean), join_group(uuid), leave_group(uuid),
  add_group_member(uuid, text) from public, anon;
grant execute on function group_directory(), create_group(text, text, text, boolean), join_group(uuid), leave_group(uuid),
  add_group_member(uuid, text) to authenticated;
