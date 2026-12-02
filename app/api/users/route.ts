import { NextResponse } from 'next/server'
import { getAllUsers, createUser } from '@/lib/users'
import { AdminAuthError, requireAdmin } from '@/lib/admin-auth'
import { parseAcademicPeriodFromSearchParams } from '@/lib/academic-period'

import { toPublicUser, isAccountEmail } from '@/lib/password-credentials'
import { sendAccountSetupLink } from '@/lib/account-setup-email'

export async function GET(request: Request) {
  try {
    await requireAdmin(request)
    const { searchParams } = new URL(request.url)
    const academicPeriod = parseAcademicPeriodFromSearchParams(searchParams)
    const users = await getAllUsers({ academicPeriod })
    return NextResponse.json(users.map(toPublicUser))
  } catch (error) {
    if (error instanceof AdminAuthError) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    console.error('Error fetching users:', error)
    return NextResponse.json({ error: 'Failed to fetch users' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    await requireAdmin(request)
    if (body.firstName && body.lastName && isAccountEmail(body.email)) {
      const result = await createUser({
        email: body.email,
        firstName: body.firstName,
        lastName: body.lastName,
        year: body.year,
        semester: body.semester,
      })
      if (!result.success) return NextResponse.json({ error: result.error }, { status: 400 })
      try {
        const sent = await sendAccountSetupLink(body.email)
        return NextResponse.json({ success: true, insertedId: result.insertedId, setupEmailSent: sent })
      } catch {
        return NextResponse.json({ success: true, insertedId: result.insertedId, setupEmailSent: false })
      }
    }
    if (body.action !== 'send_setup_link' || !Array.isArray(body.emails) || !body.emails.every(isAccountEmail)) {
      return NextResponse.json({ error: 'Invalid account action' }, { status: 400 })
    }
    let sent = 0
    const emails = new Set<string>(body.emails.map((email: string) => email.trim().toLowerCase()))
    for (const email of emails) {
      if (await sendAccountSetupLink(email).catch(() => false)) sent++
    }
    return NextResponse.json({ success: sent === emails.size, sent, requested: emails.size,
      ...(sent < emails.size ? { error: `נשלחו ${sent} מתוך ${emails.size} קישורים.` } : {}) }, { status: sent === emails.size ? 200 : 409 })
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    return NextResponse.json({ error: 'Failed to process account request' }, { status: 500 })
  }
}
