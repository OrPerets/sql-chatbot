import { Db } from 'mongodb'
import { connectToDatabase, executeWithRetry, COLLECTIONS } from './database'
import { digestToken, hashPassword, INVALID_LINK, isAccountEmail, isSharedPassword, isValidNewPassword, newSetupToken, PASSWORD_REQUIREMENTS, sameLegacyPassword, SETUP_LINK_LIFETIME_MS, verifyPassword } from './password-credentials'
import { resolveLearnerIdentityFromDb } from '@/lib/learner-identity'
import {
  buildAcademicPeriodUserQuery,
  normalizeAcademicPeriodInput,
  type AcademicPeriod,
} from '@/lib/academic-period'

export interface UserModel {
  _id?: any
  id?: string
  email: string
  name?: string
  firstName?: string
  lastName?: string
  studentIdNumber?: string // Israeli ID number (ת.ז)
  password?: string // legacy; removed on migration or first successful personal-password login
  passwordHash?: string
  credentialVersion?: number
  passwordSetup?: { digest: string; expiresAt: Date }
  passwordLinkRequests?: Date[]
  role?: string
  year?: number
  semester?: number | string | null
  [key: string]: any
}

export interface CreateUserInput {
  email: string
  firstName: string
  lastName: string
  year?: number
  semester?: number | string
}

export interface UpdateUserInput {
  firstName?: string
  lastName?: string
  email?: string
  year?: number
  semester?: number | string
}

function getUserPeriodFields(input: Pick<UpdateUserInput, 'year' | 'semester'>) {
  if (typeof input.semester === 'string') {
    const semester = input.semester.trim()
    if (input.year === undefined || !/^\d+$/.test(semester)) {
      return { semester: semester || null }
    }
  }
  return normalizeAcademicPeriodInput(input)
}

export class UsersService {
  private db: Db

  constructor(db: Db) {
    this.db = db
  }

  async getAllUsers(options: { academicPeriod?: AcademicPeriod | null } = {}): Promise<UserModel[]> {
    return executeWithRetry(async (db) => {
      const query = buildAcademicPeriodUserQuery(options.academicPeriod)
      const users = await db.collection<UserModel>(COLLECTIONS.USERS).find(query as any, {
        projection: { password: 0, passwordHash: 0, passwordSetup: 0, passwordLinkRequests: 0, credentialVersion: 0, accountEmailKey: 0 },
      }).toArray()
      return users
    })
  }

  async createUser(userData: CreateUserInput): Promise<{ success: boolean; insertedId?: any; error?: string }> {
    if (!isAccountEmail(userData.email)) return { success: false, error: 'Invalid email' }
    const email = userData.email.trim().toLowerCase()
    if (await this.getUserByEmail(email)) return { success: false, error: 'User with this email already exists' }
    return executeWithRetry(async (db) => {
      const users = db.collection<UserModel>(COLLECTIONS.USERS)
      await users.createIndex({ accountEmailKey: 1 }, { unique: true, sparse: true })
      const period = getUserPeriodFields(userData)
      const newUser = {
        email, accountEmailKey: email,
        firstName: userData.firstName,
        lastName: userData.lastName,
        isFirst: true,
        name: `${userData.firstName} ${userData.lastName}`, // Combine for compatibility
        ...(period?.semester != null ? period : {}),
      }

      const result = await users.updateOne(
        { accountEmailKey: email }, { $setOnInsert: newUser }, { upsert: true },
      )
      return result.upsertedCount ? { success: true, insertedId: result.upsertedId } : { success: false, error: 'User with this email already exists' }
    })
  }

  async authenticate(email: string, password: string): Promise<UserModel | null> {
    if (!isAccountEmail(email) || !password || isSharedPassword(password)) return null
    const user = await this.getUserByEmail(email)
    if (!user) return null
    if (user.passwordHash) return await verifyPassword(password, user.passwordHash) ? user : null
    if (typeof user.password !== 'string' || !sameLegacyPassword(password, user.password)) return null

    const passwordHash = await hashPassword(password)
    const changed = await this.db.collection<UserModel>(COLLECTIONS.USERS).updateOne(
      { _id: user._id, password: user.password, passwordHash: { $exists: false } },
      { $set: { passwordHash, isFirst: false }, $unset: { password: '' } },
    )
    if (!changed.modifiedCount) {
      const current = await this.getUserByEmail(email)
      return current?.passwordHash && await verifyPassword(password, current.passwordHash) ? current : null
    }
    return user
  }

