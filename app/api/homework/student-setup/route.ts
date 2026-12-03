import { guardAccountRequest } from '@/lib/account-request-guard'
import { NextResponse } from 'next/server'
import { sendAccountSetupLink } from '@/lib/account-setup-email'
import { isAccountEmail } from '@/lib/password-credentials'
import { createUser } from '@/lib/users'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!isAccountEmail(body?.email)) return NextResponse.json({ error: 'נא להזין כתובת אימייל תקינה.' }, { status: 400 })
  const email = body.email.trim().toLowerCase()
  try {
    const limited = await guardAccountRequest(request, 'setup')
    if (limited) return limited
    const [firstName, ...rest] = email.split('@')[0].split(/[._-]+/).filter(Boolean)
    await createUser({ email, firstName: firstName || 'Student', lastName: rest.join(' ') || 'User' })
    await sendAccountSetupLink(email)
  } catch {
    console.error('Homework account setup request could not be fulfilled')
  }
  return NextResponse.json({ success: true, message: 'בדקו את האימייל לקבלת קישור לבחירת סיסמה.' })
}
