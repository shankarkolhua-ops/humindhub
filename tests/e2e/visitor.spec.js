// Open reading: people who are not signed in can read every section, actions ask them to join (never a
// forced trip to the login page), and private data stays private both in the app and at the API.
const { test, expect } = require('./fixtures');
const { uid, createUser, login, sql } = require('./helpers');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
// Well-known anon key of the *local* Supabase CLI stack (public by design, like any anon key).
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
// The API exactly as a visitor's browser can call it: anon key, no session.
const anon = (path, method = 'GET', body) => fetch(`${API}/rest/v1/${path}`, {
  method, headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
});
const one = (q) => sql(q).split('\n')[0];
const doc = (text) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// One member's public content across every section, plus things visitors must never see.
async function seed(tag, opts = {}) {
  const author = await createUser({ username: (opts.prefix || 'asha_') + tag, name: (opts.name || 'Asha Author') + ' ' + tag });
  if (opts.membersOnly) sql(`update profiles set visibility='members' where id='${author.id}'`);
  const post = (kind, cat, title, body, hidden = false) => one(`insert into posts (user_id, kind, category, title, body, hidden)
    values ('${author.id}', '${kind}', '${cat}', '${title}', '${body}', ${hidden}) returning id`);
  const d = { author, tag, name: (opts.name || 'Asha Author') + ' ' + tag };
  d.learnTitle = 'Open question ' + tag; d.learnId = post('learn', 'Question', d.learnTitle, 'How does photosynthesis store energy?');
  d.noteTitle = 'Open notes ' + tag; post('learn', 'Notes', d.noteTitle, 'Summary of chapter 3, organic chemistry.');
  d.envTitle = 'Open report ' + tag; post('env', 'Garbage', d.envTitle, 'Overflowing bins near the park entrance.');
  d.talkTitle = 'Open discussion ' + tag; post('talk', 'Education', d.talkTitle, 'Should exams allow open books?');
  d.hiddenTitle = 'Removed post ' + tag; d.hiddenId = post('learn', 'Question', d.hiddenTitle, 'Removed by moderators in this test.', true);
  d.commentBody = 'Open reply ' + tag;
  sql(`insert into comments (post_id, user_id, body) values ('${d.learnId}', '${author.id}', '${d.commentBody}')`);
  d.storyTitle = 'Open story ' + tag; d.slug = 'open-story-' + tag;
  d.storyId = one(`insert into stories (user_id, title, content, category, original_confirmed, status, slug, published_at)
    values ('${author.id}', '${d.storyTitle}', '${doc('A story anyone can read without an account. '.repeat(5).trim())}'::jsonb, 'science', true, 'published', '${d.slug}', now()) returning id`);
  d.draftTitle = 'Private draft ' + tag;
  d.draftId = one(`insert into stories (user_id, title) values ('${author.id}', '${d.draftTitle}') returning id`);
  d.publicGroup = 'Open group ' + tag; d.privateGroup = 'Closed group ' + tag; d.secret = 'Secret message ' + tag;
  d.publicGroupId = one(`insert into conversations (name, is_group, is_public, created_by, description)
    values ('${d.publicGroup}', true, true, '${author.id}', 'Anyone can find and join this group.') returning id`);
  d.privateGroupId = one(`insert into conversations (name, is_group, is_public, created_by) values ('${d.privateGroup}', true, false, '${author.id}') returning id`);
  sql(`insert into members (conversation_id, user_id) values ('${d.publicGroupId}', '${author.id}'), ('${d.privateGroupId}', '${author.id}')`);
  sql(`insert into messages (conversation_id, user_id, body) values ('${d.privateGroupId}', '${author.id}', '${d.secret}')`);
  return d;
}

