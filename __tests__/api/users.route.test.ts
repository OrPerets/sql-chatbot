/**
 * @jest-environment node
 */

import { NextRequest } from 'next/server';
import { AdminAuthError } from '@/lib/admin-auth';
import { GET, POST } from '@/app/api/users/route';

const mockGetAllUsers = jest.fn();
const mockCreateUser = jest.fn();
const mockSendLink = jest.fn();
jest.mock('@/lib/account-setup-email', () => ({ sendAccountSetupLink: (...args: unknown[]) => mockSendLink(...args) }));
const mockRequireAdmin = jest.fn();

jest.mock('@/lib/users', () => ({
  getAllUsers: (...args: unknown[]) => mockGetAllUsers(...args),
  createUser: (...args: unknown[]) => mockCreateUser(...args),
}));

jest.mock('@/lib/admin-auth', () => {
  class AdminAuthError extends Error {}
  return {
    AdminAuthError,
    requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
  };
});

function request(url: string, options: RequestInit = {}) {
  return new NextRequest(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });
}

describe('/api/users', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockRejectedValue(new AdminAuthError('Forbidden'));
  });

  it('blocks anonymous user listing', async () => {
    const response = await GET(request('http://localhost:3000/api/users'));

    expect(response.status).toBe(403);
    expect(mockGetAllUsers).not.toHaveBeenCalled();
  });

  it('sanitizes admin user listing', async () => {
    mockGetAllUsers.mockResolvedValue([
      { email: 'student@example.com', password: 'secret', passwordHash: 'encoded', passwordSetup: { digest: 'example' }, firstName: 'Student' },
    ]);
    mockRequireAdmin.mockResolvedValue({ email: 'orperets11@gmail.com' });

    const response = await GET(request('http://localhost:3000/api/users'));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual([{ email: 'student@example.com', firstName: 'Student' }]);
    expect(mockGetAllUsers).toHaveBeenCalledWith({ academicPeriod: null });
  });

  it('passes academic period filters to admin user listing', async () => {
    mockGetAllUsers.mockResolvedValue([
      { email: 'student@example.com', password: 'secret', firstName: 'Student', year: 2026, semester: 2 },
    ]);
    mockRequireAdmin.mockResolvedValue({ email: 'orperets11@gmail.com' });

    const response = await GET(request('http://localhost:3000/api/users?year=2026&semester=2'));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual([{ email: 'student@example.com', firstName: 'Student', year: 2026, semester: 2 }]);
    expect(mockGetAllUsers).toHaveBeenCalledWith({ academicPeriod: { year: 2026, semester: 2 } });
  });

  it('passes academic period fields when an admin creates a user', async () => {
    mockRequireAdmin.mockResolvedValue({ email: 'orperets11@gmail.com' });
    mockCreateUser.mockResolvedValue({ success: true, insertedId: 'new-id' });

    const response = await POST(
      request('http://localhost:3000/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email: 'student@example.com',
          firstName: 'Student',
          lastName: 'User',
          year: 2026,
          semester: 2,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mockCreateUser).toHaveBeenCalledWith(expect.objectContaining({
      email: 'student@example.com',
      year: 2026,
      semester: 2,
    }));
  });

  it('requires email proof for first login and rejects unauthenticated shared-password updates', async () => {
    const response = await POST(request('http://localhost:3000/api/users', {
      method: 'POST', body: JSON.stringify({ email: 'student@example.com', currentPassword: 'shenkar', password: 'new-password' }),
    }));
    expect(response.status).toBe(403);
    expect(mockSendLink).not.toHaveBeenCalled();
  });

  it('sends individual links for authorized admin bulk requests and reports partial delivery', async () => {
    mockRequireAdmin.mockResolvedValue({});
    mockSendLink.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const response = await POST(request('http://localhost/api/users', { method: 'POST', body: JSON.stringify({
      emails: ['a@example.edu', 'B@example.edu', 'a@example.edu'], action: 'send_setup_link',
    }) }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ sent: 1, requested: 2 });
  });
});
