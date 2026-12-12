-- Member approval: new accounts wait for staff approval; the database refuses their writes until then.
-- Run: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

-- ---------- helpers ----------
create schema tests;
-- p_status null keeps the database default, so the test sees what a real sign-up gets.
create function tests.mk(p_name text, p_role text default 'user', p_status text default null, p_confirmed boolean default true)
returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_name || '@test.local',
          case when p_confirmed then now() end, jsonb_build_object('username', p_name, 'name', initcap(p_name)), now(), now());
  update public.profiles set role = p_role, status = coalesce(p_status, status) where id = v;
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
  ('owner', tests.mk('apv_owner', 'super_admin', 'active')), ('admin', tests.mk('apv_admin', 'admin', 'active')),
  ('mod', tests.mk('apv_mod', 'moderator', 'active')), ('member', tests.mk('apv_member', 'user', 'active')),
  ('newbie', tests.mk('apv_newbie')), ('newbie2', tests.mk('apv_newbie2')), ('newbie3', tests.mk('apv_newbie3')),
  ('unverified', tests.mk('apv_unverified', 'user', null, false)), ('private', tests.mk('apv_private', 'user', 'active'));
update profiles set visibility = 'members' where id = (select v from ids where k = 'private');
create function tests.id(k text) returns uuid language sql stable as $$ select v from ids where ids.k = $1 $$;
grant execute on function tests.id(text) to anon, authenticated;
create function tests.rooms(p_user uuid) returns int language sql stable as $$
  select count(*)::int from members m join conversations c on c.id = m.conversation_id where m.user_id = p_user and c.auto_join $$;
create function tests.starter_rooms() returns int language sql stable as $$
  select count(*)::int from conversations where is_group and auto_join $$;

insert into posts (user_id, kind, category, title, body)
values (tests.id('member'), 'learn', 'Question', 'Approval test post', 'Something to reply to');
create temp table p1 as select id from posts where title = 'Approval test post' and user_id = tests.id('member');
grant all on p1 to anon, authenticated;
create temp table room as select id from conversations where is_group and is_public limit 1;
grant all on room to anon, authenticated;

-- ---------- a new account waits ----------
select is((select status from profiles where id = tests.id('newbie')), 'pending', 'new accounts start as pending');
select ok(tests.starter_rooms() > 0, 'the database has starter rooms to join');
select is(tests.rooms(tests.id('newbie')), 0, 'waiting accounts are not put in the starter rooms');

select tests.as_user(tests.id('newbie'));
select throws_ok($$ insert into posts (user_id, kind, category, title, body)
                    values (tests.id('newbie'), 'learn', 'Question', 'Waiting post', 'Should be refused') $$,
                 '42501', null, 'waiting account cannot post');
select throws_ok($$ insert into comments (post_id, user_id, body) select id, tests.id('newbie'), 'Hi' from p1 $$,
                 '42501', null, 'waiting account cannot comment');
select throws_ok($$ insert into likes (post_id, user_id) select id, tests.id('newbie') from p1 $$,
                 '42501', null, 'waiting account cannot like');
select throws_ok($$ insert into follows (follower_id, following_id) values (tests.id('newbie'), tests.id('member')) $$,
                 '42501', null, 'waiting account cannot follow');
select throws_ok($$ insert into stories (user_id, title) values (tests.id('newbie'), 'Waiting story') $$,
                 '42501', null, 'waiting account cannot write stories');
select throws_ok($$ select start_dm(tests.id('member')) $$, 'P0001', 'Your account cannot send messages right now.',
                 'waiting account cannot open direct messages');
select throws_ok($$ select create_group('Waiting group', 'Maths', 'x', true) $$, 'P0001',
                 'Your account cannot create groups right now.', 'waiting account cannot create groups');
select throws_ok($$ select join_group((select id from room)) $$, 'P0001', 'Your account cannot join groups right now.',
                 'waiting account cannot join groups');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id)
                    values ('media', tests.id('newbie') || '/a.png', tests.id('newbie')::text) $$,
                 '42501', null, 'waiting account cannot upload files');
select throws_ok($$ update profiles set status = 'active' where id = tests.id('newbie') $$,
                 '42501', null, 'waiting account cannot change its own status');
select throws_ok($$ select admin_approve_user(tests.id('newbie')) $$, '42501', null, 'waiting account cannot approve itself');

-- What a waiting account can still do.
select lives_ok($$ update profiles set bio = 'I study physics in Patna' where id = tests.id('newbie') $$,
                'waiting account can fill in its profile');
