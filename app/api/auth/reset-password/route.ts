import { guardAccountRequest } from '@/lib/account-request-guard'
import { NextResponse } from 'next/server'
import { sendEmail } from '@/app/utils/email-service'
import { applyPasswordResetToken } from '@/lib/users'
import { isValidNewPassword, PASSWORD_REQUIREMENTS } from '@/lib/password-credentials'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!isValidNewPassword(body?.newPassword)) return NextResponse.json({ error: PASSWORD_REQUIREMENTS }, { status: 400 })
  if (body.newPassword !== body.confirmPassword) return NextResponse.json({ error: 'הסיסמאות אינן תואמות' }, { status: 400 })
  try {
    const limited = await guardAccountRequest(request, 'redeem')
    if (limited) return limited
    const result = await applyPasswordResetToken(body.token, body.newPassword)
    if (!result.success) return NextResponse.json({ success: false, error: result.error }, { status: 400 })
    if (result.email) {
      await sendEmail({ to: result.email.trim(), subject: 'הסיסמה שלך ל־Michael עודכנה',
        text: 'סיסמתך עודכנה בהצלחה. אם לא ביצעת את השינוי, יש לפנות לצוות ההוראה.' }).catch(() => false)
    }
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'שגיאה בעדכון הסיסמה' }, { status: 500 })
  }
}
