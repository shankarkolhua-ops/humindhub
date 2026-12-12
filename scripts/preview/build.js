// Step 2 of the static website preview (npm run preview:build). Assembles the captured visitor pages into
// one clickable, self-contained page, in two versions:
//   docs/index.html                   the public GitHub Pages site (committed): text for visitors, a strict
//                                     Content-Security-Policy, kept out of search engines
//   scripts/preview/out/index.html    the owner's preview (not committed): text addressed to the owner
// Both are static: no server, no database, no requests to anywhere. Buttons and forms only explain that
// this is a preview.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');

const DIR = __dirname;
const ROOT = path.join(DIR, '..', '..');
const views = JSON.parse(fs.readFileSync(path.join(DIR, 'raw/views.json'), 'utf8'));
const { css, inline } = JSON.parse(fs.readFileSync(path.join(DIR, 'raw/css.json'), 'utf8'));
const dialog = fs.readFileSync(path.join(DIR, 'raw/dialog.html'), 'utf8');

const FIXED = { home: 'Home', learn: 'Learn', notes: 'Notes', explore: 'Explore', stories: 'Stories', groups: 'Study Groups', environment: 'Protect Environment',
  discussions: 'Discussions', help: 'Help & Support', about: 'About', guidelines: 'Community guidelines', 'story-guidelines': 'Story guidelines', terms: 'Terms of use',
  privacy: 'Privacy policy', copyright: 'Copyright', login: 'Log in', signup: 'Join (sign up)', 'forgot-password': 'Reset password', write: 'Write a story',
  chat: 'Messages', notifications: 'Notifications', settings: 'Settings', profile: 'Your profile', library: 'Your library' };
const GROUP = (id) => (id.startsWith('category-') ? 'cats' : ['write', 'chat', 'notifications', 'settings', 'profile', 'library'].includes(id) ? 'account'
  : ['help', 'about', 'guidelines', 'story-guidelines', 'terms', 'privacy', 'copyright'].includes(id) ? 'info'
  : ['login', 'signup', 'forgot-password'].includes(id) ? 'auth' : 'read');