// Fails the test if the page ever lands on the login page or asks the API for private tables.
function watch(page) {
  const seen = { login: [], privateApi: [] };
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && new URL(f.url()).pathname === '/login') seen.login.push(f.url()); });
  page.on('request', (r) => {
    if (/\/rest\/v1\/(messages|members|conversations|notifications|bookmarks|story_bookmarks|reading_history|reports|audit_log)\b/.test(r.url())) seen.privateApi.push(r.url());
  });
  return seen;
}

test('visitors read every section without logging in, and never see private or removed content', async ({ page }) => {
  test.setTimeout(120_000);
  const d = await seed(uid());
  const seen = watch(page);
  for (const [path, text] of [
    ['/', d.storyTitle], ['/feed/learn', d.learnTitle], ['/notes', d.noteTitle], ['/feed/env', d.envTitle], ['/feed/talk', d.talkTitle],
    ['/stories', d.storyTitle], ['/stories/' + d.slug, d.storyTitle], ['/groups', d.publicGroup], ['/u/' + d.author.username, d.storyTitle],
  ]) {
    await page.goto(path);
    await expect(page.getByText(text).first(), `${path} shows "${text}"`).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(path);
  }
  // Profile: posts are readable too, with the real count.
  await page.getByRole('button', { name: 'Posts' }).click();
  await expect(page.getByText(d.learnTitle)).toBeVisible();
  await expect(page.locator('.stats')).toContainText('4posts');

  // Feeds show author names of public profiles, and replies on demand.
  await page.goto('/feed/learn');
  const card = page.locator('article', { hasText: d.learnTitle });
  await expect(card.getByRole('link', { name: d.name })).toHaveAttribute('href', '/u/' + d.author.username);
  await card.getByRole('button', { name: /💬/ }).click();
  await expect(card.getByText(d.commentBody)).toBeVisible();
  await expect(card.getByText('Log in or join free to reply.')).toBeVisible();
  await expect(card.getByRole('textbox', { name: 'Write a reply' })).toHaveCount(0);
  await expect(page.getByText(d.hiddenTitle)).toHaveCount(0);

  // Search works for visitors.
  await page.goto('/explore');
  await page.getByRole('searchbox', { name: 'Search HumindHub' }).fill('Open question ' + d.tag);
  await expect(page.getByRole('link', { name: new RegExp(d.learnTitle) })).toBeVisible();

  // Groups: public ones only; the private group and its messages never reach the page.
  await page.goto('/groups');
  await expect(page.getByText(d.publicGroup)).toBeVisible();
  await expect(page.getByText(d.privateGroup)).toHaveCount(0);
  await expect(page.getByText(d.secret)).toHaveCount(0);

  // The menu offers reading sections only.
  const side = page.locator('aside.side');
  for (const l of ['Learn', 'Notes', 'Stories', 'Study Groups', 'Explore']) await expect(side.getByRole('link', { name: l, exact: true })).toBeVisible();
  for (const l of ['Write', 'Messages', 'Notifications', 'Profile']) await expect(side.getByRole('link', { name: l, exact: true })).toHaveCount(0);

  expect(seen.login, 'visitor was sent to the login page').toEqual([]);
  expect(seen.privateApi, 'visitor pages asked for private tables').toEqual([]);
});

