/** @jest-environment node */
import { guardAccountRequest } from '@/lib/account-request-guard'
import { ipPasswordResetRateLimiter } from '@/lib/rate-limiter'
import { getSecurityService } from '@/lib/security'
jest.mock('@/lib/rate-limiter', () => ({ getClientIP: () => '127.0.0.1', ipPasswordResetRateLimiter: { checkIPLimit: jest.fn() } }))
jest.mock('@/lib/security', () => ({ getSecurityService: jest.fn() }))
test('blocks over-quota IPs and audits without logging request headers, tokens or passwords', async () => {
  const logSecurityEvent = jest.fn()
  jest.mocked(getSecurityService).mockResolvedValue({ logSecurityEvent } as any)
  jest.mocked(ipPasswordResetRateLimiter.checkIPLimit).mockResolvedValue({ allowed: false, retryAfter: 48 } as any)
  const req = new Request('http://localhost/reset?token=secret', { method: 'POST', headers: { cookie: 'private' }, body: 'a secret' })
  const result = await guardAccountRequest(req, 'redeem')
  expect(result?.status).toBe(429)
  expect(result?.headers.get('Retry-After')).toBe('48')
  expect(logSecurityEvent.mock.calls[0][0]).toEqual({ ip: '127.0.0.1', type: 'rate_limit_exceeded', severity: 'medium', details: { operation: 'redeem', allowed: false } })
})
