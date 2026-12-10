// Shared Playwright `test`: every test fails if the Content-Security-Policy blocks anything, in any
// page or browser context it opens. The policy is strict (nonce + strict-dynamic, images/media/API
// limited to this site and Supabase), so this turns the whole suite into a check that it never
// breaks the app. Tests that deliberately provoke violations use @playwright/test directly.
const base = require('@playwright/test');

const test = base.test.extend({
  cspGuard: [async ({ browser, context }, use) => {
    const violations = [];
    const watched = new WeakSet();
    const watch = (ctx) => {
      if (watched.has(ctx)) return;
      watched.add(ctx);
      ctx.on('console', (m) => {
        if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(`${m.location()?.url || '?'} — ${m.text()}`);
      });
    };
    watch(context);
    const { newContext, newPage } = browser;
    browser.newContext = async (...args) => { const c = await newContext.apply(browser, args); watch(c); return c; };
    browser.newPage = async (...args) => { const p = await newPage.apply(browser, args); watch(p.context()); return p; };
    try {
      await use();
    } finally {
      browser.newContext = newContext;
      browser.newPage = newPage;
    }
    base.expect(violations, 'Content-Security-Policy violations').toEqual([]);
  }, { auto: true }],
});

module.exports = { test, expect: base.expect };