  async updateUser(email: string, userData: UpdateUserInput): Promise<{ success: boolean; modifiedCount: number; error?: string }> {
    if (userData.email !== undefined) {
      if (!isAccountEmail(userData.email)) return { success: false, modifiedCount: 0, error: 'Invalid email' }
      userData = { ...userData, email: userData.email.trim().toLowerCase() }
    }
    return executeWithRetry(async (db) => {
      // Check if user exists
      const existingUser = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({ email })
      if (!existingUser) {
        return { success: false, modifiedCount: 0, error: 'User not found' }
      }

      // If email is being changed, check if new email already exists
      if (userData.email && userData.email !== email) {
        const emailExists = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({ email: userData.email })
        if (emailExists) {
          return { success: false, modifiedCount: 0, error: 'Email already exists' }
        }
      }

      // Build update object
      const updateData: any = {}
      if (userData.firstName !== undefined) {
        updateData.firstName = userData.firstName
      }
      if (userData.lastName !== undefined) {
        updateData.lastName = userData.lastName
      }
      if (userData.email !== undefined && userData.email !== email) {
        updateData.email = userData.email
        updateData.accountEmailKey = updateData.email
      }
      Object.assign(updateData, getUserPeriodFields(userData))

      // Update name field if firstName or lastName changed
      if (userData.firstName !== undefined || userData.lastName !== undefined) {
        const firstName = userData.firstName !== undefined ? userData.firstName : existingUser.firstName
        const lastName = userData.lastName !== undefined ? userData.lastName : existingUser.lastName
        updateData.name = `${firstName} ${lastName}`
      }

      const result = await db
        .collection<UserModel>(COLLECTIONS.USERS)
        .updateOne({ email }, userData.email && userData.email !== email
          ? { $set: updateData, $unset: { passwordSetup: '' }, $inc: { credentialVersion: 1 } }
          : { $set: updateData })
      
      return { success: true, modifiedCount: result.modifiedCount ?? 0 }
    })
  }

