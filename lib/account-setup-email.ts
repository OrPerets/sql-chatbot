import { sendEmail } from '@/app/utils/email-service'
import { createPasswordResetToken } from './users'

export async function sendAccountSetupLink(email: string): Promise<boolean> {
  const configured = process.env.NEXT_PUBLIC_BASE_URL || (process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : '')
  const url = new URL('/auth/reset-password', configured)
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error('A public HTTPS application URL is required for account links')
  }
  const issued = await createPasswordResetToken(email)
  if (!issued) return false
  url.hash = new URLSearchParams({ token: issued.token }).toString()
  const delivered = await sendEmail({
    to: issued.email,
    subject: 'בחירת סיסמה אישית ל־Michael',
    text: 'להגדרת סיסמה אישית במערכת Michael פתחו את הקישור הבא. תוקפו שעה והוא מיועד לשימוש חד־פעמי. אם לא ביקשתם לשנות סיסמה, אפשר להתעלם.\n\n' + url.href,
  })
  if (!delivered) throw new Error('Account email delivery failed')
  return true
}
