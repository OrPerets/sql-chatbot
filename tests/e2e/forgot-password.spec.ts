import { expect, test } from '@playwright/test'

const validToken = 'a'.repeat(64)
const invalidToken = 'b'.repeat(64)
const address = 'student@example.edu'
const accepted = 'אם קיים חשבון לכתובת זו, יישלח קישור לבחירת סיסמה.'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/forgot-password', route => route.fulfill({ json: { success: true, message: accepted } }))
  await page.route('**/api/auth/reset-password/validate', route => {
    expect(route.request().method()).toBe('POST')
    const valid = route.request().postDataJSON().token === validToken
    return route.fulfill({ status: valid ? 200 : 400, json: valid ? { valid, email: address } : { valid, error: 'קישור לא תקין' } })
  })
  await page.route('**/api/auth/reset-password', route => {
    const body = route.request().postDataJSON()
    expect(body.token).toBe(validToken)
    expect(body.newPassword).toBe(body.confirmPassword)
    return route.fulfill({ json: { success: true } })
  })
})

test('request an individual link from the login screen', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'כניסה ראשונה או איפוס סיסמה' }).click()
  await page.getByPlaceholder('כתובת מייל').last().fill(address)
  await page.getByRole('button', { name: 'שלח קישור' }).click()
  await expect(page.getByText(accepted)).toBeVisible()
  await page.getByRole('button', { name: 'ביטול' }).click()
  await expect(page.getByRole('button', { name: 'שלח קישור' })).toHaveCount(0)
})

test('confirm an email link, enforce password length and matching, then return to login', async ({ page }) => {
  await page.goto('/auth/reset-password#token=' + validToken)
  await expect(page.getByText(address, { exact: false })).toBeVisible()
  const password = page.getByPlaceholder('סיסמה חדשה')
  const confirm = page.getByPlaceholder('אישור סיסמה')
  await password.fill('short')
  await confirm.fill('short')
  await page.getByRole('button', { name: 'אפס סיסמה' }).click()
  await expect(password).toBeFocused()
  await password.fill('my new passphrase')
  await confirm.fill('another passphrase')
  await page.getByRole('button', { name: 'אפס סיסמה' }).click()
  await expect(page.getByText('הסיסמאות אינן תואמות')).toBeVisible()
  await confirm.fill('my new passphrase')
  await page.getByRole('button', { name: 'אפס סיסמה' }).click()
  await expect(page.getByText('הסיסמה עודכנה בהצלחה!')).toBeVisible()
  await page.waitForURL(url => url.pathname === '/')
})

test('missing, expired, and superseded links cannot open the password form', async ({ page }) => {
  for (const suffix of ['', '#token=' + invalidToken]) {
    await page.goto('/auth/reset-password' + suffix)
    await page.reload()
    await expect(page.getByText('קישור לא תקין', { exact: true })).toBeVisible()
    await expect(page.getByPlaceholder('סיסמה חדשה')).toHaveCount(0)
  }
})
