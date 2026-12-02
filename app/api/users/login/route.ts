import { NextRequest, NextResponse } from 'next/server';
import { getUsersService } from '@/lib/users';
import { currentUserRole } from '@/lib/admin-auth';
import {
  createSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from '@/lib/session-auth';

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'נא להזין כתובת אימייל' },
        { status: 400 }
      );
    }

    if (!password || typeof password !== 'string') {
      return NextResponse.json(
        { error: 'נא להזין סיסמה' },
        { status: 400 }
      );
    }

    const usersService = await getUsersService();
    const user = await usersService.authenticate(email, password);
    if (!user) {
      return NextResponse.json({ error: 'פרטי ההתחברות שגויים. לכניסה ראשונה יש לבקש קישור לבחירת סיסמה.' }, { status: 401 });
    }

    // Return user info (excluding sensitive data like password)
    // Use the user's id field if available, otherwise use _id
    const userId = user.id || user._id?.toString() || email;
    const userName = user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || email;
    const normalizedEmail = user.email.toLowerCase().trim();
    const resolvedRole = currentUserRole(user);
    const sessionToken = await createSessionToken({
      userId,
      email: normalizedEmail,
      role: resolvedRole,
      credentialVersion: user.credentialVersion ?? 0,
    });

    const response = NextResponse.json({
      success: true,
      id: userId,
      email: user.email,
      name: userName,
      firstName: user.firstName,
      lastName: user.lastName,
      semester: user.semester,
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions());
    response.cookies.set('michael-user', '', {
      ...getSessionCookieOptions(),
      maxAge: 0,
    });
    response.cookies.set('michael-role', '', {
      ...getSessionCookieOptions(),
      maxAge: 0,
    });

    return response;
  } catch (error: any) {
    console.error('Error during login');
    return NextResponse.json(
      { error: 'שגיאה בהתחברות' },
      { status: 500 }
    );
  }
}
