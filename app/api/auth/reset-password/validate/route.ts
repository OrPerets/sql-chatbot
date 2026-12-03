import { NextResponse } from 'next/server'
import { validatePasswordResetToken } from '@/lib/users'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  try {
    const validation = await validatePasswordResetToken(body?.token)
    return NextResponse.json(validation, { status: validation.valid ? 200 : 400, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ valid: false }, { status: 500 })
  }
}
