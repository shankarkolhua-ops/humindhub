-- Database-level security tests: RBAC, 2FA gating, privacy, audit immutability, moderation flows.
-- Run: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(111);

-- ---------- helpers ----------
create schema tests;
create function tests.mk(p_name text, p_role text default 'user') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_name || '@test.local', now(),
          jsonb_build_object('username', p_name, 'name', initcap(p_name)), now(), now());
  update public.profiles set role = p_role, status = 'active' where id = v;   -- approved members (see 002 for approval)
  return v;
end $$;
create function tests.as_user(p_id uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal,
                     'session_id', gen_random_uuid())::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function tests.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;
create function tests.as_postgres() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
grant usage on schema tests to anon, authenticated;
grant execute on all functions in schema tests to anon, authenticated;

create temp table ids (k text primary key, v uuid);
grant all on ids to anon, authenticated;
insert into ids values
  ('super', tests.mk('super1', 'super_admin')), ('super2', tests.mk('super2', 'super_admin')),
  ('admin', tests.mk('admin1', 'admin')), ('mod', tests.mk('mod1', 'moderator')), ('mod2', tests.mk('mod2', 'moderator')),
  ('alice', tests.mk('alice')), ('bob', tests.mk('bob')), ('carol', tests.mk('carol'));
create function tests.id(k text) returns uuid language sql stable as $$ select v from ids where ids.k = $1 $$;
grant execute on function tests.id(text) to anon, authenticated;

-- ---------- profile creation & usernames ----------
select is((select username from profiles where id = tests.id('alice')), 'alice', 'profile created from sign-up metadata');
select ok(not username_available('alice'), 'taken username is unavailable');
select ok(not username_available('admin'), 'reserved username is unavailable');
select ok(username_available('fresh_name'), 'free username is available');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dup@test.local',
        '{"username":"alice","name":"Dup"}');
select ok((select username from profiles p join auth.users u on u.id = p.id where u.email = 'dup@test.local') <> 'alice',
          'colliding username does not break sign-up');
select is((select onboarded from profiles p join auth.users u on u.id = p.id where u.email = 'dup@test.local'), false,
          'collision forces onboarding to pick a username');

-- ---------- column privacy ----------
select tests.as_anon();
select throws_ok($$ select last_seen_at from profiles limit 1 $$, '42501', null, 'anon cannot read last_seen_at');
select lives_ok($$ select id, username, name from profiles limit 1 $$, 'anon can read public profile columns');
select tests.as_user(tests.id('bob'));
select throws_ok($$ select suspended_until from profiles limit 1 $$, '42501', null, 'users cannot read suspended_until of others');
select tests.as_user(tests.id('alice'));
update profiles set visibility = 'members' where id = tests.id('alice');
select tests.as_anon();
select is((select count(*)::int from profiles where username = 'alice'), 0, 'members-only profile hidden from anon');
select tests.as_user(tests.id('bob'));
select is((select count(*)::int from profiles where username = 'alice'), 1, 'members-only profile visible to members');

-- ---------- private messages ----------
select tests.as_user(tests.id('alice'));
create temp table dm as select start_dm(tests.id('bob')) as id;
grant all on dm to anon, authenticated;
insert into messages (conversation_id, user_id, body) select id, tests.id('alice'), 'secret hello' from dm;
select tests.as_user(tests.id('bob'));
select is((select count(*)::int from messages where conversation_id = (select id from dm)), 1, 'DM visible to member');
select tests.as_user(tests.id('carol'));
select is((select count(*)::int from messages where conversation_id = (select id from dm)), 0, 'DM invisible to non-member');
select tests.as_user(tests.id('super'), 'aal2');
select is((select count(*)::int from messages where conversation_id = (select id from dm)), 0, 'DM invisible to super admin');
select tests.as_user(tests.id('admin'), 'aal2');
select is((select count(*)::int from messages where conversation_id = (select id from dm)), 0, 'DM invisible to admin');
-- message cannot be moved into another conversation
select tests.as_user(tests.id('alice'));
select throws_ok($$ update messages set conversation_id = gen_random_uuid() where user_id = tests.id('alice') $$, '42501', null,
                 'message conversation_id is not updatable');