  async getUserByEmail(email: string): Promise<UserModel | null> {
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) return null
    return executeWithRetry(async (db) => {
      const users = db.collection<UserModel>(COLLECTIONS.USERS)
      const user = await users.findOne({ email: normalizedEmail })
      if (user) return user
      const escaped = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return users.findOne({ email: new RegExp('^\\s*' + escaped + '\\s*$', 'i') })
    })
  }

  /**
   * Find user by ID (ObjectId or string) or email
   * Useful for looking up users when studentId might be either format
   */
  async findUserByIdOrEmail(identifier: string): Promise<UserModel | null> {
    return executeWithRetry(async (db) => {
      const { ObjectId } = await import('mongodb')
      
      // If identifier looks like an email, try email first
      if (identifier.includes('@')) {
        const user = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({ email: identifier })
        if (user) return user
      }
      
      // Try by ObjectId if it's a valid ObjectId
      if (ObjectId.isValid(identifier)) {
        const user = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({
          $or: [
            { _id: new ObjectId(identifier) },
            { id: identifier }
          ]
        } as any)
        if (user) return user
      }
      
      // Try by email (in case identifier doesn't contain @ but is an email)
      const user = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({ email: identifier })
      if (user) return user
      
      // Try by id field
      const userById = await db.collection<UserModel>(COLLECTIONS.USERS).findOne({ id: identifier })
      return userById || null
    })
  }

  async resolveCanonicalUserId(identifier: string): Promise<string | null> {
    return executeWithRetry(async (db) => {
      const identity = await resolveLearnerIdentityFromDb(db, identifier, 'users.resolveCanonicalUserId')
      return identity.canonicalId ?? null
    })
  }

  async getCoinsBalance(email: string): Promise<any[]> {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
    if (!normalizedEmail) return []
    return executeWithRetry(async (db) => {
      const docs = await db.collection(COLLECTIONS.COINS).find({ user: normalizedEmail }).toArray()
      return docs
    })
  }

  async setCoinsBalance(email: string, currentBalance: number): Promise<{ upsertedId?: any; modifiedCount?: number }>{
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
    const coins = typeof currentBalance === 'number' && Number.isFinite(currentBalance)
      ? Math.max(0, Math.trunc(currentBalance))
      : 0
    if (!normalizedEmail) {
      throw new Error('email is required')
    }

    return executeWithRetry(async (db) => {
      const result = await db
        .collection(COLLECTIONS.COINS)
        .updateOne({ user: normalizedEmail }, { $set: { user: normalizedEmail, coins } }, { upsert: true })
      return { upsertedId: (result as any).upsertedId, modifiedCount: (result as any).modifiedCount }
    })
  }

  async createPasswordResetToken(email: string): Promise<{ token: string; email: string } | null> {
    if (!isAccountEmail(email)) return null
    const user = await this.getUserByEmail(email)
    if (!user || !isAccountEmail(user.email)) return null
    const token = newSetupToken()
    const now = new Date()
    const cutoff = new Date(now.getTime() - SETUP_LINK_LIFETIME_MS)
    // Timestamps are sorted by the atomic append and bounded to the last three.
    const result = await this.db.collection<{ email: string; _id: any; passwordSetup?: { digest: string; expiresAt: Date }; passwordLinkRequests?: Date[] }>(COLLECTIONS.USERS).updateOne(
      { _id: user._id, email: user.email,
        $or: [{ 'passwordLinkRequests.2': { $exists: false } }, { 'passwordLinkRequests.0': { $lte: cutoff } }] },
      {
        $set: { passwordSetup: { digest: digestToken(token), expiresAt: new Date(now.getTime() + SETUP_LINK_LIFETIME_MS) } },
        $push: { passwordLinkRequests: { $each: [now], $slice: -3 } },
      },
    )
    return result.modifiedCount ? { token, email: user.email.trim() } : null
  }

  async validatePasswordResetToken(token: string): Promise<{ valid: boolean; email?: string; error?: string }> {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return { valid: false, error: INVALID_LINK }
    const user = await this.db.collection<UserModel>(COLLECTIONS.USERS).findOne({
      'passwordSetup.digest': digestToken(token), 'passwordSetup.expiresAt': { $gt: new Date() },
    }, { projection: { email: 1 } })
    return user ? { valid: true, email: user.email } : { valid: false, error: INVALID_LINK }
  }

  async applyPasswordResetToken(token: string, newPassword: string): Promise<{ success: boolean; email?: string; error?: string }> {
    if (!isValidNewPassword(newPassword)) return { success: false, error: PASSWORD_REQUIREMENTS }
    const validation = await this.validatePasswordResetToken(token)
    if (!validation.valid) return { success: false, error: INVALID_LINK }
    const passwordHash = await hashPassword(newPassword)
    // Both single-use consumption and credential replacement are one document write.
    const updated = await this.db.collection<UserModel>(COLLECTIONS.USERS).updateOne(
      { 'passwordSetup.digest': digestToken(token), 'passwordSetup.expiresAt': { $gt: new Date() } },
      { $set: { passwordHash, isFirst: false }, $unset: { password: '', passwordSetup: '' }, $inc: { credentialVersion: 1 } },
    )
    return updated.modifiedCount === 1 ? { success: true, email: validation.email } : { success: false, error: INVALID_LINK }
  }

}

let usersService: UsersService | null = null

export async function getUsersService(): Promise<UsersService> {
  if (!usersService) {
    const { db } = await connectToDatabase()
    usersService = new UsersService(db)
  }
  return usersService
}

export async function getAllUsers(options: { academicPeriod?: AcademicPeriod | null } = {}) {
  const service = await getUsersService()
  return service.getAllUsers(options)
}

export async function getCoinsBalance(email: string) {
  const service = await getUsersService()
  return service.getCoinsBalance(email)
}

export async function setCoinsBalance(email: string, currentBalance: number) {
  const service = await getUsersService()
  return service.setCoinsBalance(email, currentBalance)
}

export async function createPasswordResetToken(email: string) {
  const service = await getUsersService()
  return service.createPasswordResetToken(email)
}

export async function validatePasswordResetToken(token: string) {
  const service = await getUsersService()
  return service.validatePasswordResetToken(token)
}

export async function applyPasswordResetToken(token: string, newPassword: string) {
  const service = await getUsersService()
  return service.applyPasswordResetToken(token, newPassword)
}

export async function createUser(userData: CreateUserInput) {
  const service = await getUsersService()
  return service.createUser(userData)
}

export async function updateUser(email: string, userData: UpdateUserInput) {
  const service = await getUsersService()
  return service.updateUser(email, userData)
}

export async function getUserByEmail(email: string) {
  const service = await getUsersService()
  return service.getUserByEmail(email)
}

export async function findUserByIdOrEmail(identifier: string) {
  const service = await getUsersService()
  return service.findUserByIdOrEmail(identifier)
}

export async function resolveCanonicalUserId(identifier: string) {
  const service = await getUsersService()
  return service.resolveCanonicalUserId(identifier)
}
