// Member approval: a new account can read but not write until an Admin or Super Admin approves it.
// The database refuses its writes (not only the buttons), it stays hidden from others, and staff decide
// from the Control Centre's Join requests list. Every decision is audited; the person is told.
const { test, expect } = require('./fixtures');
const { uid, createUser, login, enableTotp, userToken, storagePut, sql } = require('./helpers');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
// Well-known anon key of the *local* Supabase CLI stack (public by design, like any anon key).
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const one = (q) => sql(q).split('\n')[0];
// A 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

async function seed(tag) {
  const author = await createUser({ username: 'apv_author_' + tag, name: 'Approved Author ' + tag });
  const title = 'Approval feed post ' + tag;
  const postId = one(`insert into posts (user_id, kind, category, title, body)
    values ('${author.id}', 'learn', 'Question', '${title}', 'What limits the speed of light in glass?') returning id`);
  const group = 'Approval group ' + tag;
  sql(`insert into conversations (name, is_group, is_public, created_by, description)
       values ('${group}', true, true, '${author.id}', 'A public group for the approval test.')`);
  return { author, title, postId, group };
}

test('sign-up page says new accounts are checked before they can post', async ({ page }) => {
  await page.goto('/signup');
  await expect(page.locator('#approval-note')).toContainText('checks every new account before it can post');
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveAttribute('aria-describedby', 'approval-note');
});