-- ---------- private attachments ----------
select tests.as_user(tests.id('alice'));
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                   select 'chat', id || '/' || tests.id('alice') || '/a.png', tests.id('alice')::text from dm $$,
                'member uploads into own folder of the conversation');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                    select 'chat', id || '/' || tests.id('bob') || '/b.png', tests.id('alice')::text from dm $$,
                 '42501', null, 'member cannot upload into another member''s folder');
select lives_ok($$ insert into messages (conversation_id, user_id, attachment_path, attachment_type, attachment_name, attachment_size)
                   select id, tests.id('alice'), id || '/' || tests.id('alice') || '/a.png', 'image/png', 'a.png', 120 from dm $$,
                'attachment-only message is allowed');
select throws_ok($$ insert into messages (conversation_id, user_id, attachment_path, attachment_type, attachment_name, attachment_size)
                    select id, tests.id('alice'), gen_random_uuid() || '/' || tests.id('alice') || '/a.png', 'image/png', 'a.png', 120 from dm $$,
                 '23514', null, 'attachment must live in this conversation''s folder');
select throws_ok($$ insert into messages (conversation_id, user_id, body) select id, tests.id('alice'), '' from dm $$,
                 '23514', null, 'empty message without attachment is rejected');
select tests.as_user(tests.id('bob'));
select is((select count(*)::int from storage.objects where bucket_id = 'chat' and name like (select id::text from dm) || '/%'), 1,
          'other member can see the attachment');
select tests.as_user(tests.id('carol'));
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                    select 'chat', id || '/' || tests.id('carol') || '/c.png', tests.id('carol')::text from dm $$,
                 '42501', null, 'non-member cannot upload into the conversation');
select is((select count(*)::int from storage.objects where bucket_id = 'chat'), 0, 'non-member sees no attachments');
select tests.as_user(tests.id('super'), 'aal2');
select is((select count(*)::int from storage.objects where bucket_id = 'chat'), 0, 'super admin sees no attachments');
select tests.as_postgres();
select is((select public from storage.buckets where id = 'chat'), false, 'chat bucket is private');

-- ---------- 2FA gating of staff permissions ----------
select tests.as_user(tests.id('admin'), 'aal1');
select ok(not has_perm('analytics.view'), 'admin without 2FA session has no permissions');
select throws_ok($$ select admin_overview() $$, '42501', null, 'admin_overview requires 2FA session');
select tests.as_user(tests.id('admin'), 'aal2');
select ok(has_perm('analytics.view'), 'admin with 2FA session has analytics.view');
select lives_ok($$ select admin_overview() $$, 'admin_overview works for admin at aal2');
select tests.as_user(tests.id('mod'), 'aal2');
select throws_ok($$ select admin_overview() $$, '42501', null, 'moderator cannot view analytics');
select ok(has_perm('reports.review'), 'moderator can review reports');
select tests.as_user(tests.id('alice'), 'aal2');
select throws_ok($$ select * from mod_report_queue() $$, '42501', null, 'normal user cannot open report queue');

-- ---------- internal functions are not callable ----------
select throws_ok($$ select write_audit('system','x',null,null,null,null) $$, '42501', null, 'write_audit not callable by users');
select throws_ok($$ select notify(tests.id('bob'),'follow',null,null,'x') $$, '42501', null, 'notify not callable by users');

