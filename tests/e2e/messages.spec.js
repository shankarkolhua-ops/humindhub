const { test, expect } = require('./fixtures');
const { uid, createUser, login, sql, userToken, pngWithText } = require('./helpers');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

// A fake microphone, so voice notes can be recorded headlessly.
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

test('direct messages: real-time text, image and voice note, readable only by the two members', async ({ browser }) => {
  test.setTimeout(120_000);
  const alex = await createUser({ username: 'alex_' + uid(), name: 'Alex Asker' });
  const blair = await createUser({ username: 'blair_' + uid(), name: 'Blair Buddy' });
  const casey = await createUser({ username: 'casey_' + uid(), name: 'Casey Outsider' });

  const a = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
  const b = await (await browser.newContext()).newPage();
  await login(a, alex); await login(b, blair);

  await a.goto('/chat');
  await expect(a.getByRole('heading', { level: 1, name: 'Messages' })).toBeVisible();
  await a.getByLabel('Start a conversation').fill(blair.username);
  await a.getByRole('button', { name: `Message Blair Buddy (@${blair.username})` }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Blair Buddy' })).toBeVisible();
  await a.waitForURL(/\/chat\?c=[0-9a-f-]{36}$/);
  const conv = new URL(a.url()).searchParams.get('c');
  expect(conv).toMatch(/^[0-9a-f-]{36}$/);

  await a.getByLabel('Message', { exact: true }).fill('Hello from Alex');
  await a.getByLabel('Message', { exact: true }).press('Enter');
  await expect(a.getByRole('log').getByText('Hello from Alex')).toBeVisible();

  // Blair opens the conversation from the list; replies arrive at Alex live (no reload).
  await b.goto('/chat');
  await b.getByRole('button', { name: 'Alex Asker' }).click();
  await expect(b.getByRole('log').getByText('Hello from Alex')).toBeVisible();
  await b.getByLabel('Message', { exact: true }).fill('Hi Alex!');
  await b.getByRole('button', { name: 'Send' }).click();
  await expect(a.getByRole('log').getByText('Hi Alex!')).toBeVisible();

  // Image attachment: stored in the private bucket, shown to both members through a signed link.
  const tagged = pngWithText(PNG, 'HHSECRET-PNG-TEXT');                  // a photo with embedded metadata
  await a.getByTestId('chat-file').setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: tagged });
  await expect(a.getByText('📎 diagram.png')).toBeVisible();
  await a.getByRole('button', { name: 'Send' }).click();
  const imgB = b.getByRole('log').getByRole('img', { name: 'diagram.png' });
  await expect(imgB).toBeVisible();
  const signed = await imgB.getAttribute('src');
  expect(signed).toContain('/storage/v1/object/sign/chat/');
  const file = await b.request.get(signed);
  expect(file.status()).toBe(200);
  expect((await file.body()).includes(Buffer.from('HHSECRET-PNG-TEXT'))).toBe(false); // metadata stripped before upload
  const path = sql(`select attachment_path from messages where conversation_id='${conv}' and attachment_type='image/png'`);
  expect(path.startsWith(`${conv}/${alex.id}/`)).toBe(true);

  // No public link exists, and an outsider can neither read the message nor sign the file.
  expect((await fetch(`${API}/storage/v1/object/public/chat/${path}`)).status).not.toBe(200);
  const t = await userToken(casey);
  const sign = await fetch(`${API}/storage/v1/object/sign/chat/${path}`, {
    method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }),
  });
  expect(sign.status).not.toBe(200);
  const read = await fetch(`${API}/rest/v1/messages?select=body&conversation_id=eq.${conv}`, { headers: { apikey: ANON, Authorization: `Bearer ${t}` } });
  expect(await read.json()).toEqual([]);

  // Voice note: record with the (fake) microphone, preview, send; the other member gets a player.
  await a.getByRole('button', { name: 'Record a voice note' }).click();
  await expect(a.getByRole('status').filter({ hasText: '●' })).toBeVisible();
  await a.waitForTimeout(1500);
  await a.getByRole('button', { name: 'Stop recording' }).click();
  await expect(a.getByText('🎙 Voice note')).toBeVisible();
  await a.getByRole('button', { name: 'Send' }).click();
  await expect(b.getByRole('log').locator('audio')).toHaveCount(1);
  const voice = sql(`select attachment_type || ' ' || (attachment_size > 0) from messages where conversation_id='${conv}' and attachment_type like 'audio/%'`);
  expect(voice).toMatch(/^audio\/(webm|ogg|mp4) true$/);

  // Deleting a message also deletes its file.
  a.once('dialog', (d) => d.accept());
  await a.locator('.m', { has: a.getByRole('img', { name: 'diagram.png' }) }).getByRole('button', { name: 'Delete message' }).click();
  await expect(b.getByRole('log').getByRole('img', { name: 'diagram.png' })).toHaveCount(0);
  expect(sql(`select count(*) from storage.objects where bucket_id='chat' and name='${path}'`)).toBe('0');
  expect(sql(`select count(*) from messages where conversation_id='${conv}'`)).toBe('3');
});

test('study groups: create, join from the directory, talk live; private groups stay hidden', async ({ browser }) => {
  const tag = uid();
  const owner = await createUser({ username: 'gowner_' + tag, name: 'Gina Owner' });
  const joiner = await createUser({ username: 'gjoin_' + tag, name: 'Jo Joiner' });
  const o = await (await browser.newContext()).newPage();
  const j = await (await browser.newContext()).newPage();
  await login(o, owner); await login(j, joiner);

  await o.goto('/groups');
  await o.getByRole('button', { name: 'Create a group' }).click();
  await o.getByLabel('Group name').fill('Physics revision ' + tag);
  await o.getByLabel('Subject (optional)').fill('Physics');
  await o.getByLabel('Description').fill('Past papers every Sunday');
  await o.getByRole('button', { name: 'Create group' }).click();
  await expect(o.getByRole('heading', { level: 1, name: '# Physics revision ' + tag })).toBeVisible();

  await o.goto('/groups');
  await o.getByRole('button', { name: 'Create a group' }).click();
  await o.getByLabel('Group name').fill('Secret plans ' + tag);
  await o.getByLabel('Who can join').selectOption('private');
  await o.getByRole('button', { name: 'Create group' }).click();
  await expect(o.getByRole('heading', { level: 1, name: '# Secret plans ' + tag })).toBeVisible();

  await j.goto('/groups');
  await j.getByLabel('Find a group').fill(tag);
  const card = j.locator('.card', { hasText: 'Physics revision ' + tag });
  await expect(card).toContainText('1 member');
  await expect(j.getByText('Secret plans ' + tag)).toHaveCount(0);
  await card.getByRole('button', { name: 'Join' }).click();
  await expect(card).toContainText('2 members');
  await card.getByRole('link', { name: 'Open' }).click();
  await expect(j.getByRole('heading', { level: 1, name: '# Physics revision ' + tag })).toBeVisible();

  await o.getByRole('button', { name: 'Back to conversations' }).click();
  await o.getByRole('button', { name: 'Physics revision ' + tag }).click();
  await o.getByLabel('Message', { exact: true }).fill('Welcome @' + joiner.username);
  await o.getByRole('button', { name: 'Send' }).click();
  await expect(j.getByRole('log').getByText('Welcome')).toBeVisible();
});
