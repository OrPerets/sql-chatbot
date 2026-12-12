/** @jest-environment node */
import { POST } from '@/app/api/auth/reset-password/route'
import { applyPasswordResetToken } from '@/lib/users'
jest.mock('@/app/utils/email-service', () => ({ sendEmail: jest.fn().mockResolvedValue(true) }))
jest.mock('@/lib/account-request-guard', () => ({ guardAccountRequest: jest.fn().mockResolvedValue(null) }))
jest.mock('@/lib/users', () => ({ applyPasswordResetToken: jest.fn() }))
const submit = (password: string, confirm = password) => POST(new Request('http://localhost/reset', {
  method: 'POST', body: JSON.stringify({ token: 'synthetic', newPassword: password, confirmPassword: confirm }),
}))
test('rejects mismatches, shared and invalid-length passwords', async () => {
  for (const weak of ['shenkar', 'default123', 'short', ' '.repeat(20), 'a'.repeat(257)]) expect((await submit(weak)).status).toBe(400)
  expect((await submit('a personal password','mismatch')).status).toBe(400)
  expect(applyPasswordResetToken).not.toHaveBeenCalled()
})
test('reports conditional consumption outcomes without exposing secrets', async () => {
  jest.mocked(applyPasswordResetToken).mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false, error: 'Expired' })
  expect(await (await submit('a personal password')).json()).toEqual({ success: true })
  expect((await submit('a personal password')).status).toBe(400)
})