select lives_ok($$ insert into bookmarks (post_id, user_id) select id, tests.id('newbie') from p1 $$,
                'waiting account can save posts privately');
select lives_ok($$ insert into reports (reporter_id, target_type, target_id, category, reason)
                   select tests.id('newbie'), 'post', id, 'spam', 'Looks like spam to me' from p1 $$,
                'waiting account can report harmful content');
select lives_ok($$ select export_my_data() $$, 'waiting account can export its data');

-- ---------- waiting accounts are hidden ----------
select is((select count(*)::int from profiles where id = tests.id('newbie')), 1, 'a waiting account sees its own profile');
select tests.as_anon();
select is((select count(*)::int from profiles where id = tests.id('newbie')), 0, 'visitors cannot see waiting accounts');
select tests.as_user(tests.id('member'));
select is((select count(*)::int from profiles where id = tests.id('newbie')), 0, 'members cannot see waiting accounts');
select tests.as_user(tests.id('admin'), 'aal2');
select is((select count(*)::int from profiles where id = tests.id('newbie')), 1, 'staff who can view users see waiting accounts');
select tests.as_user(tests.id('newbie'));
select is((select count(*)::int from profiles where id = tests.id('private')), 0,
          'a waiting account cannot open members-only profiles (it is not a member yet)');
select tests.as_user(tests.id('member'));
select is((select count(*)::int from profiles where id = tests.id('private')), 1, 'approved members can open members-only profiles');

-- ---------- the join-request queue ----------
select tests.as_anon();
select throws_ok($$ select * from admin_join_requests() $$, '42501', null, 'visitors cannot list join requests');
select tests.as_user(tests.id('member'), 'aal2');
select throws_ok($$ select * from admin_join_requests() $$, '42501', null, 'members cannot list join requests');
select tests.as_user(tests.id('mod'), 'aal2');
select throws_ok($$ select * from admin_join_requests() $$, '42501', null, 'moderators cannot list join requests');
select tests.as_user(tests.id('admin'), 'aal1');
select throws_ok($$ select * from admin_join_requests() $$, '42501', null, 'join requests need a 2FA-verified session');
select tests.as_user(tests.id('admin'), 'aal2');
select ok(exists (select 1 from admin_join_requests() where id = tests.id('newbie')), 'admin sees a verified waiting account');
select ok(not exists (select 1 from admin_join_requests() where id = tests.id('unverified')), 'unverified sign-ups are not listed');
select is((select email from admin_join_requests() where id = tests.id('newbie')), 'apv_newbie@test.local',
          'admin sees the email of a join request');
select ok(admin_pending_count() >= 3, 'pending count includes the verified waiting accounts');

-- ---------- approve ----------
select tests.as_user(tests.id('mod'), 'aal2');
select throws_ok($$ select admin_approve_user(tests.id('newbie')) $$, '42501', null, 'moderators cannot approve');
select tests.as_user(tests.id('admin'), 'aal1');
select throws_ok($$ select admin_approve_user(tests.id('newbie')) $$, '42501', null, 'approving needs a 2FA-verified session');
select tests.as_user(tests.id('admin'), 'aal2');
select throws_ok($$ select admin_approve_user(tests.id('unverified')) $$, 'P0001',
                 'This person has not verified their email yet.', 'unverified accounts cannot be approved');
select throws_ok($$ select admin_approve_user(tests.id('member')) $$, 'P0001',
                 'This account is not waiting for approval.', 'active accounts are not approved again');
select lives_ok($$ select admin_approve_user(tests.id('newbie')) $$, 'admin approves a waiting account');
select tests.as_postgres();
select is((select status from profiles where id = tests.id('newbie')), 'active', 'approved account is active');
select is(tests.rooms(tests.id('newbie')), tests.starter_rooms(), 'approved account joins the starter rooms');
select ok(exists (select 1 from audit_log where action = 'user.approved' and target_user_id = tests.id('newbie')
                  and actor_id = tests.id('admin')), 'approval is in the audit log with the approver');
select ok(exists (select 1 from notifications where user_id = tests.id('newbie') and type = 'account' and actor_id is null),
          'approved person gets a notice from HumindHub, not from a named staff member');
select tests.as_user(tests.id('newbie'));
select lives_ok($$ insert into posts (user_id, kind, category, title, body)
                   values (tests.id('newbie'), 'learn', 'Question', 'First post', 'Approved and posting') $$,
                'approved account can post');

