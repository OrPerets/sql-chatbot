/** @jest-environment node */
import { POST } from '@/app/api/auth/reset-password/validate/route'
import { validatePasswordResetToken } from '@/lib/users'
jest.mock('@/lib/users', () => ({ validatePasswordResetToken: jest.fn() }))
test('validates a link sent in the request body and prohibits caching', async () => {
  const request = () => new Request('http://localhost/validate', { method: 'POST', body: JSON.stringify({ token: 'synthetic' }) })
  jest.mocked(validatePasswordResetToken).mockResolvedValueOnce({ valid: true, email: 'student@example.edu' }).mockResolvedValueOnce({ valid: false })
  const response = await POST(request())
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(validatePasswordResetToken).toHaveBeenCalledWith('synthetic')
  expect((await POST(request())).status).toBe(400)
})
