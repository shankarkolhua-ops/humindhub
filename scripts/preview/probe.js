// Step 3 of the static website preview (npm run preview:check). Checks both built pages:
// every page at three screen sizes (no errors, no blocked or failed requests, no sideways scroll, every
// in-page link resolves), the join dialog behaves like the app's, and nothing private or sample leaks.
// The public page is checked the way GitHub Pages serves it: over HTTP under the repository's sub-path
// (/humindhub/), so a link or file that only works at the site root would show up here.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const DOCS = path.join(ROOT, 'docs');
const SHOTS = path.join(__dirname, 'shots');
const TARGETS = [
  { name: 'public', file: path.join(DOCS, 'index.html'), served: true },
  { name: 'owner', file: path.join(__dirname, 'out', 'index.html'), served: false },
];

// GitHub Pages stand-in: serves docs/ at /humindhub/ and nothing else.
function serveDocs() {
  const types = { '.html': 'text/html; charset=utf-8' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/humindhub/')) { res.writeHead(404).end('not found'); return; }
    let rel = decodeURIComponent(url.pathname.slice('/humindhub/'.length)) || 'index.html';
    const file = path.join(DOCS, rel);
    if (!file.startsWith(DOCS + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function check(target, url, browser) {
  const problems = [];
  const html = fs.readFileSync(target.file, 'utf8');
  // Nothing from the earlier sample preview, no keys, no local hosts, no test accounts.
  for (const [re, what] of [[/Ananya|Kabir|Riya|Meera|Arjun|Sara Thomas/, 'sample names'], [/eyJ[A-Za-z0-9_-]{10,}/, 'JWT'], [/sb_(publishable|secret)_/, 'Supabase key'],
    [/service_role/, 'service_role'], [/localhost|127\.0\.0\.1/, 'local host'], [/@e2e\.test|@test\.local/, 'test account'], [/Passw0rd/, 'test password']]) {
    if (re.test(html)) problems.push(`${target.name}: output contains ${what}`);
  }
  if (target.name === 'public') {
    if (!/<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-/.test(html)) problems.push('public: no Content-Security-Policy');
    if (!/<meta name="robots" content="noindex">/.test(html)) problems.push('public: no noindex');
    for (const [re, what] of [[/claude:search/, 'artifact metadata'], [/your approval|until you approve/, 'text addressed to the owner'], [/live site/, '"live site" (there is none yet)']]) {
      if (re.test(html)) problems.push(`public: contains ${what}`);
    }
    if (!fs.existsSync(path.join(DOCS, '.nojekyll'))) problems.push('public: docs/.nojekyll is missing');
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  const sizes = [['desktop', { width: 1280, height: 860 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light'], ['tablet', { width: 720, height: 1000 }, 'dark']];
  for (const [size, viewport, scheme] of sizes) {
    const page = await browser.newPage({ viewport, colorScheme: scheme });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('requestfailed', (r) => errs.push('failed ' + r.url()));
    page.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
    // Report Content-Security-Policy violations explicitly (from the first byte), not only through the console.
    await page.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
    await page.goto(url);
    if (scheme === 'light') await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    const ids = await page.evaluate(() => [...document.querySelectorAll('#pv-pages option')].map((o) => o.value));
    if (ids.length < 30) { // the page's script did not run (or lost pages): nothing else can be checked
      const csp = await page.evaluate(() => window.__csp || []);
      problems.push(`${target.name} ${size}: only ${ids.length} pages; ${[...new Set([...csp, ...errs])].slice(0, 3).join(' | ') || 'no error reported'}`);
      await page.close();
      continue;
    }
    for (const id of ids) {
      await page.evaluate((id) => { location.hash = id; }, id);
      await page.waitForFunction((id) => document.title.length && location.hash === '#' + id, id);
      await page.waitForTimeout(60);
      const r = await page.evaluate(() => {
        const ids = new Set([...document.querySelectorAll('#pv-pages option')].map((o) => o.value));
        const bad = [...document.querySelectorAll('#pv-root a[href^="#"]')].map((a) => a.getAttribute('href').slice(1))
          .filter((h) => h && !ids.has(h) && !document.getElementById(h));
        return { scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth, bad, main: !!document.querySelector('#pv-root main') };
      });
      if (r.scroll > 0) problems.push(`${target.name} ${size} ${id}: scrolls sideways by ${r.scroll}px`);
      if (r.bad.length) problems.push(`${target.name} ${size} ${id}: links to missing ${r.bad.join(', ')}`);
      if (!r.main) problems.push(`${target.name} ${size} ${id}: no <main>`);
      if (['home', 'signup', 'groups'].includes(id)) await page.screenshot({ path: path.join(SHOTS, `${target.name}-${size}-${id}.png`) });
    }
    // The join dialog: opens with the button's reason, keeps focus inside, closes with Escape back to the button, links open the page.
    await page.evaluate(() => { location.hash = 'groups'; });
    await page.waitForFunction(() => location.hash === '#groups');
    const create = page.locator('#pv-root main button', { hasText: 'Create a group' });
    if (size === 'phone') await page.locator('#pv-pill').click();   // the open panel covers the page on a phone
    await create.click();
    const dlg = page.getByRole('dialog', { name: 'Join HumindHub to create a study group' });
    if (!(await dlg.isVisible())) problems.push(`${target.name} ${size}: join dialog did not open`);
    await page.screenshot({ path: path.join(SHOTS, `${target.name}-${size}-join-dialog.png`) });
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
    if ((await focused()) !== 'Join — free') problems.push(`${target.name} ${size}: dialog focus starts on ${await focused()}`);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    if ((await focused()) !== 'Join — free') problems.push(`${target.name} ${size}: focus left the dialog`);
    await page.keyboard.press('Escape');
    if (await dlg.count()) problems.push(`${target.name} ${size}: Escape did not close the dialog`);
    if ((await focused()) !== 'Create a group') problems.push(`${target.name} ${size}: focus did not return to the button`);
    await page.locator('#pv-root main button', { hasText: /^Join$/ }).first().click();
    const j2 = page.getByRole('dialog', { name: 'Join HumindHub to join study groups' });
    await j2.getByRole('link', { name: 'Log in' }).click();
    await page.waitForFunction(() => location.hash === '#login');
    if (await j2.count()) problems.push(`${target.name} ${size}: dialog stayed open after following a link`);
    // A form on the login page: submitting it sends nothing and says so.
    await page.getByLabel('Email').fill('someone@example.com');
    await page.getByLabel('Password').fill('not-a-real-password');
    const before = page.url();
    await page.getByRole('button', { name: 'Log in' }).last().click();
    await page.waitForTimeout(150);
    if (page.url() !== before) problems.push(`${target.name} ${size}: submitting the login form navigated to ${page.url()}`);
    if (!/nothing was sent/.test(await page.locator('#pv-toast').textContent())) problems.push(`${target.name} ${size}: no "nothing was sent" message`);
    const csp = await page.evaluate(() => window.__csp);
    if (csp.length) problems.push(`${target.name} ${size}: CSP blocked ${[...new Set(csp)].join(' | ')}`);
    if (errs.length) problems.push(`${target.name} ${size}: ${[...new Set(errs)].slice(0, 5).join(' | ')}`);
    await page.close();
  }
  return problems;
}

(async () => {
  const browser = await chromium.launch();
  const server = await serveDocs();
  const problems = [];
  try {
    for (const t of TARGETS) {
      if (!fs.existsSync(t.file)) { problems.push(`${t.name}: ${path.relative(ROOT, t.file)} not built (npm run preview:build)`); continue; }
      const url = t.served ? `http://127.0.0.1:${server.address().port}/humindhub/` : 'file://' + t.file;
      problems.push(...await check(t, url, browser));
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'all checks passed: both versions, every page x 3 sizes, join dialog, forms send nothing, no leaks');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