-- ---------- posts: owner cannot unhide moderated content ----------
select tests.as_user(tests.id('alice'));
insert into posts (user_id, kind, category, title, body) values (tests.id('alice'), 'learn', 'Notes', 'Alice notes', 'Some useful notes here');
create temp table p1 as select id from posts where title = 'Alice notes';
grant all on p1 to anon, authenticated;
select tests.as_user(tests.id('bob'));
insert into reports (reporter_id, target_type, target_id, category, reason) select tests.id('bob'), 'post', id, 'spam', 'This is spam' from p1;
select is((select target_user_id from reports where target_id = (select id from p1)), tests.id('alice'), 'report resolves content owner');
select throws_ok($$ insert into reports (reporter_id, target_type, target_id, category, reason)
                    select tests.id('bob'), 'post', id, 'spam', 'again' from p1 $$, '23505', null, 'duplicate report rejected');
select tests.as_user(tests.id('mod'), 'aal2');
select is((select count(*)::int from mod_report_queue('open', 50) q where q.target_id = (select id from p1)), 1, 'report queue lists the open report');
select is((select q.target_username from mod_report_queue('open', 50) q where q.target_id = (select id from p1)), 'alice', 'queue shows the content owner');
select lives_ok($$ select mod_set_content('post', (select id from p1), true, 'Spam content',
                   (select id from reports where target_id = (select id from p1))) $$, 'moderator hides post');
select is((select status from reports where target_id = (select id from p1)), 'actioned', 'report marked actioned');
select tests.as_user(tests.id('alice'));
select throws_ok($$ update posts set hidden = false where id = (select id from p1) $$, '42501', null, 'owner cannot unhide');
select tests.as_user(tests.id('carol'));
select is((select count(*)::int from posts where id = (select id from p1)), 0, 'hidden post invisible to others');
select is((select count(*)::int from notifications), 0, 'users cannot see others notifications');

-- ---------- audit log ----------
select tests.as_postgres();
select ok(exists (select 1 from audit_log where action = 'content.hidden' and actor_id = tests.id('mod')), 'hide was audited');
select throws_ok($$ update audit_log set reason = 'x' $$, 'P0001', 'audit_log is append-only', 'audit log cannot be updated');
select throws_ok($$ delete from audit_log $$, 'P0001', 'audit_log is append-only', 'audit log cannot be deleted');
select tests.as_user(tests.id('alice'));
select is((select count(*)::int from audit_log), 0, 'normal users cannot read audit log');

-- ---------- appeals ----------
select tests.as_user(tests.id('alice'));
select lives_ok($$ select submit_appeal((select id from my_moderation_actions() limit 1), 'This was my own notes, not spam.') $$,
                'user can appeal a decision about their content');
select tests.as_user(tests.id('bob'));
select throws_ok($$ select submit_appeal((select id from audit_log limit 1), 'Trying to appeal for someone else') $$, 'P0001', null,
                 'cannot appeal decisions about others');
select tests.as_user(tests.id('mod'), 'aal2');
select throws_ok($$ select admin_review_appeal((select id from appeals limit 1), 'upheld', 'Looks fine') $$, '42501', null,
                 'moderators cannot review appeals');
select tests.as_user(tests.id('admin'), 'aal2');
select lives_ok($$ select admin_review_appeal((select id from appeals limit 1), 'overturned', 'Reviewed: legitimate notes.') $$,
                'admin overturns appeal');
select tests.as_postgres();
select is((select hidden from posts where id = (select id from p1)), false, 'overturned appeal restores the post');

-- ---------- suspension ----------
select tests.as_user(tests.id('mod'), 'aal2');
select throws_ok($$ select mod_suspend_user(tests.id('admin'), 3, 'Testing rank') $$, 'P0001', null, 'moderator cannot suspend admin');
select throws_ok($$ select mod_suspend_user(tests.id('mod2'), 3, 'Testing rank') $$, 'P0001', null, 'moderator cannot suspend peer');
select throws_ok($$ select mod_suspend_user(tests.id('carol'), 60, 'Too long') $$, 'P0001', null, 'moderator limited to 30 days');
select throws_ok($$ select mod_suspend_user(tests.id('carol'), 0, 'Ban attempt') $$, '42501', null, 'moderator cannot ban');
select lives_ok($$ select mod_suspend_user(tests.id('carol'), 7, 'Repeated spam') $$, 'moderator suspends user for 7 days');
select tests.as_postgres();
select ok((select banned_until is null from auth.users where id = tests.id('carol')), 'suspension is read-only: sign-in still allowed to appeal');
select tests.as_user(tests.id('carol'));
select throws_ok($$ insert into posts (user_id, kind, category, title, body) values (tests.id('carol'), 'talk', 'AI', 'Hello', 'Suspended user post') $$,
                 '42501', null, 'suspended user cannot post');