-- ---------- reject ----------
select tests.as_user(tests.id('admin'), 'aal2');
select throws_ok($$ select admin_reject_user(tests.id('newbie2'), 'no') $$, 'P0001', 'Give a reason (5+ characters).',
                 'rejecting needs a reason');
select lives_ok($$ select admin_reject_user(tests.id('newbie2'), 'Spam account, fake details') $$, 'admin rejects a waiting account');
select tests.as_postgres();
select is((select status from profiles where id = tests.id('newbie2')), 'rejected', 'rejected account is marked rejected');
select ok(exists (select 1 from audit_log where action = 'user.rejected' and target_user_id = tests.id('newbie2')
                  and reason = 'Spam account, fake details'), 'rejection is in the audit log with the reason');
select ok(exists (select 1 from notifications where user_id = tests.id('newbie2') and type = 'account')
          and not exists (select 1 from notifications where user_id = tests.id('newbie2') and preview like '%Spam%'),
          'rejected person gets a notice that does not show the staff reason');
select tests.as_user(tests.id('newbie2'));
select throws_ok($$ insert into posts (user_id, kind, category, title, body)
                    values (tests.id('newbie2'), 'learn', 'Question', 'Rejected post', 'Should be refused') $$,
                 '42501', null, 'rejected account cannot post');
select tests.as_anon();
select is((select count(*)::int from profiles where id = tests.id('newbie2')), 0, 'rejected accounts stay hidden');
select tests.as_user(tests.id('admin'), 'aal2');
select throws_ok($$ select admin_reject_user(tests.id('newbie2'), 'Rejecting twice') $$, 'P0001',
                 'This account is not waiting for approval.', 'a rejected account is not rejected again');
select lives_ok($$ select admin_approve_user(tests.id('newbie2')) $$, 'a rejected account can be approved later');
select tests.as_postgres();
select is((select status from profiles where id = tests.id('newbie2')), 'active', 'late approval makes the account active');

-- ---------- moderation cannot skip approval ----------
select tests.as_user(tests.id('admin'), 'aal2');
select throws_ok($$ select mod_suspend_user(tests.id('newbie3'), 3, 'Testing a suspension') $$, 'P0001',
                 'This account has not been approved. Reject it from Join requests instead.',
                 'waiting accounts cannot be suspended (a restore would skip approval)');
select throws_ok($$ select mod_suspend_user(tests.id('newbie3'), 0, 'Testing a ban here') $$, 'P0001',
                 'This account has not been approved. Reject it from Join requests instead.',
                 'waiting accounts cannot be banned (an appeal would skip approval)');

-- ---------- the first owner ----------
select tests.as_user(tests.id('member'), 'aal2');
select throws_ok($$ select bootstrap_owner('apv_member@test.local') $$, '42501', null, 'members cannot run the owner set-up');
select tests.as_anon();
select throws_ok($$ select bootstrap_owner('apv_member@test.local') $$, '42501', null, 'visitors cannot run the owner set-up');
select tests.as_postgres();
select throws_ok($$ select bootstrap_owner('apv_newbie3@test.local') $$, 'P0001',
                 'An owner (Super Admin) already exists. Assign roles from the Control Centre instead.',
                 'owner set-up refuses while an owner exists');
update profiles set role = 'admin' where role = 'super_admin';
select throws_ok($$ select bootstrap_owner('nobody@test.local') $$, 'P0001', 'No account uses that email. Sign up first.',
                 'owner set-up needs an existing account');
select throws_ok($$ select bootstrap_owner('apv_unverified@test.local') $$, 'P0001',
                 'That email is not verified yet. Open the verification email first.', 'owner set-up needs a verified email');
select lives_ok($$ select bootstrap_owner('  APV_NEWBIE3@test.local ') $$, 'owner set-up works for a verified email (any case)');
select ok((select role = 'super_admin' and status = 'active' from profiles where id = tests.id('newbie3')),
          'the owner is an active Super Admin');
select is(tests.rooms(tests.id('newbie3')), tests.starter_rooms(), 'the owner joins the starter rooms');
select ok(exists (select 1 from audit_log where action = 'owner.bootstrapped' and target_user_id = tests.id('newbie3')),
          'owner set-up is in the audit log');
select throws_ok($$ select bootstrap_owner('apv_member@test.local') $$, 'P0001',
                 'An owner (Super Admin) already exists. Assign roles from the Control Centre instead.',
                 'owner set-up works only once');

select * from finish();
rollback;
