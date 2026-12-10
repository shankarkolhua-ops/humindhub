const { test, expect } = require('@playwright/test');
const { uid, createUser, login, enableTotp, sql, alertBox } = require('./helpers');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kpi = (page, label) => page.locator('.kpi', { has: page.locator('.l', { hasText: new RegExp(`^${esc(label)}$`) }) }).locator('.v');
const n = (s) => Number(String(s).replace(/[^\d]/g, ''));

function publishedStory(userId, title) {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + uid().slice(0, 6);
  const content = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'This claim is repeated here for testing. '.repeat(6).trim() }] }] });
  const id = sql(`insert into stories (user_id, title, content, category, original_confirmed, status, slug, published_at)
    values ('${userId}', '${title}', '${content}'::jsonb, 'science', true, 'published', '${slug}', now()) returning id`).split('\n')[0];
  return { id, slug };
}
// The signed-in page's own access token (to call the API exactly as that staff session would).
const pageToken = (page) => page.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('-auth-token'));
  return JSON.parse(localStorage.getItem(k)).access_token;
});
const rest = async (token, path, init = {}) => {
  const r = await fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test('members and staff without 2FA are kept out of the Control Centre', async ({ page }) => {
  const member = await createUser({ username: 'member_' + uid() });
  await login(page, member);
  await expect(page.getByRole('link', { name: 'Control Centre' })).toHaveCount(0);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Not available' })).toBeVisible();
  const t1 = await pageToken(page);
  expect((await rest(t1, 'rpc/admin_overview', { method: 'POST', body: '{}' })).body.message).toMatch(/^Not authorised/);

  // A moderator without 2FA: sees the link and a prompt, but no data — the database refuses aal1 sessions.
  const mod = await createUser({ username: 'mod_' + uid() });
  sql(`update profiles set role='moderator' where id='${mod.id}'`);
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await login(page, mod);
  await expect(page.getByText('Staff tools require two-factor authentication.')).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Two-factor verification required' })).toBeVisible();
  const t2 = await pageToken(page);
  expect((await rest(t2, 'rpc/mod_report_queue', { method: 'POST', body: JSON.stringify({ p_status: 'open', p_limit: 5 }) })).body.message).toMatch(/^Not authorised/);
  expect((await rest(t2, 'audit_log?select=id&limit=1')).body).toEqual([]);
});

test('super admin with 2FA: real numbers, report → removal, account actions, audit trail, no message content', async ({ browser }) => {
  test.setTimeout(150_000);
  const admin = await createUser({ username: 'boss_' + uid(), name: 'Sam Super' });
  const author = await createUser({ username: 'writer_' + uid(), name: 'Wren Writer' });
  const reporter = await createUser({ username: 'flagger_' + uid(), name: 'Flo Flagger' });
  sql(`update profiles set role='super_admin' where id='${admin.id}'`);
  const tag = uid();
  const title = 'Miracle cure found in tap water ' + tag;
  const why = 'False medical claim, guideline 3.2 ' + tag;
  const story = publishedStory(author.id, title);

  // A private conversation between two members. Staff must never be able to read it.
  const secret = 'SECRET-DM-' + uid();
  const conv = sql(`insert into conversations (is_group) values (false) returning id`).split('\n')[0];
  sql(`insert into members values ('${conv}', '${author.id}'), ('${conv}', '${reporter.id}')`);
  sql(`insert into messages (conversation_id, user_id, body) values ('${conv}', '${author.id}', '${secret}')`);

  // The reporter flags the story through the real UI.
  const r = await (await browser.newContext()).newPage();
  await login(r, reporter);
  await r.goto('/stories/' + story.slug);
  await r.getByRole('button', { name: 'Report' }).first().click();
  await r.getByLabel('What’s wrong?').selectOption('misinformation');
  await r.getByLabel('Details').fill('Dangerous false health claim');
  await r.getByRole('button', { name: 'Submit report' }).click();
  await expect(r.getByText('Thank you. Moderators will review this report.')).toBeVisible();

  // Super admin: 2FA, then the Control Centre.
  const a = await (await browser.newContext()).newPage();
  await login(a, admin);
  await enableTotp(a);
  await a.goto('/admin');
  await expect(a.getByText('Super Admin · 2FA verified')).toBeVisible();
  await expect(a.getByText('registered members')).toBeVisible();

  // Every figure on the overview is the database's own count.
  const db = (q) => Number(sql(q));
  const hero = a.locator('.cc-hero').getByText('registered members').locator('xpath=preceding-sibling::div[1]');
  expect(n(await hero.textContent())).toBe(db('select count(*) from profiles'));
  await expect(kpi(a, 'Stories published')).toHaveText(db(`select count(*) from stories where status='published'`).toLocaleString('en'));
  await expect(kpi(a, '2FA enabled')).toHaveText(db(`select count(distinct user_id) from auth.mfa_factors where status='verified'`).toLocaleString('en'));
  await expect(kpi(a, 'Staff')).toHaveText(db(`select count(*) from profiles where role in ('moderator','admin','super_admin')`).toLocaleString('en'));
  await expect(kpi(a, 'Reported accounts (30d)')).toHaveText(db(`select count(distinct target_user_id) from reports where created_at > now() - interval '30 days'`).toLocaleString('en'));
  await expect(a.getByRole('heading', { name: 'Growth' })).toBeVisible();
  await expect(a.locator('.health')).toHaveText('All services operational');

  // Reports: remove the story with a reason linked to the report.
  await a.getByRole('tab', { name: /Reports/ }).click();
  const card = a.locator('.card', { hasText: title });
  await expect(card).toContainText('Dangerous false health claim');
  a.once('dialog', (d) => d.accept(why));
  await card.getByRole('button', { name: 'Remove content' }).click();
  await expect(card).toHaveCount(0);
  expect(sql(`select status from stories where id='${story.id}'`)).toBe('removed');
  expect(sql(`select status from reports where target_id='${story.id}'`)).toBe('actioned');

  // Gone for the public; the author is told why.
  const anon = await browser.newPage();
  expect((await anon.goto('/stories/' + story.slug)).status()).toBe(404);
  expect(Number(sql(`select count(*) from notifications where user_id='${author.id}' and type='moderation'`))).toBeGreaterThan(0);

  // Users: open the author's record (logged), change role, suspend and restore.
  await a.getByRole('tab', { name: /Users/ }).click();
  await a.getByLabel('Search users').fill(author.username);
  const row = a.locator('tr', { hasText: '@' + author.username });
  await expect(row).toContainText(author.email);                // super admins hold users.view_email
  await row.click();
  const rec = a.getByRole('dialog', { name: 'Account record' });
  await expect(rec.getByRole('heading', { name: `Wren Writer (@${author.username})` })).toBeVisible();
  await expect(rec.getByText('Message content is end-user private and not accessible here.')).toBeVisible();
  expect(Number(sql(`select count(*) from audit_log where action='user.record_viewed' and target_id='${author.id}' and actor_id='${admin.id}'`))).toBe(1);

  a.once('dialog', (d) => d.accept('Consistently high-quality science writing'));
  await rec.getByLabel('Change role').selectOption('contributor');
  await expect(rec.getByRole('status')).toHaveText('Role updated.');
  expect(sql(`select role from profiles where id='${author.id}'`)).toBe('contributor');

  a.once('dialog', (d) => d.accept('Repeated health misinformation'));
  await rec.getByRole('button', { name: 'Suspend 7d' }).click();
  await expect(rec.getByRole('status')).toHaveText('Suspended for 7 days.');
  expect(sql(`select status || ' ' || (suspended_until > now() + interval '6 days') from profiles where id='${author.id}'`)).toBe('suspended true');
  expect(sql(`select banned_until is null from auth.users where id='${author.id}'`)).toBe('t');   // suspension is read-only, not a ban

  a.once('dialog', (d) => d.accept('Suspension lifted after review'));
  await rec.getByRole('button', { name: 'Restore account' }).click();
  await expect(rec.getByRole('status')).toHaveText('Account restored.');
  expect(sql(`select status from profiles where id='${author.id}'`)).toBe('active');
  await rec.getByRole('button', { name: 'Close' }).click();

  // Audit log: every privileged action above, with actor and reason; it cannot be edited.
  await a.getByRole('tab', { name: /Audit log/ }).click();
  await expect(a.getByText(why)).toBeVisible();
  const actions = sql(`select string_agg(action, ',' order by id) from audit_log where actor_id='${admin.id}'`);
  for (const x of ['user.record_viewed', 'role.changed', 'user.suspended', 'user.restored']) expect(actions).toContain(x);
  expect(actions).toMatch(/story\.(removed|hidden)/);
  expect(() => sql(`delete from audit_log where actor_id='${admin.id}'`)).toThrow(/append-only|not allowed|cannot/i);

  // Not even a super admin's 2FA session can read the private conversation.
  const token = await pageToken(a);
  expect((await rest(token, `messages?select=body&conversation_id=eq.${conv}`)).body).toEqual([]);
  expect((await rest(token, `members?select=user_id&conversation_id=eq.${conv}`)).body).toEqual([]);
  const detail = await rest(token, 'rpc/admin_user_detail', { method: 'POST', body: JSON.stringify({ p_user: author.id }) });
  expect(JSON.stringify(detail.body)).not.toContain(secret);
  for (const t of ['overview', 'users', 'reports', 'audit', 'system']) {
    await a.goto('/admin?tab=' + t);
    await a.waitForLoadState('networkidle');
    expect(await a.content()).not.toContain(secret);
  }
  // Staff cannot see passwords or tokens anywhere either.
  expect(JSON.stringify(detail.body)).not.toMatch(/encrypted_password|refresh_token|access_token/);

  // System tab reports live service checks.
  await a.goto('/admin?tab=system');
  await expect(kpi(a, 'Database API')).toHaveText('Up');
  await expect(kpi(a, 'Auth')).toHaveText('Up');
  await expect(kpi(a, 'Storage')).toHaveText('Up');
  await expect(a.getByText('Backups are run by the database host')).toBeVisible();
  void alertBox;
});
