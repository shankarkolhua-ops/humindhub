const { test, expect } = require('@playwright/test');
const { alertBox, uid, createUser, login, sql, userToken, storagePut } = require('./helpers');

// 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const P1 = 'Tides rise and fall twice a day because the Moon pulls on the oceans. The side of Earth facing the Moon bulges toward it, while the far side bulges away, as Earth itself is pulled toward the Moon.';

const saved = (page) => expect(page.locator('.save-state')).toHaveText(/^Saved/, { timeout: 15000 });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kpi = (page, label) => page.locator('.kpi', { has: page.locator('.l', { hasText: new RegExp(`^${esc(label)}$`) }) }).locator('.v');
const q = (s) => s.replace(/'/g, "''");

async function newStory(page) {
  await page.goto('/write');
  await page.getByRole('button', { name: 'New story' }).click();
  await page.waitForURL(/\/write\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('textbox', { name: 'Story content' })).toBeVisible();
  return page.url().split('/').pop();
}

test('write with every block type, autosave, reload, preview and publish; readers respond; author sees real counts', async ({ browser }) => {
  test.setTimeout(150_000);
  const author = await createUser({ username: 'author_' + uid(), name: 'Ada Author' });
  const reader = await createUser({ username: 'reader_' + uid(), name: 'Rea Reader' });

  const a = await (await browser.newContext()).newPage();
  await login(a, author);
  const id = await newStory(a);
  expect(sql(`select status from stories where id='${id}'`)).toBe('draft');

  await a.getByLabel('Title', { exact: true }).fill('The quiet physics of tides');
  await a.getByLabel('Subtitle').fill('Why the sea breathes twice a day');
  await a.getByRole('textbox', { name: 'Story content' }).click();
  await a.keyboard.type(P1);
  await a.keyboard.press('Enter');
  await a.getByRole('button', { name: 'Heading', exact: true }).click();
  await a.keyboard.type('Spring and neap tides');
  await a.keyboard.press('Enter');
  await a.keyboard.type('When the Sun and Moon line up, their pulls ');
  await a.getByRole('button', { name: 'Bold' }).click();
  await a.keyboard.type('add together');
  await a.getByRole('button', { name: 'Bold' }).click();
  await a.keyboard.type('.');
  await a.keyboard.press('Enter');
  await a.getByRole('button', { name: 'Quote' }).click();
  await a.keyboard.type('Time and tide wait for no one');
  await a.keyboard.press('Enter');
  await a.keyboard.press('Enter');                        // leave the quote
  await a.getByRole('button', { name: 'Code block' }).click();
  await a.keyboard.type('period = 12h 25m');
  for (let i = 0; i < 3; i++) await a.keyboard.press('Enter');   // triple Enter leaves the code block
  await a.getByRole('button', { name: 'Insert table' }).click();
  await a.keyboard.type('Tide');
  await a.keyboard.press('Tab');
  await a.keyboard.type('Range');
  await saved(a);

  // 38 + 4 + 11 + 7 + 4 + 2 words. The database and the editor must agree.
  await expect(a.getByText(/^66 words · 1 min read$/)).toBeVisible();
  expect(sql(`select word_count || ' ' || reading_minutes from stories where id='${id}'`)).toBe('66 1');
  expect(sql(`select title from stories where id='${id}'`)).toBe('The quiet physics of tides');

  // Autosaved content survives a reload.
  await a.reload();
  await expect(a.getByLabel('Title', { exact: true })).toHaveValue('The quiet physics of tides');
  const prose = a.locator('.ProseMirror');
  await expect(prose.locator('h2')).toHaveText('Spring and neap tides');
  await expect(prose.locator('strong')).toHaveText('add together');
  await expect(prose.locator('blockquote')).toContainText('Time and tide');
  await expect(prose.locator('pre')).toHaveText('period = 12h 25m');
  await expect(prose.locator('table th').first()).toHaveText('Tide');

  // Preview renders through the same allow-list renderer readers get.
  await a.getByRole('button', { name: 'Preview' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'The quiet physics of tides' })).toBeVisible();
  await expect(a.locator('.article table')).toBeVisible();
  await a.getByRole('button', { name: 'Edit' }).click();

  // Publishing validates rights confirmation, then category.
  await a.getByRole('button', { name: 'Publish', exact: true }).click();
  const dlg = a.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Publish now' }).click();
  await expect(dlg.getByRole('alert')).toHaveText('Confirm that you own the rights to this work.');
  await dlg.getByRole('checkbox', { name: /I wrote this/ }).check();
  await dlg.getByRole('button', { name: 'Publish now' }).click();
  await expect(dlg.getByRole('alert')).toContainText('category');
  await dlg.getByLabel('Category').selectOption('science');
  await dlg.getByLabel('Tags (up to 5, comma separated)').fill('Tides, ocean physics, ocean physics');
  await dlg.getByLabel('SEO title').click();             // blur commits the tags
  await dlg.getByLabel('No AI used').check();
  await dlg.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG });
  await expect(dlg.locator('img')).toHaveAttribute('src', new RegExp(`/storage/v1/object/public/media/${author.id}/stories/`));
  await dlg.getByRole('button', { name: 'Publish now' }).click();
  await a.waitForURL(/\/stories\/the-quiet-physics-of-tides-[0-9a-f]{6}$/);
  const url = new URL(a.url()).pathname;
  await expect(a.getByRole('heading', { level: 1 })).toHaveText('The quiet physics of tides');
  await expect(a.getByRole('link', { name: 'Science' }).first()).toBeVisible();
  await expect(a.getByRole('link', { name: '#tides' })).toBeVisible();
  await expect(a.getByRole('link', { name: '#ocean-physics' })).toBeVisible();
  expect(sql(`select status || ' ' || array_to_string(tags, ',') || ' ' || (cover_url is not null) from stories where id='${id}'`)).toBe('published tides,ocean-physics true');
  expect(Number(sql(`select views from stories where id='${id}'`))).toBe(0);   // the author's own visit is not counted

  // Anonymous visitor: can read, cannot respond. Opening counts a view; a read only once the end is reached.
  const anon = await browser.newPage();
  await anon.goto(url);
  await expect(anon.getByRole('heading', { level: 1 })).toHaveText('The quiet physics of tides');
  await expect(anon.getByText('to respond.')).toBeVisible();
  await expect.poll(() => sql(`select views || '/' || reads from stories where id='${id}'`)).toBe('1/0');
  await anon.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => sql(`select views || '/' || reads from stories where id='${id}'`)).toBe('1/1');
  await anon.reload();                                    // same browser session: not counted again
  await anon.waitForTimeout(500);
  expect(sql(`select views || '/' || reads from stories where id='${id}'`)).toBe('1/1');

  // Signed-in reader: recommend, save, follow, respond.
  const r = await (await browser.newContext()).newPage();
  await login(r, reader);
  await r.goto(url);
  await expect.poll(() => sql(`select views || '/' || reads from stories where id='${id}'`)).toBe('2/1');
  await r.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => sql(`select views || '/' || reads from stories where id='${id}'`)).toBe('2/2');
  await r.evaluate(() => window.scrollTo(0, 0));
  const rec = r.getByRole('button', { name: /Recommend$/ });
  await rec.click();
  await expect(rec).toHaveAttribute('aria-pressed', 'true');
  await expect(rec).toContainText('1');
  await r.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(r.getByRole('button', { name: 'Saved', exact: true }).first()).toBeVisible();
  await r.getByRole('button', { name: 'Follow author' }).first().click();
  await expect(r.getByRole('button', { name: 'Following author' }).first()).toBeVisible();
  await r.getByLabel('Your response').fill('Clear explanation, thank you.');
  await r.getByRole('button', { name: 'Respond' }).click();
  await expect(r.getByText('Clear explanation, thank you.')).toBeVisible();
  // A second visit the same day by the same reader is not a new view.
  await r.reload();
  await r.waitForTimeout(500);
  expect(sql(`select views from stories where id='${id}'`)).toBe('2');

  // Library: saved story and reading history.
  await r.goto('/stories/library');
  await expect(r.getByRole('link', { name: /The quiet physics of tides/ })).toBeVisible();
  await r.getByRole('button', { name: 'Reading history' }).click();
  await expect(r.getByText(/finished/)).toBeVisible();

  // The author replies; the reply is labelled.
  await a.goto(url);
  await a.getByRole('button', { name: 'Reply' }).click();
  await a.getByLabel('Your response').fill('Glad it helped!');
  await a.getByRole('button', { name: 'Respond' }).click();
  await expect(a.getByText('Glad it helped!')).toBeVisible();
  expect(Number(sql(`select count(*) from notifications where user_id='${reader.id}' and type='reply'`))).toBe(1);
  expect(Number(sql(`select count(*) from notifications where user_id='${author.id}' and type in ('recommend','story_comment','follow')`))).toBe(3);

  // Author dashboard shows exactly what was recorded.
  await a.goto('/write');
  await expect(kpi(a, 'Published')).toHaveText('1');
  await expect(kpi(a, 'Views')).toHaveText('2');
  await expect(kpi(a, 'Reads')).toHaveText('2');
  await expect(kpi(a, 'Completion rate')).toHaveText('100%');
  await expect(kpi(a, 'Recommendations')).toHaveText('1');
  await expect(kpi(a, 'Responses')).toHaveText('2');
  await expect(kpi(a, 'Followers')).toHaveText('1');
  // The per-day series behind the chart holds the same numbers.
  expect(sql(`select views || '/' || reads from story_stats_daily where story_id='${id}' and day=current_date`)).toBe('2/2');
});

