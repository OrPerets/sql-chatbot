/** @jest-environment node */
import { POST } from '@/app/api/auth/forgot-password/route'
import { sendAccountSetupLink } from '@/lib/account-setup-email'
jest.mock('@/lib/account-request-guard', () => ({ guardAccountRequest: jest.fn().mockResolvedValue(null) }))
jest.mock('@/lib/account-setup-email', () => ({ sendAccountSetupLink: jest.fn() }))
const send = jest.mocked(sendAccountSetupLink)
const request = (email: unknown) => new Request('http://localhost/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
test('accepts a single email address', async () => {
  for (const bad of [null, '', 'a@x.io,b@y.io']) expect((await POST(request(bad))).status).toBe(400)
  expect(send).not.toHaveBeenCalled()
})
test('public output is identical for known, missing, throttled and undeliverable accounts', async () => {
  send.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('delivery'))
  const results = []
  for (let i = 0; i < 3; i++) {
    const res = await POST(request('student@example.edu'))
    expect(res.status).toBe(200)
    results.push(await res.json())
  }
  expect(results[1]).toEqual(results[0])
  expect(results[2]).toEqual(results[0])
})
