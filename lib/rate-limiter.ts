import { connectToDatabase, executeWithRetry, COLLECTIONS } from './database'

export interface RateLimitConfig {
  windowMs: number // Time window in milliseconds
  maxRequests: number // Maximum requests per window
  keyGenerator?: (request: any) => string // Custom key generator
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetTime: Date
  retryAfter?: number // Seconds to wait before retry
}

export class RateLimiter {
  private config: RateLimitConfig

  constructor(config: RateLimitConfig) {
    this.config = config
  }

  async checkLimit(identifier: string): Promise<RateLimitResult> {
    return executeWithRetry(async (db) => {
      const now = new Date()
      const windowStart = new Date(now.getTime() - this.config.windowMs)
      
      // Get current request count for this identifier
      const currentCount = await db.collection('rate_limits').countDocuments({
        identifier,
        timestamp: { $gte: windowStart }
      })

      const remaining = Math.max(0, this.config.maxRequests - currentCount)
      const allowed = currentCount < this.config.maxRequests

      if (allowed) {
        // Record this request
        await db.collection('rate_limits').insertOne({
          identifier,
          timestamp: now,
          expiresAt: new Date(now.getTime() + this.config.windowMs)
        })
      }

      // Find the oldest request to calculate reset time
      const oldestRequest = await db.collection('rate_limits').findOne(
        { identifier, timestamp: { $gte: windowStart } },
        { sort: { timestamp: 1 } }
      )

      const resetTime = oldestRequest 
        ? new Date(oldestRequest.timestamp.getTime() + this.config.windowMs)
        : new Date(now.getTime() + this.config.windowMs)

      const retryAfter = allowed ? undefined : Math.ceil((resetTime.getTime() - now.getTime()) / 1000)

      return {
        allowed,
        remaining,
        resetTime,
        retryAfter
      }
    })
  }

  async cleanup(): Promise<void> {
    return executeWithRetry(async (db) => {
      const now = new Date()
      await db.collection('rate_limits').deleteMany({
        expiresAt: { $lt: now }
      })
    })
  }
}

// Pre-configured rate limiters for different use cases
export const passwordResetRateLimiter = new RateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 3 // 3 password reset requests per hour
})

export const loginRateLimiter = new RateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5 // 5 login attempts per 15 minutes
})

export const apiRateLimiter = new RateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 100 // 100 API requests per 15 minutes
})

// IP-based rate limiter for additional security
export class IPRateLimiter {
  private config: RateLimitConfig

  constructor(config: RateLimitConfig) {
    this.config = config
  }

  async checkIPLimit(ip: string, endpoint: string): Promise<RateLimitResult> {
    const identifier = `${ip}:${endpoint}`
    return executeWithRetry(async (db) => {
      const now = new Date()
      const windowStart = new Date(now.getTime() - this.config.windowMs)
      
      const limits = db.collection<{ _id: string; timestamps: Date[]; expiresAt: Date }>('ip_rate_limits')
      const expiry = new Date(now.getTime() + this.config.windowMs)
      try {
        const updated = await limits.findOneAndUpdate(
          { _id: identifier, $or: [
            { [`timestamps.${this.config.maxRequests - 1}`]: { $exists: false } },
            { 'timestamps.0': { $lte: windowStart } },
          ] },
          { $push: { timestamps: { $each: [now], $slice: -this.config.maxRequests } },
            $set: { expiresAt: expiry } },
          { upsert: true, returnDocument: 'after' },
        )
        const current = updated?.timestamps.filter(date => date > windowStart) ?? [now]
        return { allowed: true, remaining: Math.max(0, this.config.maxRequests - current.length),
          resetTime: new Date(current[0].getTime() + this.config.windowMs) }
      } catch (error) {
        // The existing bucket failed the time-window filter, so the upsert hits its unique _id.
        if ((error as { code?: number }).code !== 11000) throw error
        const current = await limits.findOne({ _id: identifier })
        const resetTime = new Date((current?.timestamps[0]?.getTime() ?? now.getTime()) + this.config.windowMs)
        return { allowed: false, remaining: 0, resetTime, retryAfter: Math.max(1, Math.ceil((resetTime.getTime() - now.getTime()) / 1000)) }
      }
    })
  }

  async cleanup(): Promise<void> {
    return executeWithRetry(async (db) => {
      const now = new Date()
      await db.collection('ip_rate_limits').deleteMany({
        expiresAt: { $lt: now }
      })
    })
  }
}

export const ipPasswordResetRateLimiter = new IPRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 5 // 5 password reset attempts per IP per hour
})

// Utility function to get client IP from request
export function getClientIP(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  const realIP = request.headers.get('x-real-ip')
  const cfConnectingIP = request.headers.get('cf-connecting-ip')
  
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  
  if (realIP) {
    return realIP
  }
  
  if (cfConnectingIP) {
    return cfConnectingIP
  }
  
  return 'unknown'
}
