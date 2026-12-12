// Step 1 of the static website preview (npm run preview:capture). Captures the real app as a signed-out
// visitor sees it on a fresh, empty database: no sample people, posts or numbers. Buttons that open the
// "join HumindHub" dialog are clicked once in the live app and marked with the dialog's title, so the
// preview can show the same dialog. Output: scripts/preview/raw/ (not committed).
// Needs the production build running (npm run build && npm start) and an empty local database
// (npm run db:reset). Local development stack only.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = process.env.PREVIEW_BASE || 'http://localhost:3000';
const OUT = path.join(__dirname, 'raw');
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const q = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();

// Refuse to run against a database that holds anyone's content: this preview must be empty.
const counts = q('select (select count(*) from auth.users) || \'|\' || (select count(*) from posts) || \'|\' || (select count(*) from stories) || \'|\' || (select count(*) from comments)');
if (counts !== '0|0|0|0') throw new Error('database is not empty (users|posts|stories|comments = ' + counts + '): run npm run db:reset first');

const CATS = q('select slug from story_categories where active order by sort').split('\n').filter(Boolean);
const PAGES = [['home', '/'], ['learn', '/feed/learn'], ['notes', '/notes'], ['explore', '/explore'], ['stories', '/stories'],
  ...CATS.map((c) => ['category-' + c, '/stories/c/' + c]), ['groups', '/groups'], ['environment', '/feed/env'], ['discussions', '/feed/talk'],
  ['help', '/help'], ['about', '/about'], ['guidelines', '/guidelines'], ['story-guidelines', '/stories/guidelines'], ['terms', '/terms'],
  ['privacy', '/privacy'], ['copyright', '/copyright'], ['login', '/login'], ['signup', '/signup'], ['forgot-password', '/forgot-password'],
  // Account pages: visitors see a join card in place of the page.
  ['write', '/write'], ['chat', '/chat'], ['notifications', '/notifications'], ['settings', '/settings'], ['profile', '/profile'], ['library', '/stories/library']];

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    const busy = await page.evaluate(() => !!document.querySelector('main .loading, main [aria-busy="true"]') ||
      [...document.querySelectorAll('main p, main div')].some((e) => e.children.length === 0 && /^Loading…?$/.test(e.textContent.trim())));
    if (!busy) break;
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(400);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  const views = []; let dialog = null;
  for (const [id, url] of PAGES) {
    await page.goto(url, { waitUntil: 'load' });
    await settle(page);
    if (new URL(page.url()).pathname !== url) throw new Error(`${id}: landed on ${new URL(page.url()).pathname} instead of ${url}`);
    // Which buttons ask visitors to join? Click each (outside forms and tab bars) in the live app, read the
    // dialog it opens, then reload so the captured page is in its untouched first state.
    const mark = () => page.evaluate(() => [...document.querySelectorAll('main button')]
      .filter((b) => !b.closest('form') && b.getAttribute('role') !== 'tab' && !b.closest('.tabs, [role="tablist"]'))
      .map((b, i) => { b.setAttribute('data-probe', String(i)); return i; }).length);
    const n = await mark();
    const joins = {};
    for (let i = 0; i < n; i++) {
      const b = page.locator(`main [data-probe="${i}"]`);
      if (!(await b.isVisible())) continue;
      await b.click();
      const d = page.locator('[role="dialog"][aria-labelledby="join-title"]');
      if (await d.count()) {
        joins[i] = (await d.locator('#join-title').textContent()).trim();
        if (!dialog) dialog = await d.evaluate((el) => el.outerHTML);
        await page.keyboard.press('Escape');
        await d.waitFor({ state: 'detached' });
      }
      if (new URL(page.url()).pathname !== url) { await page.goto(url); await settle(page); await mark(); }
    }
    await page.goto(url, { waitUntil: 'load' });
    await settle(page);
    if ((await mark()) !== n) throw new Error(id + ': page changed between probing and capture');
    await page.evaluate((joins) => {
      for (const b of document.querySelectorAll('main [data-probe]')) {
        const t = joins[b.getAttribute('data-probe')];
        if (t) b.setAttribute('data-join', t);
        b.removeAttribute('data-probe');
      }
    }, joins);
    const v = await page.evaluate(({ id, url }) => {
      for (const el of document.querySelectorAll('input')) if (el.type !== 'file' && el.type !== 'password') el.setAttribute('value', el.value);
      for (const el of document.querySelectorAll('select')) for (const o of el.options) o.toggleAttribute('selected', o.selected);
      for (const w of document.querySelectorAll('.globe-wrap')) {
        const cv = w.querySelector('canvas'); if (!cv) continue;
        const m = (w.getAttribute('aria-label') || '').match(/;\s*(\d+) nodes/);
        cv.setAttribute('data-points', '460'); cv.setAttribute('data-lit', m ? m[1] : '0'); cv.setAttribute('data-speed', '1');
        cv.removeAttribute('width'); cv.removeAttribute('height');
      }
      const body = document.body.cloneNode(true);
      body.querySelectorAll('script, next-route-announcer, nextjs-portal, link, noscript').forEach((e) => e.remove());
      return { id, path: url, title: document.title, html: body.innerHTML,
        css: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href), inline: [...document.head.querySelectorAll('style')].map((s) => s.textContent) };
    }, { id, url });
    views.push(v);
    process.stdout.write(id + ' ');
  }
  await browser.close();
  if (errors.length) { console.log('\nconsole errors:', [...new Set(errors)]); process.exit(1); }
  if (!dialog) throw new Error('no join dialog was captured');
  const cssUrls = [...new Set(views.flatMap((v) => v.css))];
  const css = [];
  for (const u of cssUrls) css.push(await (await fetch(u)).text());
  const inline = [...new Set(views.flatMap((v) => v.inline))];
  fs.writeFileSync(path.join(OUT, 'views.json'), JSON.stringify(views.map(({ css: _c, inline: _i, ...v }) => v)));
  fs.writeFileSync(path.join(OUT, 'css.json'), JSON.stringify({ urls: cssUrls, css, inline }));
  fs.writeFileSync(path.join(OUT, 'dialog.html'), dialog);
  console.log('\nviews', views.length, 'join buttons', views.reduce((a, v) => a + (v.html.match(/data-join=/g) || []).length, 0), 'bytes', views.reduce((a, v) => a + v.html.length, 0));
})().catch((e) => { console.error(e); process.exit(1); });
