const { test, expect } = require('./fixtures');
const { alertBox, uid, createUser, latestEmailLink, login, logout, enableTotp, totp, sql } = require('./helpers');

test('sign up → verify email → log in → log out', async ({ page }) => {
  const u = 'new_' + uid();
  await createUser({ username: 'taken_' + u.slice(4) });
  await page.goto('/signup');
  await page.getByLabel('Full name').fill('New Member');
  await page.getByLabel('Username').fill('taken_' + u.slice(4));
  await expect(page.getByText(/is taken or reserved/)).toBeVisible();
  await page.getByLabel('Username').fill('admin');
  await expect(page.getByText(/is taken or reserved/)).toBeVisible();
  await page.getByLabel('Username').fill(u);
  await expect(page.getByText(`@${u} is available`)).toBeVisible();
  await page.getByLabel('Email').fill(`${u}@e2e.test`);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel('Confirm password').fill('short');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(alertBox(page)).toContainText('Password needs');
  await page.getByLabel('Password', { exact: true }).fill('Str0ngpass!');
  await page.getByLabel('Confirm password').fill('Str0ngpass!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/verify-email/);
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // Unverified accounts cannot log in.
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${u}@e2e.test`);
  await page.getByLabel('Password').fill('Str0ngpass!');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(alertBox(page)).toContainText('verify your email');

  // Follow the real verification link from the email.
  const link = await latestEmailLink(`${u}@e2e.test`);
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('link', { name: 'My profile' }).first()).toBeVisible();
  // A real sign-up waits for staff approval before it can post.
  await expect(page.getByTestId('approval-banner')).toContainText('Your account is waiting for approval');
  expect(sql(`select status from profiles where username='${u}'`)).toBe('pending');
  await logout(page);
});

test('account pages invite visitors to log in (no forced redirect), then return them to the page', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByLabel('Who can see my profile')).toHaveCount(0);   // the real page needs an account
  await page.locator('main').getByRole('link', { name: 'Log in' }).click();
  await page.waitForURL(/\/login\?next=%2Fsettings/);
  const u = await createUser({ username: 'redir_' + uid() });
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/settings/);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.locator('.join-card')).toHaveCount(0);
});

test('wrong password is rejected without revealing which field', async ({ page }) => {
  const u = await createUser({ username: 'wrongpw_' + uid() });
  await page.goto('/login');
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill('not-the-password1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(alertBox(page)).toHaveText('Incorrect email or password.');
});

test('forgot password → email link → new password works', async ({ page }) => {
  const u = await createUser({ username: 'reset_' + uid() });
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(u.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();
  const link = await latestEmailLink(u.email);
  await page.goto(link);
  await page.waitForURL(/reset-password/);
  await page.getByLabel('New password', { exact: true }).fill('N3wpassword!');
  await page.getByLabel('Confirm new password').fill('N3wpassword!');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByText('Password updated.')).toBeVisible();
  await page.waitForURL((url) => url.pathname === '/');
  await logout(page);
  // The old password no longer works; the new one does.
  await page.goto('/login');
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(alertBox(page)).toHaveText('Incorrect email or password.');
  await login(page, { ...u, password: 'N3wpassword!' });
});

test('2FA: enrol, then login requires a code; sessions listed; data export', async ({ page }) => {
  const u = await createUser({ username: 'mfa_' + uid() });
  await login(page, u);
  const secret = await enableTotp(page);
  await expect(page.getByText('This session is verified with 2FA')).toBeVisible();
  await expect(page.getByText('This device')).toBeVisible();

  // Export downloads a JSON file containing the account email.
  await page.goto('/settings?tab=data');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  const json = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  expect(json.account.email).toBe(u.email);
  expect(json.profile.username).toBe(u.username);

  await logout(page);
  await page.goto('/login');
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/mfa/);
  // Visiting a protected page without the code bounces back to the 2FA screen.
  await page.goto('/write');
  await page.waitForURL(/\/mfa/);
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(alertBox(page)).toContainText('not valid');
  await page.getByLabel('Code').fill(totp(secret));
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.waitForURL(/\/write/);
  await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
});

test('deactivate then reactivate; delete account removes it', async ({ page }) => {
  const u = await createUser({ username: 'life_' + uid() });
  await login(page, u);
  await page.goto('/settings?tab=account');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  expect(sql(`select status from profiles where username='${u.username}'`)).toBe('deactivated');
  await login(page, u);
  await page.getByRole('button', { name: 'Reactivate my account' }).click();
  await expect(page.getByRole('button', { name: 'Reactivate my account' })).toHaveCount(0);
  expect(sql(`select status from profiles where username='${u.username}'`)).toBe('active');

  await page.goto('/settings?tab=account');
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.waitForURL(/deleted=1/);
  expect(sql(`select count(*) from auth.users where email='${u.email}'`)).toBe('0');
});
