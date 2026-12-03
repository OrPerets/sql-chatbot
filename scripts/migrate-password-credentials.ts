import type { Db } from 'mongodb'
import { COLLECTIONS, connectToDatabase } from '../lib/database'
import { hashPassword, isSharedPassword } from '../lib/password-credentials'

export async function migratePasswordCredentials(db: Db, apply = false) {
  const users = db.collection(COLLECTIONS.USERS)
  const counts = { personal: 0, setupRequired: 0, stalePlaintext: 0, changed: 0, concurrentlyChanged: 0, legacyTokens: 0 }
  const cursor = users.find({ password: { $exists: true } }, { projection: { password: 1, passwordHash: 1 } })
  for await (const user of cursor) {
    const hasHash = typeof user.passwordHash === 'string' && !!user.passwordHash
    const personal = typeof user.password === 'string' && !!user.password.trim() && !isSharedPassword(user.password)
    if (hasHash) counts.stalePlaintext++
    else if (personal) counts.personal++
    else counts.setupRequired++
    if (!apply) continue

    const update = hasHash ? { $unset: { password: '' } } : personal
      ? { $unset: { password: '' }, $set: { passwordHash: await hashPassword(user.password), isFirst: false } }
      : { $unset: { password: '' }, $set: { isFirst: true }, $inc: { credentialVersion: 1 } }
    const result = await users.updateOne({
      _id: user._id, password: user.password,
      passwordHash: user.passwordHash === undefined ? { $exists: false } : user.passwordHash,
    }, update)
    if (result.modifiedCount) counts.changed++
    else counts.concurrentlyChanged++
  }
  const tokens = db.collection(COLLECTIONS.PASSWORD_RESET_TOKENS)
  const oldTokens = { token: { $exists: true } }
  if (apply) {
    counts.legacyTokens = (await tokens.deleteMany(oldTokens)).deletedCount
    await users.createIndex({ 'passwordSetup.digest': 1 }, { sparse: true, unique: true })
    await users.createIndex({ accountEmailKey: 1 }, { sparse: true, unique: true })
  } else counts.legacyTokens = await tokens.countDocuments(oldTokens)
  return counts
}

if (require.main === module) {
  void (async () => {
    if (!process.env.DB_NAME || !process.env.MONGODB_URI) throw new Error('Set MONGODB_URI and DB_NAME explicitly.')
    const args = process.argv.slice(2)
    if (args.some(arg => arg !== '--apply')) throw new Error('Usage: migrate-password-credentials.ts [--apply]')
    const { db, client } = await connectToDatabase()
    try {
      const apply = args.includes('--apply')
      console.log(apply ? 'Applied' : 'Dry run', await migratePasswordCredentials(db, apply))
    } finally { await client.close() }
  })().catch(() => { console.error('Credential migration did not complete. Verify configuration and indexes, then rerun.'); process.exitCode = 1 })
}