test('actions ask visitors to join, write nothing, and come back to the page after logging in', async ({ page }) => {
  test.setTimeout(120_000);
  const d = await seed(uid());
  const seen = watch(page);
  await page.goto('/feed/learn');
  await expect(page.getByRole('heading', { name: 'Post a question or resource' })).toBeVisible();   // in place of the composer
  await expect(page.getByText('＋ New post')).toHaveCount(0);
  const card = page.locator('article', { hasText: d.learnTitle });

  await card.getByRole('button', { name: '♡ 0' }).click();
  const join = page.getByRole('dialog', { name: 'Join HumindHub to like posts' });
  await expect(join).toBeVisible();
  await expect(join.getByRole('link', { name: 'Join — free' })).toHaveAttribute('href', '/signup?next=%2Ffeed%2Flearn');
  await expect(join.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login?next=%2Ffeed%2Flearn');
  await expect(join.getByRole('link', { name: 'Join — free' })).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await expect(join.getByRole('link', { name: 'Join — free' })).toBeFocused();                    // focus stays in the dialog
  await page.keyboard.press('Escape');
  await expect(join).toHaveCount(0);
  await expect(card.getByRole('button', { name: '♡ 0' })).toBeFocused();

  await card.getByRole('button', { name: '☆ Save' }).click();
  await page.getByRole('dialog', { name: 'Join HumindHub to save posts' }).getByRole('button', { name: 'Not now' }).click();
  await card.getByRole('button', { name: '⚑ Report' }).click();
  const rep = page.getByRole('dialog', { name: 'Join HumindHub to report this post' });
  await expect(rep.getByRole('link', { name: 'Help page contact form' })).toHaveAttribute('href', '/help#contact');
  await rep.getByRole('button', { name: 'Not now' }).click();
  expect(sql(`select (select count(*) from likes where post_id='${d.learnId}') + (select count(*) from bookmarks where post_id='${d.learnId}')`)).toBe('0');

  await page.goto('/groups');
  await page.locator('.card', { hasText: d.publicGroup }).getByRole('button', { name: 'Join' }).click();
  await page.getByRole('dialog', { name: 'Join HumindHub to join study groups' }).getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('button', { name: 'Create a group' }).click();
  await expect(page.getByRole('dialog', { name: 'Join HumindHub to create a study group' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(sql(`select count(*) from members where conversation_id='${d.publicGroupId}'`)).toBe('1');

  await page.goto('/stories/' + d.slug);
  await page.getByRole('button', { name: /Recommend/ }).first().click();
  await page.getByRole('dialog', { name: 'Join HumindHub to recommend stories' }).getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('button', { name: 'Follow author' }).first().click();
  await page.getByRole('dialog', { name: 'Join HumindHub to follow writers' }).getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Log in or join free to respond.')).toBeVisible();
  expect(seen.login).toEqual([]);

  // Logging in from the dialog returns to the same page, where the action now works.
  const member = await createUser({ username: 'back_' + d.tag, name: 'Bea Back' });
  await page.goto('/feed/learn');
  await page.locator('article', { hasText: d.learnTitle }).getByRole('button', { name: '♡ 0' }).click();
  await page.getByRole('dialog', { name: 'Join HumindHub to like posts' }).getByRole('link', { name: 'Log in' }).click();
  await page.waitForURL(/\/login\?next=%2Ffeed%2Flearn$/);
  await page.getByLabel('Email').fill(member.email);
  await page.getByLabel('Password').fill(member.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/feed\/learn$/);
  const mine = page.locator('article', { hasText: d.learnTitle });
  await mine.getByRole('button', { name: '♡ 0' }).click();
  await expect(mine.getByRole('button', { name: '♥ 1' })).toBeVisible();
  expect(sql(`select count(*) from likes where post_id='${d.learnId}' and user_id='${member.id}'`)).toBe('1');
});

test('account pages show a join card in place: no redirect, no private requests', async ({ page }) => {
  const seen = watch(page);
  const pages = [['/write', 'Write a story'], ['/write/00000000-0000-0000-0000-000000000000', 'Write a story'], ['/chat', 'Messages'],
    ['/notifications', 'Notifications'], ['/settings', 'Settings'], ['/profile', 'Your profile'], ['/stories/library', 'Your library'], ['/admin', 'Control Centre']];
  for (const [path, heading] of pages) {
    await page.goto(path);
    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: heading }), path).toBeVisible();
    await expect(main.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent(path));
    await expect(main.getByRole('link', { name: 'Join — free' })).toHaveAttribute('href', '/signup?next=' + encodeURIComponent(path));
    expect(new URL(page.url()).pathname).toBe(path);
  }
  expect(seen.login).toEqual([]);
  expect(seen.privateApi).toEqual([]);
});

test('members-only authors stay unnamed to visitors; signed-in members still see them', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const d = await seed(uid(), { membersOnly: true, prefix: 'mo_', name: 'Mona Members' });
  const name = d.name;
  await page.goto('/feed/learn');
  const card = page.locator('article', { hasText: d.learnTitle });
  await expect(card.getByText('A member')).toBeVisible();
  await expect(card.locator(`a[href="/u/${d.author.username}"]`)).toHaveCount(0);
  await card.getByRole('button', { name: /💬/ }).click();
  await expect(card.getByText(d.commentBody)).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goto('/stories/' + d.slug);
  await expect(page.getByText(d.storyTitle).first()).toBeVisible();
  await expect(page.getByText('HumindHub member').first()).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goto('/u/' + d.author.username);
  await expect(page.getByText(/isn’t available to visitors/)).toBeVisible();

  const viewer = await createUser({ username: 'seer_' + d.tag, name: 'Sam Seer' });
  const v = await (await browser.newContext()).newPage();
  await login(v, viewer);
  await v.goto('/feed/learn');
  await expect(v.locator('article', { hasText: d.learnTitle }).getByRole('link', { name })).toBeVisible();
});

