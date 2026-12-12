/** @jest-environment node */
import { UsersService } from '@/lib/users'
import { digestToken, hashPassword, isAccountEmail, toPublicUser, verifyPassword } from '@/lib/password-credentials'
import { migratePasswordCredentials } from '../../scripts/migrate-password-credentials'
import { executeWithRetry } from '@/lib/database'
import type { Db } from 'mongodb'

jest.mock('@/lib/database', () => ({ executeWithRetry: jest.fn(), COLLECTIONS: { USERS: 'users', PASSWORD_RESET_TOKENS: 'tokens' } }))
const email = 'student@example.edu'
const personal = 'a personal passphrase'
const tokenFilter = (user: any, filter: any) => user.passwordSetup?.digest === filter['passwordSetup.digest'] &&
  user.passwordSetup.expiresAt > filter['passwordSetup.expiresAt'].$gt

function fixture(initial: Record<string, any>) {
  const user = { _id: 'id', email, ...initial } as Record<string, any>
  const collection = {
    findOne: jest.fn(async (filter: any) => {
      if ('passwordSetup.digest' in filter) return tokenFilter(user, filter) ? { email } : null
      return filter.email === email || (filter.email instanceof RegExp && filter.email.test(email)) ? { ...user } : null
    }),
    updateOne: jest.fn(async (filter: any, update: any) => {
      if ('passwordSetup.digest' in filter && !tokenFilter(user, filter)) return { modifiedCount: 0 }
      if (filter.$or && user.passwordLinkRequests?.length >= 3 && user.passwordLinkRequests[0] > filter.$or[1]['passwordLinkRequests.0'].$lte) return { modifiedCount: 0 }
      if ('password' in filter && user.password !== filter.password) return { modifiedCount: 0 }
      Object.assign(user, update.$set)
      for (const key of Object.keys(update.$unset ?? {})) delete user[key]
      if (update.$push) user.passwordLinkRequests = [...(user.passwordLinkRequests ?? []), ...update.$push.passwordLinkRequests.$each].slice(-3)
      if (update.$inc) user.credentialVersion = (user.credentialVersion ?? 0) + 1
      return { modifiedCount: 1 }
    }),
  }
  const db = { collection: () => collection } as unknown as Db
  ;(executeWithRetry as jest.Mock).mockImplementation(fn => fn(db))
  return { user, service: new UsersService(db), collection }
}

test('salts verifiers individually and rejects malformed encodings', async () => {
  const a = await hashPassword(personal)
  const b = await hashPassword(personal)
  expect(b).not.toBe(a)
  expect(await verifyPassword(personal, a)).toBe(true)
  expect(await verifyPassword('wrong', a)).toBe(false)
  expect(await verifyPassword(personal, 'scrypt-v1$bad')).toBe(false)
})

test.each(['shenkar', 'DEFAULT123', ' Shenkar '])('legacy roster password cannot authenticate', async password => {
  const { service } = fixture({ password })
  expect(await service.authenticate(email, password)).toBeNull()
})

test('upgrades a personal legacy password with a conditional write', async () => {
  const { service, user, collection } = fixture({ password: personal })
  expect(await service.authenticate(email, personal)).toBeTruthy()
  expect(user.password).toBeUndefined()
  expect(await verifyPassword(personal, user.passwordHash)).toBe(true)
  expect(collection.updateOne.mock.calls[0][0]).toMatchObject({ _id: 'id', password: personal, passwordHash: { $exists: false } })
  expect(await service.authenticate(email, 'incorrect')).toBeNull()
})

test('only the most recent setup link works and concurrent redemption changes the password once', async () => {
  const { service, user } = fixture({ password: 'shenkar' })
  const old = await service.createPasswordResetToken(email)
  const issued = await service.createPasswordResetToken(email)
  expect(issued?.token).toMatch(/^[a-f0-9]{64}$/)
  expect(user.passwordSetup.digest).toBe(digestToken(issued!.token))
  expect(JSON.stringify(user)).not.toContain(issued!.token)
  expect((await service.validatePasswordResetToken(old!.token)).valid).toBe(false)
  expect((await service.applyPasswordResetToken(issued!.token, 'weak')).success).toBe(false)
  const results = await Promise.all([1, 2].map(() => service.applyPasswordResetToken(issued!.token, personal)))
  expect(results.filter(r => r.success)).toHaveLength(1)
  expect(user).not.toHaveProperty('password')
  expect(user).not.toHaveProperty('passwordSetup')
  expect(user.credentialVersion).toBe(1)
  expect(await verifyPassword(personal, user.passwordHash)).toBe(true)
})

test('expired links cannot be used and issuance limits apply to the account', async () => {
  const { service, user } = fixture({})
  const first = await service.createPasswordResetToken(email)
  user.passwordSetup.expiresAt = new Date(0)
  expect((await service.applyPasswordResetToken(first!.token, personal)).success).toBe(false)
  await service.createPasswordResetToken(email)
  await service.createPasswordResetToken(email)
  expect(await service.createPasswordResetToken(email)).toBeNull()
})

test('public account details exclude all credential metadata and mail accepts one address', () => {
  expect(toPublicUser({ email, password: 'p', passwordHash: 'h', passwordSetup: {}, passwordLinkRequests: [], credentialVersion: 1, accountEmailKey: email })).toEqual({ email })
  expect(isAccountEmail('student+lab@example.edu')).toBe(true)
  expect(isAccountEmail('student@example.edu,copy@example.edu')).toBe(false)
})

test('migration previews without writes and applies conditional changes to each kind of legacy row', async () => {
  const rows = [{ _id: 1, password: 'default123' }, { _id: 2, password: personal }, { _id: 3, password: 'stale', passwordHash: 'already-hashed' }]
  const users = {
    find: () => rows, createIndex: jest.fn(),
    updateOne: jest.fn().mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 0 }).mockResolvedValueOnce({ modifiedCount: 1 }),
  }
  const tokens = { countDocuments: jest.fn().mockResolvedValue(2), deleteMany: jest.fn().mockResolvedValue({ deletedCount: 2 }) }
  const db = { collection: (name: string) => name === 'users' ? users : tokens } as unknown as Db
  expect(await migratePasswordCredentials(db)).toMatchObject({ setupRequired: 1, personal: 1, stalePlaintext: 1, changed: 0, legacyTokens: 2 })
  expect(users.updateOne).not.toHaveBeenCalled()
  expect(tokens.deleteMany).not.toHaveBeenCalled()
  expect(await migratePasswordCredentials(db, true)).toMatchObject({ changed: 2, concurrentlyChanged: 1 })
  const [retired, migrated, stale] = users.updateOne.mock.calls
  expect(retired[1]).toMatchObject({ $unset: { password: '' }, $inc: { credentialVersion: 1 } })
  expect(migrated[0]).toMatchObject({ password: personal, passwordHash: { $exists: false } })
  expect(await verifyPassword(personal, migrated[1].$set.passwordHash)).toBe(true)
  expect(stale[1]).toEqual({ $unset: { password: '' } })
})
