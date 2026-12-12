import { expect, test } from '@playwright/test';

const email = 'learner@example.test';
const password = 'local-fixture-password';
const user = { id: 'learner-fixture', email, name: 'Test Learner' };

test.describe('Login', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('shows the Hebrew sign-in form', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'התחברות' })).toBeVisible();
    await expect(page.getByPlaceholder('כתובת מייל')).toBeVisible();
    await expect(page.getByPlaceholder('סיסמה', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'כניסה', exact: true })).toBeVisible();
  });

  test('requires both an email and a password before submitting', async ({ page }) => {
    const emailInput = page.getByPlaceholder('כתובת מייל');
    const passwordInput = page.getByPlaceholder('סיסמה', { exact: true });
    const submit = page.getByRole('button', { name: 'כניסה', exact: true });
    await submit.click();
    await expect(emailInput).toBeFocused();
    expect(await emailInput.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
    await emailInput.fill(email);
    await submit.click();
    await expect(passwordInput).toBeFocused();
    expect(await passwordInput.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  });

  test('opens the learner landing page after successful sign-in', async ({ page }) => {
    await page.route('**/api/users/login', route => route.fulfill({ json: { success: true, ...user } }));
    await page.route('**/api/users/balance?*', route => route.fulfill({ json: { coins: 3 } }));
    await page.route('**/api/coins/challenges/me', route => route.fulfill({ json: { challenge: null } }));

    await page.getByPlaceholder('כתובת מייל').fill(email);
    await page.getByPlaceholder('סיסמה', { exact: true }).fill(password);
    const loginRequest = page.waitForRequest(request =>
      new URL(request.url()).pathname === '/api/users/login' && request.method() === 'POST');
    await page.getByRole('button', { name: 'כניסה', exact: true }).click();

    expect((await loginRequest).postDataJSON()).toEqual({ email, password });
    await page.waitForURL('**/landing');
    await expect(page.getByRole('link', { name: 'מייקל', exact: true })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('currentUser')!))).toEqual(user);
  });

  test('displays the rejection from the login API', async ({ page }) => {
    const error = 'פרטי ההתחברות שגויים. לכניסה ראשונה יש לבקש קישור לבחירת סיסמה.';
    await page.route('**/api/users/login', route => route.fulfill({ status: 401, json: { error } }));
    await page.getByPlaceholder('כתובת מייל').fill(email);
    await page.getByPlaceholder('סיסמה', { exact: true }).fill('wrong-password');
    await page.getByRole('button', { name: 'כניסה', exact: true }).click();
    await expect(page.getByText(error, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('currentUser'))).toBeNull();
  });

  test('masks the entered password', async ({ page }) => {
    const field = page.getByPlaceholder('סיסמה', { exact: true });
    await field.fill(password);
    await expect(field).toHaveAttribute('type', 'password');
    await expect(field).toHaveAttribute('autocomplete', 'current-password');
  });
});

for (const viewport of [{ width: 375, height: 667 }, { width: 768, height: 1024 }]) {
  test(`sign-in fits a ${viewport.width}px viewport`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'התחברות' })).toBeInViewport();
    await expect(page.getByPlaceholder('כתובת מייל')).toBeInViewport();
    await expect(page.getByPlaceholder('סיסמה', { exact: true })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'כניסה', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });
}