const label = (v) => FIXED[v.id] || ('Stories: ' + (v.html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'));

// The app's logo mark (its --grad gradient on a rounded square) as the tab icon.
const ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
  + '<stop offset="0" stop-color="#34d399"/><stop offset=".5" stop-color="#38bdf8"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>'
  + '<rect width="32" height="32" rx="9" fill="url(#g)"/></svg>');

const AUDIENCES = [
  {
    name: 'public',
    file: path.join(ROOT, 'docs', 'index.html'),
    csp: true,
    head: [
      '<title>HumindHub — preview</title>',
      '<meta name="description" content="A preview of HumindHub: learn together, share knowledge, improve society. Opening soon.">',
      // A preview where nothing works should not be what people find in search results; remove this line to allow it.
      '<meta name="robots" content="noindex">',
      '<meta name="referrer" content="no-referrer">',
      `<link rel="icon" href="${ICON}">`,
    ].join('\n'),
    panel: `  <h2 id="pv-h">HumindHub preview</h2>
  <p><b>HumindHub isn’t open yet.</b> This is a preview of the website: you can open every page, but buttons and forms don’t work here, and pages stay empty until real members post. Nothing you type is sent anywhere.</p>
  <p>When HumindHub opens, anyone can read without an account. The HumindHub team checks every new account before it can post, reply or message.</p>`,
    msg: {
      button: 'This is a preview, so buttons don’t do anything yet.',
      form: 'This is a preview, so nothing was sent.',
      page: 'That page isn’t part of this preview.',
      file: 'Files aren’t part of this preview.',
      search: 'Search will work when HumindHub opens.',
    },
  },
  {
    name: 'owner',
    file: path.join(DIR, 'out', 'index.html'),
    csp: false, // published as a Claude artifact, whose viewer adds its own scripts
    head: [
      '<title>HumindHub website preview</title>',
      '<meta name="claude:search" content="A clickable preview of the HumindHub website as a visitor sees it, with no login wall and no sample content: landing page, Learn, Notes, Explore, Stories, Study Groups, Protect Environment, Discussions, help and policy pages, and the join dialog that appears when a visitor tries to post or join. New accounts wait for the owner\'s approval before they can post. Captured from the real app on an empty database. Dark navy with green and violet accents, with a light theme. Also a website mock-up, product demo or clickable prototype.">',
    ].join('\n'),
    panel: `  <h2 id="pv-h">HumindHub website preview</h2>
  <p>The real HumindHub app as a visitor sees it: <b>no login wall, and no sample people, posts, reviews or numbers</b>. Pages are empty until real members post. Posting, joining groups and messaging ask visitors to join; they work once the site is deployed.</p>
  <p><b>New accounts need your approval.</b> After signing up and verifying their email, a person can read and fill in their profile, but cannot post, reply, like, follow or message until you approve them in <b>Control Centre → Join requests</b>. They get a notification either way.</p>`,
    msg: {
      button: 'This is a preview, so buttons don’t do anything here. They work on the live site.',
      form: 'This is a preview, so nothing was sent. Forms work on the live site.',
      page: 'That page isn’t part of this preview.',
      file: 'Files open on the live site; this preview doesn’t include them.',
      search: 'Search runs on the live site. This preview has no server behind it.',
    },
  },
];

// The page's only script is inline, so the policy allows exactly that script by its hash and nothing else:
// no other scripts, no requests to any server, no form submissions (a typed password can never leave the
// page, even if the script failed to load), no <base> tag. Styles are inline in the captured app.
// frame-ancestors cannot be set from a <meta> tag; GitHub Pages cannot send headers.
function withCsp(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (scripts.length !== 1 || /<script[\s>]/.test(html.replace(/<script>[\s\S]*?<\/script>/, ''))) throw new Error('expected exactly one inline <script>');
  const hash = crypto.createHash('sha256').update(scripts[0], 'utf8').digest('base64');
  const policy = ["default-src 'none'", `script-src 'sha256-${hash}'`, "style-src 'unsafe-inline'", 'img-src data:', "base-uri 'none'", "form-action 'none'"].join('; ');
  return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${policy}">\n`);
}

(async () => {
  const map = Object.fromEntries(views.map((v) => [v.path, v.id]));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const res = await page.evaluate(({ views, map, dialog }) => {
    const missing = {};
    const resolve = (raw) => {
      let u; try { u = new URL(raw, 'http://localhost:3000'); } catch { return { miss: true }; }
      if (u.origin !== 'http://localhost:3000') return { external: true };
      const p = u.pathname.replace(/\/$/, '') || '/';
      return map[p] ? { id: map[p] } : { miss: true };
    };
    const fix = (d) => {
      for (const el of d.querySelectorAll('[nonce]')) el.removeAttribute('nonce');
      for (const img of d.querySelectorAll('img[src]')) if (/^https?:/.test(img.getAttribute('src'))) img.remove();
      for (const a of d.querySelectorAll('a[href]')) {
        const h = a.getAttribute('href');
        if (h.startsWith('#') || /^(mailto|tel):/.test(h)) continue;
        const r = resolve(h);
        if (r.external) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); continue; }
        a.removeAttribute('target');
        if (r.id) a.setAttribute('href', '#' + r.id);
        else { missing[h] = (missing[h] || 0) + 1; a.setAttribute('href', '#'); a.dataset.toast = 'page'; }
      }
    };
    const out = views.map((v) => {
      const d = new DOMParser().parseFromString(`<body>${v.html}</body>`, 'text/html');
      fix(d);
      const mains = d.querySelectorAll('main');
      if (mains.length > 1) throw new Error(v.id + ': more than one <main>');
      if (!mains.length) return { id: v.id, frame: null, html: d.body.innerHTML };
      const html = mains[0].innerHTML;
      mains[0].replaceChildren();
      return { id: v.id, frame: d.body.innerHTML, html };
    });
    const dd = new DOMParser().parseFromString(`<body>${dialog}</body>`, 'text/html');
    fix(dd);
    return { out, missing, dialog: dd.body.innerHTML };
  }, { views, map, dialog });
  await browser.close();

  const frames = [...new Set(res.out.map((v) => v.frame).filter((f) => f !== null))];
  const meta = Object.fromEntries(res.out.map((v) => {
    const o = views.find((x) => x.id === v.id);
    return [v.id, { g: GROUP(v.id), f: v.frame === null ? undefined : frames.indexOf(v.frame), path: o.path, t: label(o) }];
  }));
  const templates = [...frames.map((f, i) => `<template id="f-${i}">${f}</template>`), ...res.out.map((v) => `<template id="v-${v.id}">${v.html}</template>`),
    `<template id="pv-join">${res.dialog}</template>`].join('\n');
  const tpl = fs.readFileSync(path.join(DIR, 'shell.html'), 'utf8');
  const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
  for (const a of AUDIENCES) {
    let html = tpl.replace('<!--HEAD-->', () => a.head).replace('<!--PANEL-->', () => a.panel)
      .replace('/*APP_CSS*/', () => [...css, ...inline].join('\n')).replace('<!--TEMPLATES-->', () => templates)
      .replace('/*VIEWS*/', () => json(meta)).replace('/*MSG*/', () => json(a.msg));
    html = a.csp ? withCsp(html) : html.replace('<!--CSP-->', '');
    if (/<!--(HEAD|PANEL|CSP|TEMPLATES)-->|\/\*(APP_CSS|VIEWS|MSG)\*\//.test(html)) throw new Error(a.name + ': a placeholder was left in the page');
    fs.mkdirSync(path.dirname(a.file), { recursive: true });
    fs.writeFileSync(a.file, html);
    console.log(`${a.name}: ${path.relative(ROOT, a.file)} (${html.length} bytes)`);
  }
  console.log('views', res.out.length, 'frames', frames.length, 'unresolved links', JSON.stringify(res.missing));
})().catch((e) => { console.error(e); process.exit(1); });
