/** @jest-environment node */
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { POST as login } from '@/app/api/users/login/route'
import { POST as homeworkLogin } from '@/app/api/homework/student-login/route'
import { POST as enroll } from '@/app/api/homework/student-setup/route'
import { resolveAuthenticatedSession, SESSION_COOKIE_NAME } from '@/lib/session-auth'
import { getUsersService, createUser } from '@/lib/users'
import { resolveLearnerIdentity } from '@/lib/learner-identity'
import { sendAccountSetupLink } from '@/lib/account-setup-email'

jest.mock('@/lib/users', () => ({ getUsersService: jest.fn(), createUser: jest.fn() }))
jest.mock('@/lib/learner-identity', () => ({ resolveLearnerIdentity: jest.fn() }))
jest.mock('@/lib/account-setup-email', () => ({ sendAccountSetupLink: jest.fn() }))
jest.mock('@/lib/account-request-guard', () => ({ guardAccountRequest: jest.fn().mockResolvedValue(null) }))
const email = 'learner@example.edu'
const request = () => new NextRequest('http://localhost/login', { method: 'POST', body: JSON.stringify({ email, password: 'fixture personal password' }) })
const user = { email, id: 'user-id', passwordHash: 'redacted hash', passwordSetup: {digest:'redacted digest'}, credentialVersion: 2 }
const authenticate = jest.fn()
beforeEach(() => { jest.clearAllMocks(); jest.mocked(getUsersService).mockResolvedValue({ authenticate } as any) })
test.each([login, homeworkLogin])('both entry points issue a session and return public user fields only', async handler => {
  authenticate.mockResolvedValue(user)
  const response = await handler(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ success: true, id: user.id, email, name: email })
  const cookie = response.cookies.get(SESSION_COOKIE_NAME)!.value
  const sessionRequest = new Request('http://localhost/homework', { headers: { cookie: SESSION_COOKIE_NAME + '=' + cookie } })
  jest.mocked(resolveLearnerIdentity).mockResolvedValue({ user, canonicalId: 'user-id' } as any)
  expect((await resolveAuthenticatedSession(sessionRequest, 'test'))?.user).toEqual({ id: 'user-id', email })
  jest.mocked(resolveLearnerIdentity).mockResolvedValue({ user: { ...user, credentialVersion: 3 }, canonicalId: 'user-id' } as any)
  expect(await resolveAuthenticatedSession(sessionRequest, 'test')).toBeNull()
})
test('unknown homework accounts get no session until verified and signed in', async () => {
  authenticate.mockResolvedValue(null)
  const rejected = await homeworkLogin(request())
  expect(rejected.status).toBe(401)
  expect(rejected.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined()
  const pending = await enroll(request())
  expect(pending.status).toBe(200)
  expect(pending.headers.has('Set-Cookie')).toBe(false)
  expect(createUser).toHaveBeenCalledWith(expect.not.objectContaining({ password: expect.anything() }))
  expect(sendAccountSetupLink).toHaveBeenCalledWith(email)
})


test('a signed admin cookie is demoted immediately at the proxy when the stored role changes', async () => {
  authenticate.mockResolvedValue({ ...user, role: 'admin' })
  const auth = await login(request())
  const cookie = auth.cookies.get(SESSION_COOKIE_NAME)!.value
  const headers = { cookie: SESSION_COOKIE_NAME + '=' + cookie }
  jest.mocked(resolveLearnerIdentity).mockResolvedValue({ user: { ...user, role: 'student' }, canonicalId: 'user-id' } as any)
  const denied = await proxy(new NextRequest('http://localhost/api/admin/overview', { headers }))
  expect(denied.status).toBe(403)
  const homework = await proxy(new NextRequest('http://localhost/homework', { headers }))
  expect(homework.headers.get('x-middleware-request-x-michael-authenticated-role')).toBe('student')
})
