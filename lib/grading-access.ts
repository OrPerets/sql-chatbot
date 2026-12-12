import { AdminAuthError, currentUserRole, requireInstructorOrAdmin } from "@/lib/admin-auth";
import { resolveAuthenticatedSession } from "@/lib/session-auth";

export async function gradingAccessError(request: Request): Promise<Response | null> {
  try {
    await requireInstructorOrAdmin(request);
    return null;
  } catch (error) {
    if (error instanceof AdminAuthError) {
      return Response.json({ error: "Forbidden" }, { status: error.status });
    }
    console.error("Could not verify grading access", error);
    return Response.json({ error: "Could not verify grading access" }, { status: 500 });
  }
}

interface SubmissionAccess {
  email: string | null;
  userId: string;
  studentIds: string[];
  staff: boolean;
}

export async function getSubmissionAccess(request: Request): Promise<SubmissionAccess | Response> {
  const identity = await resolveAuthenticatedSession(request, "homework.submission");
  if (!identity) return Response.json({ error: "Authentication required" }, { status: 401 });
  const { user, userId } = identity;
  const studentIds = [...new Set([userId, user.id, user._id?.toString(), user.email, user.email?.toLowerCase()]
    .filter((value): value is string => Boolean(value)))];
  return { userId, studentIds, email: user.email ?? null, staff: currentUserRole(user) !== "student" };
}

export function authorizedStudentId(access: SubmissionAccess, requested: unknown): string | null {
  if (requested === null || requested === undefined) return access.userId;
  if (typeof requested !== "string" || !requested.trim()) return null;
  const id = requested.trim();
  if (access.staff || access.studentIds.includes(id)) return id;
  return id.includes("@") ? access.studentIds.find(alias => alias.toLowerCase() === id.toLowerCase()) ?? null : null;
}

export function studentAccessDenied(): Response {
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

export async function submissionStudentId(request: Request, requested: unknown): Promise<string | Response> {
  const access = await getSubmissionAccess(request);
  if (access instanceof Response) return access;
  return authorizedStudentId(access, requested) ?? studentAccessDenied();
}