select tests.as_user(tests.id('admin'), 'aal2');
select lives_ok($$ select mod_restore_user(tests.id('carol'), 'Suspension lifted early') $$, 'admin restores user');

-- ---------- roles ----------
select tests.as_user(tests.id('admin'), 'aal2');
select throws_ok($$ select admin_set_role(tests.id('alice'), 'admin', 'Promote to admin') $$, 'P0001', null, 'admin cannot create admins');
select lives_ok($$ select admin_set_role(tests.id('alice'), 'contributor', 'Consistently good writing') $$, 'admin verifies contributor');
select throws_ok($$ select admin_set_role(tests.id('admin'), 'user', 'Self demotion') $$, 'P0001', null, 'cannot change own role');
select tests.as_user(tests.id('super'), 'aal2');
select lives_ok($$ select admin_set_role(tests.id('bob'), 'moderator', 'Trusted community member') $$, 'super admin assigns moderator');
select lives_ok($$ select admin_set_role(tests.id('super2'), 'admin', 'Step down to admin') $$, 'super admin demotes another super admin');
select tests.as_postgres();
select ok((select count(*) from audit_log where category = 'role') >= 3, 'role changes are audited');
select tests.as_user(tests.id('alice'));
select throws_ok($$ update profiles set role = 'super_admin' where id = tests.id('alice') $$, '42501', null, 'users cannot set their own role');

-- ---------- stories ----------
select tests.as_user(tests.id('alice'));
insert into stories (user_id, title, content, tags)
values (tests.id('alice'), 'Photosynthesis explained',
        '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Plants convert light into chemical energy through a process with two main stages that happen in the chloroplast and involve water carbon dioxide and sunlight working together every single day across the planet"}]}]}',
        array['Biology', ' biology', 'Plant Science', 'bad tag!']);
create temp table s1 as select id from stories where title = 'Photosynthesis explained';
grant all on s1 to anon, authenticated;
select is((select word_count from stories where id = (select id from s1)), 33, 'word count computed by the database');
select is(tiptap_text('{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Bold"},{"type":"text","marks":[{"type":"bold"}],"text":"ness"},{"type":"text","text":" matters."}]},{"type":"heading","content":[{"type":"text","text":"Next"}]}]}'),
          'Boldness matters. Next  ', 'formatting inside a word does not split it; blocks are separated');
select is((select tags from stories where id = (select id from s1)), array['biology', 'plant-science'], 'tags normalised and deduplicated');
select throws_ok($$ update stories set status = 'published' where id = (select id from s1) $$, '42501', null, 'status cannot be set directly');
select throws_ok($$ select publish_story((select id from s1)) $$, 'P0001', null, 'publish requires category and rights confirmation');
update stories set category = 'science', original_confirmed = true where id = (select id from s1);
select tests.as_anon();
select is((select count(*)::int from stories where id = (select id from s1)), 0, 'draft invisible to anon');
select tests.as_user(tests.id('alice'));
select ok((select publish_story((select id from s1))) like 'photosynthesis-explained-%', 'publish returns slug');
select tests.as_anon();
select is((select count(*)::int from stories where id = (select id from s1)), 1, 'published story visible to anon');
select tests.as_user(tests.id('bob'));
select record_story_view((select id from s1));
select record_story_view((select id from s1));
select record_story_progress((select id from s1), 100);
select tests.as_user(tests.id('alice'));
select record_story_view((select id from s1));
select tests.as_postgres();
select is((select views || '/' || reads from stories where id = (select id from s1)), '1/1',
          'views deduplicated per reader per day; author views ignored');