test('a waiting account can read, save and edit its profile, but every write is refused until approval', async ({ page }) => {
  const tag = uid();
  const s = await seed(tag);
  const waiting = await createUser({ username: 'apv_wait_' + tag, name: 'Waiting Person ' + tag, approved: false });
  expect(sql(`select status from profiles where id='${waiting.id}'`)).toBe('pending');
  await login(page, waiting);
  await expect(page.getByTestId('approval-banner')).toContainText('Your account is waiting for approval');

  // Reading works; the composer explains the wait instead of failing.
  await page.goto('/feed/learn');
  const card = page.locator('article.card', { hasText: s.title });
  await expect(card).toBeVisible();
  await expect(page.getByTestId('status-card')).toContainText('Waiting for approval');
  await expect(page.getByTestId('status-card')).toContainText('You can post once yours is approved');

  // Liking says why it can't happen yet, and nothing is written.
  await card.getByRole('button', { name: '♡ 0' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your account is waiting for approval' });
  await expect(dialog).toContainText('before it can like posts');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(sql(`select count(*) from likes where post_id='${s.postId}'`)).toBe('0');

  // Replies are readable; the reply box is replaced by a note.
  await card.getByRole('button', { name: /💬/ }).click();
  await expect(card.getByText('You can reply once your account is approved.')).toBeVisible();
  await expect(card.getByRole('textbox', { name: 'Write a reply' })).toHaveCount(0);

  // Saving is private and allowed.
  await card.getByRole('button', { name: '☆ Save' }).click();
  await expect(card.getByRole('button', { name: '★ Saved' })).toBeVisible();
  expect(sql(`select count(*) from bookmarks where user_id='${waiting.id}'`)).toBe('1');

  // Follow and message explain the wait.
  await page.goto('/u/' + s.author.username);
  await page.getByRole('button', { name: 'Follow' }).click();
  await expect(page.getByRole('dialog', { name: 'Your account is waiting for approval' })).toContainText('follow people');
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'Message' }).click();
  await expect(page.getByRole('dialog', { name: 'Your account is waiting for approval' })).toContainText('send messages');
  await page.getByRole('button', { name: 'OK' }).click();
  expect(sql(`select count(*) from follows where follower_id='${waiting.id}'`)).toBe('0');

  // Groups: joining explains the wait.
  await page.goto('/groups');
  await page.locator('.card', { hasText: s.group }).getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('dialog', { name: 'Your account is waiting for approval' })).toContainText('join study groups');
  await page.getByRole('button', { name: 'OK' }).click();

  // Writing stories and messages: the page says why instead of showing an empty tool.
  await page.goto('/write');
  await expect(page.getByTestId('status-card')).toContainText('You can write stories once yours is approved');
  await page.goto('/chat');
  await expect(page.getByTestId('status-card')).toContainText('You can send messages once yours is approved');

  // The profile can be filled in (it helps staff decide); a photo waits for approval.
  await page.goto('/settings');
  await expect(page.locator('#avatar')).toBeDisabled();
  await expect(page.getByText('You can add a photo once your account is approved.')).toBeVisible();
  await page.getByLabel('Bio').fill('Class 12 student, physics and chemistry.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(sql(`select bio from profiles where id='${waiting.id}'`)).toBe('Class 12 student, physics and chemistry.');

  // The database refuses writes made directly with the account's own token, not just the buttons.
  const token = await userToken(waiting);
  const r = await fetch(`${API}/rest/v1/posts`, {
    method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: waiting.id, kind: 'learn', category: 'Question', title: 'Sneaky post', body: 'Posted around the buttons' }),
  });
  expect([401, 403]).toContain(r.status);
  const up = await storagePut(token, `${waiting.id}/sneaky.png`, 'image/png', PNG);
  expect(up.status).toBeGreaterThanOrEqual(400);
  expect(sql(`select count(*) from posts where user_id='${waiting.id}'`)).toBe('0');
  expect(sql(`select count(*) from storage.objects where name like '${waiting.id}/%'`)).toBe('0');

  // Nobody else can see a waiting account.
  const res = await fetch(`${API}/rest/v1/profiles?select=id&username=eq.${waiting.username}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
  expect(await res.json()).toEqual([]);
});

test('staff approve or reject from Join requests; people are told, decisions are audited', async ({ browser }) => {
  const tag = uid();
  const s = await seed(tag);
  const owner = await createUser({ username: 'apv_owner_' + tag, name: 'Owner ' + tag });
  sql(`update profiles set role='super_admin' where id='${owner.id}'`);
  const waiting = await createUser({ username: 'apv_yes_' + tag, name: 'To Approve ' + tag, approved: false });
  const turned = await createUser({ username: 'apv_no_' + tag, name: 'To Reject ' + tag, approved: false });
  const unverified = await createUser({ username: 'apv_unv_' + tag, approved: false, confirmed: false });

  // The waiting person is signed in on their own device meanwhile.
  const w = await (await browser.newContext()).newPage();
  await login(w, waiting);
  await expect(w.getByTestId('approval-banner')).toBeVisible();

  // The owner opens Join requests (staff tools need a 2FA session).
  const a = await (await browser.newContext()).newPage();
  await login(a, owner);
  await enableTotp(a);
  await a.goto('/admin?tab=approvals');
  await expect(a.getByRole('tab', { name: /Join requests/ })).toHaveAttribute('aria-selected', 'true');
  const row = a.locator('tr', { hasText: '@' + waiting.username });
  await expect(row).toContainText(waiting.email);
  await expect(a.locator('tr', { hasText: '@' + turned.username })).toBeVisible();
  await expect(a.locator('tr', { hasText: '@' + unverified.username })).toHaveCount(0);   // cannot sign in yet

  // Approve.
  await row.getByRole('button', { name: `Approve @${waiting.username}` }).click();
  await expect(a.getByText(`Approved @${waiting.username}.`)).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(sql(`select status from profiles where id='${waiting.id}'`)).toBe('active');
  expect(sql(`select count(*) from audit_log where action='user.approved' and target_user_id='${waiting.id}' and actor_id='${owner.id}'`)).toBe('1');
  expect(sql(`select count(*) = (select count(*) from conversations where is_group and auto_join) from members m
              join conversations c on c.id = m.conversation_id where m.user_id='${waiting.id}' and c.auto_join`)).toBe('t');

  // The person's open page unlocks when the notice arrives (no reload), and the notice says why.
  await expect(w.getByTestId('approval-banner')).toHaveCount(0, { timeout: 15000 });
  await w.goto('/notifications');
  await expect(w.getByText('Account update')).toBeVisible();
  await expect(w.getByText(/Your account is approved/)).toBeVisible();
  await w.goto('/feed/learn');
  const card = w.locator('article.card', { hasText: s.title });
  await card.getByRole('button', { name: '♡ 0' }).click();
  await expect(card.getByRole('button', { name: '♥ 1' })).toBeVisible();
  await expect(w.getByText('＋ New post')).toBeVisible();

  // Reject: the reason stays in the audit log; the person gets a neutral notice.
  const reason = 'Fake details in the profile ' + tag;
  a.once('dialog', (d) => d.accept(reason));
  await a.locator('tr', { hasText: '@' + turned.username }).getByRole('button', { name: `Reject @${turned.username}` }).click();
  await expect(a.getByText(`@${turned.username} was not approved.`)).toBeVisible();
  expect(sql(`select status from profiles where id='${turned.id}'`)).toBe('rejected');
  expect(sql(`select reason from audit_log where action='user.rejected' and target_user_id='${turned.id}'`)).toBe(reason);
  await a.getByRole('button', { name: 'Not approved' }).click();
  const back = a.locator('tr', { hasText: '@' + turned.username });
  await expect(back.getByRole('button', { name: `Approve @${turned.username}` })).toBeVisible();
  await expect(back.getByRole('button', { name: /Reject/ })).toHaveCount(0);

  const t = await (await browser.newContext()).newPage();
  await login(t, turned);
  await expect(t.getByTestId('approval-banner')).toContainText('Your request to join wasn’t approved');
  await t.goto('/notifications');
  await expect(t.getByText(/was not approved/)).toBeVisible();
  await expect(t.getByText(reason)).toHaveCount(0);
  await t.goto('/feed/learn');
  await expect(t.getByTestId('status-card')).toContainText('Your account wasn’t approved');
});
