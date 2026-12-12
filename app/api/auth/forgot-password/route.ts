import { guardAccountRequest } from '@/lib/account-request-guard'
import { NextResponse } from 'next/server'
import { sendAccountSetupLink } from '@/lib/account-setup-email'
import { isAccountEmail } from '@/lib/password-credentials'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!isAccountEmail(body?.email)) {
    return NextResponse.json({ error: 'נא להזין כתובת אימייל תקינה.' }, { status: 400 })
  }
  try {
    const limited = await guardAccountRequest(request, 'setup')
    if (limited) return limited
    await sendAccountSetupLink(body.email)
  } catch {
    // Suppress account-specific delivery outcomes in this public endpoint.
    console.error('Account setup email request could not be fulfilled')
  }
  return NextResponse.json({ success: true, message: 'אם קיים חשבון לכתובת זו, יישלח קישור לבחירת סיסמה.' })
}