test('drafts are private; unpublished stories 404; one tab cannot silently overwrite another', async ({ browser }) => {
  const owner = await createUser({ username: 'owner_' + uid() });
  const other = await createUser({ username: 'other_' + uid() });
  const o = await (await browser.newContext()).newPage();
  await login(o, owner);
  const id = await newStory(o);
  await o.getByLabel('Title', { exact: true }).fill('Private draft title');
  await saved(o);

  // Another member cannot open or even detect the draft.
  const x = await (await browser.newContext()).newPage();
  await login(x, other);
  await x.goto('/write/' + id);
  await expect(x.getByText('Story not found.')).toBeVisible();
  await expect(x.getByText('Private draft title')).toHaveCount(0);
  const slug = sql(`select slug from stories where id='${id}'`);
  const res = await x.goto('/stories/' + (slug || 'private-draft-title-abcdef'));
  expect(res.status()).toBe(404);

  // Two tabs: the second save is refused with a conflict instead of overwriting.
  const o2 = await o.context().newPage();
  await o2.goto('/write/' + id);
  await expect(o2.getByLabel('Title', { exact: true })).toHaveValue('Private draft title');
  await o.getByLabel('Title', { exact: true }).fill('Edited in tab one');
  await saved(o);
  await o2.getByLabel('Title', { exact: true }).fill('Edited in tab two');
  await expect(o2.locator('.save-state')).toHaveText('Conflict', { timeout: 15000 });
  await expect(o2.getByText(/changed in another tab or device/)).toBeVisible();
  expect(sql(`select title from stories where id='${id}'`)).toBe('Edited in tab one');
});

