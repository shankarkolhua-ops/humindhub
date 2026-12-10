// Browser-side defences: security headers, the nonce-based Content-Security-Policy, and the media-URL
// allow-list (database constraint + render-time check + CSP).
const { test, expect } = require('./fixtures');
const base = require('@playwright/test');
const { uid, createUser, userToken, storagePut, login, sql, jpegWithExif } = require('./helpers');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const nonceOf = (r) => r.headers()['content-security-policy'].match(/'nonce-([^']+)'/)[1];
const rest = (token, path, method, body) => fetch(`${API}/rest/v1/${path}`, {
  method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
  body: JSON.stringify(body),
});

test('pages carry security headers and a per-response CSP nonce on every script', async ({ request }) => {
  const a = await request.get('/');
  const b = await request.get('/stories');
  for (const r of [a, b]) {
    expect(r.status()).toBe(200);
    const h = r.headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('same-origin');
    expect(h['permissions-policy']).toContain('microphone=(self)');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['permissions-policy']).toContain('geolocation=()');
    expect(h['x-powered-by']).toBeUndefined();
    const csp = h['content-security-policy'];
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/]{20,}={0,2}' 'strict-dynamic'(;|$)/);
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toMatch(new RegExp(`img-src 'self' data: blob: ${API.replace(/[.]/g, '\\.')}(;|$)`));
  }
  expect(nonceOf(a)).not.toBe(nonceOf(b));
  const html = await a.text();
  const tags = (html.match(/<script\b[^>]*>/g) || []).filter((t) => !/type="application\/ld\+json"/.test(t));
  expect(tags.length).toBeGreaterThan(3);
  for (const t of tags) expect(t).toContain(`nonce="${nonceOf(a)}"`);
  // API routes get the static headers too
  expect((await request.get('/api/health')).headers()['x-content-type-options']).toBe('nosniff');
});

// Expected violations here, so this one is outside the CSP guard. It injects *markup*, the shape of a
// stored-XSS payload. ('strict-dynamic' deliberately trusts scripts created by already-running script;
// that needs code execution first, which is what the nonce prevents.)
base.test('injected markup cannot run script, load foreign images or frame the site', async ({ page }) => {
  const refused = [];
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) refused.push(m.text()); });
  const tracker = []; // outcome of every request to the third-party host
  page.on('requestfailed', (r) => { if (r.url().includes('tracker.example')) tracker.push(r.failure()?.errorText); });
  page.on('response', (r) => { if (r.url().includes('tracker.example')) tracker.push('response'); });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toBeVisible(); // the app itself ran
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<img src="data:," onerror="window.__xss1 = 1"><img src="https://tracker.example/p.gif">'
      + '<iframe srcdoc="<script>parent.__xss2 = 1</script>"></iframe>';
    document.body.appendChild(d);
    const a = document.createElement('a'); a.href = 'javascript:window.__xss3=1'; document.body.appendChild(a); a.click();
  });
  await expect.poll(() => refused.length).toBeGreaterThanOrEqual(4);
  expect(await page.evaluate(() => [window.__xss1, window.__xss2, window.__xss3])).toEqual([undefined, undefined, undefined]);
  expect(refused.some((m) => /inline event handler/i.test(m))).toBe(true);
  expect(refused.some((m) => /inline script/i.test(m))).toBe(true);
  expect(refused.some((m) => /JavaScript URL/i.test(m))).toBe(true);
  expect(refused.some((m) => /image 'https:\/\/tracker\.example/i.test(m))).toBe(true);
  await expect.poll(() => tracker).toEqual(['csp']); // refused inside the browser: nothing was sent

  // Another site cannot frame HumindHub (clickjacking).
  const framer = await page.context().newPage();
  const framed = [];
  framer.on('console', (m) => { if (/frame-ancestors/.test(m.text())) framed.push(m.text()); });
  await framer.setContent(`<iframe src="${new URL('/login', page.url())}"></iframe>`);
  await expect.poll(() => framed.length).toBeGreaterThan(0);
});

test('media URLs: the database refuses scripts and foreign folders; the app renders only this project\'s storage', async ({ page }) => {
  const u = await createUser({ username: 'media_' + uid(), name: 'Media Tester' });
  const token = await userToken(u);

  // 1. Straight to the API, as the user: script and third-party URLs are refused by the database.
  const evil = await rest(token, 'posts', 'POST', { user_id: u.id, kind: 'talk', category: 'AI', title: 'XSS attempt',
    body: 'javascript link attempt', media_url: 'javascript:alert(document.domain)', media_type: 'application/pdf', media_name: 'x.pdf' });
  expect(evil.status).toBe(400);
  expect((await evil.json()).code).toBe('23514');
  const pixel = await rest(token, `profiles?id=eq.${u.id}`, 'PATCH', { avatar_url: 'https://tracker.example/pixel.gif' });
  expect(pixel.status).toBe(400);

  // 2. A right-shaped URL on a foreign host passes the database (it cannot know its own URL) but is
  //    never rendered: initials instead of an image, and no request leaves for that host.
  const foreignHost = `https://tracker.example/storage/v1/object/public/media/${u.id}/avatar/1-x.png`;
  expect((await rest(token, `profiles?id=eq.${u.id}`, 'PATCH', { avatar_url: foreignHost })).status).toBe(204);
  const requested = [];
  page.on('request', (r) => { if (r.url().includes('tracker.example')) requested.push(r.url()); });
  await page.goto(`/u/${u.username}`);
  await expect(page.getByRole('heading', { name: 'Media Tester' })).toBeVisible();
  await expect(page.locator('img.av')).toHaveCount(0);
  expect(requested).toEqual([]);

  // 3. A real upload in the user's own folder renders and loads (and the CSP guard sees no violation).
  expect((await storagePut(token, `${u.id}/avatar/1-me.png`, 'image/png', PNG)).status).toBe(200);
  const own = `${API}/storage/v1/object/public/media/${u.id}/avatar/1-me.png`;
  expect((await rest(token, `profiles?id=eq.${u.id}`, 'PATCH', { avatar_url: own })).status).toBe(204);
  await page.reload();
  const img = page.locator('img.av').first();
  await expect(img).toHaveAttribute('src', own);
  await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBe(1);
});

test('photos lose their metadata (EXIF: GPS, device) before they are uploaded', async ({ page }) => {
  const u = await createUser({ username: 'exif_' + uid(), name: 'Exif Tester' });
  await login(page, u);
  const marker = 'HHSECRET-GPS-48.8584N-2.2945E';
  const photo = await jpegWithExif(page, marker);
  expect(photo.includes(Buffer.from(marker))).toBe(true); // the fixture really carries it

  await page.goto('/settings');
  await page.getByLabel('Profile photo').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  const url = sql(`select avatar_url from profiles where id='${u.id}'`);
  expect(url).toContain(`/storage/v1/object/public/media/${u.id}/avatar/`);
  const stored = Buffer.from(await (await fetch(url)).arrayBuffer());
  expect(stored.subarray(0, 2).toString('hex')).toBe('ffd8');            // still a JPEG
  expect(stored.includes(Buffer.from(marker))).toBe(false);              // metadata gone
  expect(stored.includes(Buffer.from('Exif\0\0', 'latin1'))).toBe(false); // no EXIF block at all
  const img = page.locator('img.av').first();                           // and it still displays
  await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBe(16);
});
