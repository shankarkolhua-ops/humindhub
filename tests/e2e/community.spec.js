const { test, expect } = require('./fixtures');
const { alertBox, uid, createUser, login, sql } = require('./helpers');

// Smallest valid-looking PDF header is enough: storage checks the declared type, the app shows a link.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

test('notes, learning posts, environment reports and discussions: post, attach, like, save, reply, resolve', async ({ browser }) => {
  test.setTimeout(120_000);
  const tag = uid();
  const ana = await createUser({ username: 'ana_' + tag, name: 'Ana Notes' });
  const ben = await createUser({ username: 'ben_' + tag, name: 'Ben Reader' });
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await login(a, ana); await login(b, ben);

  // Notes require a file; the file is uploaded to the author's folder and linked from the post.
  await a.goto('/notes');
  await a.getByText('＋ Share notes').click();
  await a.getByLabel('Title').fill('Organic chemistry mechanisms ' + tag);
  await a.getByLabel('What do these notes cover?').fill('SN1, SN2, E1 and E2 with worked examples.');
  await a.getByRole('button', { name: 'Publish' }).click();
  await expect(alertBox(a)).toHaveText('Attach the notes file (PDF, document, slides or image).');
  await a.getByLabel('Notes file').setInputFiles({ name: 'mechanisms.pdf', mimeType: 'application/pdf', buffer: PDF });
  await a.getByRole('button', { name: 'Publish' }).click();
  const note = a.locator('article', { hasText: 'Organic chemistry mechanisms ' + tag });
  await expect(note.getByRole('link', { name: '📎 mechanisms.pdf' })).toHaveAttribute('href', new RegExp(`/media/${ana.id}/files/`));
  expect(sql(`select kind || ' ' || category || ' ' || media_type from posts where title='Organic chemistry mechanisms ${tag}'`)).toBe('learn Notes application/pdf');

  // Another member finds it in Learn, likes, saves and replies; the author is notified.
  await b.goto('/feed/learn');
  await b.getByLabel('Filter posts').fill(tag);
  const card = b.locator('article', { hasText: 'Organic chemistry mechanisms ' + tag });
  await card.getByRole('button', { name: '♡ 0' }).click();
  await expect(card.getByRole('button', { name: '♥ 1' })).toBeVisible();
  await card.getByRole('button', { name: '☆ Save' }).click();
  await expect(card.getByRole('button', { name: '★ Saved' })).toBeVisible();
  await card.getByRole('button', { name: /💬/ }).click();
  await card.getByLabel('Write a reply').fill('These are brilliant, thank you!');
  await card.getByRole('button', { name: 'Reply' }).click();
  await expect(card.getByText('These are brilliant, thank you!')).toBeVisible();
  expect(Number(sql(`select count(*) from notifications where user_id='${ana.id}' and type='comment'`))).toBe(1);
  // Saved posts appear on the member's own profile.
  await b.goto('/u/' + ben.username);
  await b.getByRole('button', { name: 'Saved posts' }).click();
  await expect(b.getByText('Organic chemistry mechanisms ' + tag)).toBeVisible();

  // Environment report: area is optional and coarse; only the author can change its status.
  await a.goto('/feed/env');
  await a.getByText('＋ New report').click();
  await a.getByLabel('Title').fill('Blocked drain on Station Road ' + tag);
  await a.locator('#fc').selectOption('Drainage');
  await a.getByLabel('Area (optional)').fill('Station Road, Ward 4');
  await a.getByLabel('Details').fill('Water collects after every rain. Needs desilting.');
  await a.getByRole('button', { name: 'Publish' }).click();
  const env = a.locator('article', { hasText: 'Blocked drain on Station Road ' + tag });
  await expect(env).toContainText('📍 Station Road, Ward 4');
  await env.getByLabel('Report status').selectOption('solved');
  await expect.poll(() => sql(`select status from posts where title='Blocked drain on Station Road ${tag}'`)).toBe('solved');
  await b.goto('/feed/env');
  const envB = b.locator('article', { hasText: 'Blocked drain on Station Road ' + tag });
  await expect(envB.locator('.tag', { hasText: 'Solved' })).toBeVisible();
  await expect(envB.getByLabel('Report status')).toHaveCount(0);

  // Discussions share the same feed; categories filter.
  await b.goto('/feed/talk');
  await b.getByText('＋ New post').click();
  await b.getByLabel('Title').fill('Should exams allow calculators? ' + tag);
  await b.locator('#fc').selectOption('Education');
  await b.getByLabel('Details').fill('Curious what teachers here think about this.');
  await b.getByRole('button', { name: 'Publish' }).click();
  await b.getByLabel('Filter by category').selectOption('Career');
  await expect(b.getByText('Should exams allow calculators? ' + tag)).toHaveCount(0);
  await b.getByLabel('Filter by category').selectOption('Education');
  await expect(b.getByText('Should exams allow calculators? ' + tag)).toBeVisible();
});

test('profile visibility: public profiles are open to visitors; members-only profiles are not', async ({ browser }) => {
  const tag = uid();
  const owner = await createUser({ username: 'vis_' + tag, name: 'Vera Visible' });
  const viewer = await createUser({ username: 'view_' + tag, name: 'Vic Viewer' });
  const o = await (await browser.newContext()).newPage();
  await login(o, owner);

  const anon = await browser.newPage();
  await anon.goto('/u/' + owner.username);
  await expect(anon.getByRole('heading', { name: /Vera Visible/ })).toBeVisible();
  await anon.getByRole('button', { name: 'Follow' }).click();
  const join = anon.getByRole('dialog', { name: 'Join HumindHub to follow people' });
  await expect(join).toBeVisible();
  await expect(join.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent('/u/' + owner.username));
  await anon.keyboard.press('Escape');
  await expect(join).toHaveCount(0);
  await expect(anon.getByRole('button', { name: 'Follow' })).toBeFocused();     // focus returns to the button
  expect(sql(`select count(*) from follows where following_id='${owner.id}'`)).toBe('0');

  await o.goto('/settings?tab=profile');
  await o.getByLabel('Who can see my profile').selectOption('members');
  await o.getByRole('button', { name: 'Save changes' }).click();
  await expect(o.getByRole('status')).toBeVisible();
  expect(sql(`select visibility from profiles where id='${owner.id}'`)).toBe('members');

  await anon.goto('/u/' + owner.username);
  await expect(anon.getByText(/isn’t available to visitors/)).toBeVisible();
  await expect(anon.getByText('Vera Visible')).toHaveCount(0);
  const v = await (await browser.newContext()).newPage();
  await login(v, viewer);
  await v.goto('/u/' + owner.username);
  await expect(v.getByRole('heading', { name: /Vera Visible/ })).toBeVisible();

  // Deactivated profiles disappear for everyone but their owner.
  sql(`update profiles set status='deactivated' where id='${owner.id}'`);
  await v.reload();
  await expect(v.getByText(/doesn’t exist or isn’t available/)).toBeVisible();
});
