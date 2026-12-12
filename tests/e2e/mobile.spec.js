// Runs in the "mobile" project (Pixel 7 emulation). See playwright.config.js.
const { test, expect } = require('./fixtures');
const { uid, createUser, login, sql } = require('./helpers');

// Page-level sideways scrolling, plus any element sticking out past the right edge that is not inside a
// deliberate horizontal scroller (pill rows, wide tables) or the off-canvas menu.
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const inScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX)) return true;
    }
    return false;
  };
  const wide = [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.right > w + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.drawer') && !inScroller(el);
  }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80));
  return { scroll: document.documentElement.scrollWidth - w, wide };
});

test('visitor: bottom bar, accessible menu drawer, no sideways scrolling on public pages', async ({ page }) => {
  await page.goto('/');
  const bottom = page.getByRole('navigation', { name: 'Quick navigation' });
  await expect(bottom.getByRole('link')).toHaveCount(5);
  // Visitors get reading destinations; members get Write, Messages and Notifications instead (member test below).
  for (const l of ['Home', 'Learn', 'Notes', 'Stories', 'Explore']) await expect(bottom.getByRole('link', { name: l })).toBeVisible();
  const box = await bottom.getByRole('link', { name: 'Home' }).boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);                       // comfortable tap target

  // Closed drawer is out of the tab order and the accessibility tree.
  const mainNav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(mainNav).toHaveCount(0);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(drawer.getByRole('link')).toHaveCount(9 + 3);            // 9 reading sections + 3 footer links
  for (const l of ['Write', 'Messages', 'Notifications', 'Profile']) await expect(drawer.getByRole('link', { name: l, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close menu' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(mainNav).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();

  for (const p of ['/', '/stories', '/feed/learn', '/notes', '/groups', '/explore', '/settings', '/login', '/signup', '/help', '/privacy', '/terms', '/guidelines', '/copyright', '/about', '/stories/guidelines']) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    const o = await overflow(page);
    expect(o, `${p} scrolls sideways`).toEqual({ scroll: 0, wide: [] });
  }
});

test('small phone (360 px): header and public pages fit', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const p of ['/', '/stories', '/login', '/help', '/privacy']) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    expect(await overflow(page), `${p} scrolls sideways at 360 px`).toEqual({ scroll: 0, wide: [] });
  }
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Join', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'HumindHub' }).first()).toBeVisible();
});

test('member: app pages fit a phone screen; editor toolbar wraps; drawer navigates', async ({ page }) => {
  test.setTimeout(120_000);
  const u = await createUser({ username: 'phone_' + uid(), name: 'Pat Phone' });
  await login(page, u);
  const bottom = page.getByRole('navigation', { name: 'Quick navigation' });
  for (const l of ['Home', 'Stories', 'Write', 'Messages', 'Notifications']) await expect(bottom.getByRole('link', { name: l })).toBeVisible();
  await page.goto('/write');
  await page.getByRole('button', { name: 'New story' }).click();
  await page.waitForURL(/\/write\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
  const editorUrl = new URL(page.url()).pathname;
  const slug = sql(`select slug from stories where status='published' order by published_at desc limit 1`);

  const pages = ['/', '/stories', '/write', editorUrl, '/chat', '/groups', '/feed/learn', '/notes', '/feed/env', '/feed/talk',
    '/explore', '/notifications', '/settings', '/settings?tab=security', '/settings?tab=data', '/stories/library', '/u/' + u.username];
  if (slug) pages.push('/stories/' + slug);
  for (const p of pages) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    const o = await overflow(page);
    expect(o, `${p} scrolls sideways`).toEqual({ scroll: 0, wide: [] });
  }

  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Study Groups' }).click();
  await page.waitForURL(/\/groups$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Study Groups' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);   // drawer closed after navigating
});