select tests.as_user(tests.id('carol'));
select is((select count(*)::int from story_stats_daily), 0, 'non-authors cannot read story stats');
select is((select count(*)::int from reading_history), 0, 'reading history is private');

-- ---------- user-supplied media URLs ----------
-- Only files in the owner's own folder of the public media bucket (no javascript:, no third-party trackers).
select tests.as_user(tests.id('bob'));
select throws_ok(format($q$ insert into posts (user_id, kind, category, title, body, media_url, media_type, media_name)
  values (%L, 'talk', 'AI', 'XSS try', 'javascript link attempt', 'javascript:alert(document.domain)', 'application/pdf', 'x.pdf') $q$,
  tests.id('bob')), '23514', 'new row for relation "posts" violates check constraint "posts_media_url_check"', 'javascript: media URL is rejected');
select throws_ok(format($q$ insert into posts (user_id, kind, category, title, body, media_url, media_type)
  values (%L, 'talk', 'AI', 'Pixel try', 'third-party image attempt', 'https://tracker.example/p.gif', 'image/gif') $q$,
  tests.id('bob')), '23514', 'new row for relation "posts" violates check constraint "posts_media_url_check"', 'third-party media URL is rejected');
select throws_ok(format($q$ insert into posts (user_id, kind, category, title, body, media_url, media_type)
  values (%L, 'talk', 'AI', 'Foreign file', 'someone else''s upload', %L, 'image/png') $q$,
  tests.id('bob'), 'http://127.0.0.1:54321/storage/v1/object/public/media/' || tests.id('alice') || '/files/1-a.png'),
  '23514', 'new row for relation "posts" violates check constraint "posts_media_url_check"', 'media URL in another user''s folder is rejected');
select throws_ok(format($q$ insert into posts (user_id, kind, category, title, body, media_url, media_type)
  values (%L, 'talk', 'AI', 'Traversal', 'path traversal attempt', %L, 'image/png') $q$,
  tests.id('bob'), 'http://127.0.0.1:54321/storage/v1/object/public/media/' || tests.id('bob') || '/../' || tests.id('alice') || '/a.png'),
  '23514', 'new row for relation "posts" violates check constraint "posts_media_url_check"', 'dot-dot path segments are rejected');
select lives_ok(format($q$ insert into posts (user_id, kind, category, title, body, media_url, media_type, media_name)
  values (%L, 'talk', 'AI', 'Own upload', 'attachment in own folder', %L, 'application/pdf', 'notes.pdf') $q$,
  tests.id('bob'), 'https://abc.supabase.co/storage/v1/object/public/media/' || tests.id('bob') || '/files/1796-notes.pdf'),
  'upload URL in own folder is accepted');
select throws_ok($$ update profiles set avatar_url = 'https://tracker.example/pixel.gif?u=1' where id = tests.id('bob') $$,
  '23514', 'new row for relation "profiles" violates check constraint "profiles_avatar_url_check"', 'third-party avatar URL is rejected');
select lives_ok(format($q$ update profiles set avatar_url = %L where id = %L $q$,
  'http://127.0.0.1:54321/storage/v1/object/public/media/' || tests.id('bob') || '/avatar/1-me.png', tests.id('bob')),
  'own avatar upload URL is accepted');
select throws_ok(format($q$ insert into stories (user_id, title, cover_url) values (%L, 'Cover try', 'https://tracker.example/c.png') $q$,
  tests.id('bob')), '23514', 'new row for relation "stories" violates check constraint "stories_cover_url_check"', 'third-party story cover is rejected');

-- ---------- visitors (anon role) ----------
select tests.as_postgres();
insert into conversations (name, is_group, is_public, created_by) values
  ('Visitor test public', true, true, tests.id('bob')), ('Visitor test private', true, false, tests.id('bob'));