test('the API gives visitors public content only', async ({ request }) => {
  const d = await seed(uid());
  const mo = await seed(uid(), { membersOnly: true, prefix: 'hid_', name: 'Hidden Person' });
  // Private tables refuse visitors outright.
  for (const t of ['messages', 'members', 'conversations', 'notifications', 'bookmarks', 'story_bookmarks', 'reading_history', 'reports',
    'audit_log', 'support_tickets', 'privacy_requests', 'app_events']) {
    const r = await anon(`${t}?select=*&limit=1`);
    expect([401, 403], `visitors can read ${t}`).toContain(r.status);
  }
  // Public tables return only what is public.
  expect(await (await anon(`posts?select=id&id=eq.${d.learnId}`)).json()).toHaveLength(1);
  expect(await (await anon(`posts?select=id&id=eq.${d.hiddenId}`)).json()).toEqual([]);                // removed by moderators
  expect(await (await anon(`stories?select=id&id=eq.${d.storyId}`)).json()).toHaveLength(1);
  expect(await (await anon(`stories?select=id&id=eq.${d.draftId}`)).json()).toEqual([]);                // drafts
  expect(await (await anon(`profiles?select=id&username=eq.${d.author.username}`)).json()).toHaveLength(1);
  expect(await (await anon(`profiles?select=id&username=eq.${mo.author.username}`)).json()).toEqual([]); // members-only
  expect((await anon(`profiles?select=last_seen_at&limit=1`)).status).toBe(401);                         // never-public columns
  // The group directory lists public groups only, with no membership details.
  const groups = await (await anon('rpc/group_directory', 'POST', {})).json();
  expect(groups.some((g) => g.name === d.publicGroup)).toBe(true);
  expect(groups.some((g) => g.name === d.privateGroup || g.is_member)).toBe(false);
  expect(JSON.stringify(groups)).not.toContain(d.secret);
  // Writes refuse visitors.
  expect([401, 403]).toContain((await anon('rpc/join_group', 'POST', { p_group: d.publicGroupId })).status);
  expect([401, 403]).toContain((await anon('posts', 'POST', { user_id: d.author.id, kind: 'learn', category: 'Question', title: 'Visitor post', body: 'Visitors cannot post this.' })).status);
  expect([401, 403]).toContain((await anon('likes', 'POST', { post_id: d.learnId, user_id: d.author.id })).status);
  expect(sql(`select count(*) from members where conversation_id='${d.publicGroupId}'`)).toBe('1');

  // Profile pages are readable but ask search engines not to list them; stories may be listed.
  const prof = await (await request.get('/u/' + d.author.username)).text();
  expect(prof).toMatch(/<meta name="robots" content="noindex, follow"/);
  const story = await (await request.get('/stories/' + d.slug)).text();
  expect(story).not.toMatch(/<meta name="robots" content="noindex/);
});
