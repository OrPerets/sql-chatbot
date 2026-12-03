import { NextResponse } from 'next/server'
import { getClientIP, ipPasswordResetRateLimiter } from './rate-limiter'
import { getSecurityService } from './security'

export async function guardAccountRequest(request: Request, operation: 'setup' | 'redeem') {
  const ip = getClientIP(request)
  const quota = await ipPasswordResetRateLimiter.checkIPLimit(ip, operation)
  try {
    const security = await getSecurityService()
    await security.logSecurityEvent({ type: quota.allowed ? 'password_reset' : 'rate_limit_exceeded',
      ip, severity: quota.allowed ? 'low' : 'medium', details: { operation, allowed: quota.allowed } })
  } catch {
    console.warn('Account request audit unavailable')
  }
  return quota.allowed ? null : NextResponse.json({ error: 'נשלחו בקשות רבות. נסו שוב מאוחר יותר.' }, {
    status: 429, headers: { 'Retry-After': String(quota.retryAfter ?? 60) },
  })
}
