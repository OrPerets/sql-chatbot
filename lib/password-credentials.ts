import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const cost = { N: 1 << 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
export const SETUP_LINK_LIFETIME_MS = 60 * 60 * 1000
export const INVALID_LINK = 'הקישור אינו תקף או שפג תוקפו.'
export const PASSWORD_REQUIREMENTS = 'יש לבחור סיסמה אישית באורך 12 עד 256 תווים.'

export function isSharedPassword(value: string) {
  return ['shenkar', 'default123'].includes(value.trim().toLowerCase())
}

export function isValidNewPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 12 && value.length <= 256 && !isSharedPassword(value) && value.trim().length > 0
}

export function isAccountEmail(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length <= 254 &&
    /^[^\s@<>,;:"()\\[\]]+@[^\s@<>,;:"()\\[\]]+\.[^\s@<>,;:"()\\[\]]+$/u.test(value.trim())
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, cost, (error, key) => error ? reject(error) : resolve(key))
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await derive(password, salt)
  return ['scrypt-v1', salt.toString('hex'), key.toString('hex')].join('$')
}

export async function verifyPassword(password: string, encoded: string) {
  if (!/^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(encoded)) return false
  const [, salt, key] = encoded.split('$')
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'))
}

export function digestToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function sameLegacyPassword(value: string, stored: string) {
  return timingSafeEqual(Buffer.from(digestToken(value), 'hex'), Buffer.from(digestToken(stored), 'hex'))
}

export function newSetupToken() {
  return randomBytes(32).toString('hex')
}

export function toPublicUser<T extends Record<string, any>>(user: T) {
  const { password, passwordHash, passwordSetup, passwordLinkRequests, credentialVersion, accountEmailKey, ...profile } = user
  return profile
}