insert into members (conversation_id, user_id) select id, tests.id('bob') from conversations where name like 'Visitor test %';
select tests.as_anon();
select is((select count(*)::int from group_directory() where name = 'Visitor test public' and not is_member), 1, 'visitors see public groups in the directory');
select is((select count(*)::int from group_directory() where name = 'Visitor test private'), 0, 'visitors never see private groups');
select throws_ok($$ select 1 from conversations limit 1 $$, '42501', null, 'visitors cannot read conversations directly');
select throws_ok($$ select join_group('00000000-0000-0000-0000-000000000000') $$, '42501', null, 'visitors cannot join groups');
select throws_ok($$ select 1 from bookmarks limit 1 $$, '42501', null, 'visitors cannot read saved posts');
select throws_ok($$ select 1 from story_bookmarks limit 1 $$, '42501', null, 'visitors cannot read saved stories');
select throws_ok($$ select 1 from support_tickets limit 1 $$, '42501', null, 'visitors cannot read support tickets');
select throws_ok($$ insert into posts (user_id, kind, category, title, body) values (tests.id('bob'), 'learn', 'Question', 'Visitor post', 'Visitors cannot post this') $$,
  '42501', null, 'visitors cannot post');
select throws_ok($$ select 1 from messages limit 1 $$, '42501', null, 'visitors cannot read messages');
select throws_ok($$ select 1 from members limit 1 $$, '42501', null, 'visitors cannot read conversation memberships');
select throws_ok($$ select 1 from notifications limit 1 $$, '42501', null, 'visitors cannot read notifications');
select throws_ok($$ select 1 from reports limit 1 $$, '42501', null, 'visitors cannot read reports');
select throws_ok($$ select 1 from audit_log limit 1 $$, '42501', null, 'visitors cannot read the audit log');
select throws_ok($$ select 1 from reading_history limit 1 $$, '42501', null, 'visitors cannot read reading history');
select throws_ok($$ select * from recommended_stories(5) $$, '42501', null, 'visitors cannot call personal recommendations');

-- ---------- privacy access workflow ----------
select tests.as_user(tests.id('super'), 'aal2');
create temp table pr as select admin_request_privacy_access(tests.id('carol'), 'messages', 'Court order 123 requesting records', 'REF-1') as id;
grant all on pr to anon, authenticated;
select throws_ok($$ select admin_decide_privacy_access((select id from pr), 'approved', 'ok') $$, 'P0001', null,
                 'requester cannot approve own privacy request');

-- ---------- account deletion ----------
select tests.as_user(tests.id('carol'));
select lives_ok($$ select delete_my_account('DELETE') $$, 'user deletes own account');
select tests.as_postgres();
select is((select count(*)::int from profiles where id = tests.id('carol')), 0, 'profile removed on deletion');

-- ---------- 2FA enforced at the data layer ----------
select tests.as_postgres();
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), tests.id('alice'), 'phone', 'totp', 'verified', now(), now(), 'x');
select tests.as_user(tests.id('alice'), 'aal1');
select is((select count(*)::int from stories where user_id = tests.id('alice')), 0, 'aal1 session of 2FA user reads nothing');
select throws_ok($$ select export_my_data() $$, '42501', null, 'aal1 session of 2FA user cannot export data');
select throws_ok($$ select start_dm(tests.id('bob')) $$, '42501', null, 'aal1 session of 2FA user cannot open DMs');
select tests.as_user(tests.id('alice'), 'aal2');
select is((select count(*)::int from stories where user_id = tests.id('alice')), 1, 'aal2 session reads own data');
select tests.as_user(tests.id('admin'), 'aal2');
select lives_ok($$ select mod_suspend_user(tests.id('alice'), 0, 'Ban for test') $$, 'admin can ban');
select tests.as_postgres();
select ok((select banned_until = 'infinity' from auth.users where id = tests.id('alice')), 'ban blocks sign-in at auth layer');

select * from finish();
rollback;