test('uploads: inline image with alt text; non-images are refused', async ({ page }) => {
  const u = await createUser({ username: 'upl_' + uid() });
  await login(page, u);
  const id = await newStory(page);
  await page.getByRole('textbox', { name: 'Story content' }).click();
  page.once('dialog', (d) => d.accept('A tide chart'));
  const input = page.locator('.toolbar input[type=file]');
  await input.setInputFiles({ name: 'chart.png', mimeType: 'image/png', buffer: PNG });
  const img = page.locator('.ProseMirror img');
  await expect(img).toHaveAttribute('alt', 'A tide chart');
  await expect(img).toHaveAttribute('src', new RegExp(`/media/${u.id}/stories/`));
  await saved(page);
  expect(sql(`select content::text like '%A tide chart%' from stories where id='${id}'`)).toBe('t');
  // The uploaded file is really served.
  const src = await img.getAttribute('src');
  const got = await page.request.get(src);
  expect(got.status()).toBe(200);

  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(alertBox(page)).toContainText('Choose an image file.');

  // Storage itself (not just the UI) refuses HTML/SVG and writes into another member's folder.
  const other = await createUser({ username: 'upl2_' + uid() });
  const token = await userToken(u);
  expect(await storagePut(token, `${u.id}/files/x.html`, 'text/html', '<script>alert(1)</script>'))
    .toEqual({ status: 400, message: 'mime type text/html is not supported' });
  expect(await storagePut(token, `${u.id}/files/x.svg`, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>'))
    .toEqual({ status: 400, message: 'mime type image/svg+xml is not supported' });
  expect(await storagePut(token, `${other.id}/files/x.png`, 'image/png', PNG))
    .toEqual({ status: 400, message: 'new row violates row-level security policy' });
  expect((await storagePut(token, `${u.id}/files/ok.png`, 'image/png', PNG)).status).toBe(200);
});
