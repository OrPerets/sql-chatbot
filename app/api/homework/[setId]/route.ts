import { AdminAuthError, requireInstructorOrAdmin } from "@/lib/admin-auth";
import { validateSavedHomework } from "@/app/homework/builder/components/wizard/validation";
import { getQuestionsByHomeworkSet } from "@/lib/questions";
import { globalKeyedMutex } from "@/lib/mutex";
import { NextResponse } from "next/server";
import {
  getHomeworkSetById,
  updateHomeworkSet,
  deleteHomeworkSet,
  publishHomeworkSet,
} from "@/lib/homework";
import { getHomeworkAvailabilityInfo } from "@/lib/deadline-utils";
import {
  getHomeworkAccessOverride,
  toStrictPersonalAccessWindow,
} from "@/lib/homework-access-overrides";
import { getUsersService } from "@/lib/users";
import type { HomeworkSet } from "@/app/homework/types";
import type { HomeworkPersonalAccessWindow } from "@/lib/deadline-utils";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

function isElevatedRole(role: string | null): boolean {
  return role === "builder" || role === "admin" || role === "instructor";
}

function buildStudentAccessContext(
  homeworkSet: HomeworkSet,
  userEmail: string | null,
  overrideWindow?: HomeworkPersonalAccessWindow | null,
) {
  const availability = getHomeworkAvailabilityInfo(homeworkSet, userEmail, undefined, overrideWindow);

  return {
    published: homeworkSet.published,
    visibility: homeworkSet.visibility,
    entryMode: homeworkSet.entryMode ?? "listed",
    availabilityState: availability.availabilityState,
    availabilityMessage: availability.availabilityMessage,
    accessible: availability.accessible,
    availableFrom: homeworkSet.availableFrom,
    availableUntil: homeworkSet.availableUntil,
  };
}

function logStudentAccessDenied(
  setId: string,
  reason: "not-published" | "archived" | "hidden" | "availability-window",
  context: Record<string, unknown>,
) {
  console.warn("Student access denied for homework set", {
    setId,
    reason,
    ...context,
  });
}

export async function GET(request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const homeworkSet = await getHomeworkSetById(setId);
    if (!homeworkSet) {
      return NextResponse.json({ message: "Homework set not found" }, { status: 404 });
    }

    const url = new URL(request.url);
    const role = url.searchParams.get('role');
    const studentId = url.searchParams.get('studentId');
    const emailParam = url.searchParams.get('email');
    const allowUnavailablePreview = url.searchParams.get('allowUnavailablePreview') === 'true';
    let userEmail: string | null = emailParam?.trim().toLowerCase() || null;

    if (!userEmail && studentId) {
      try {
        const usersService = await getUsersService();
        const user = await usersService.findUserByIdOrEmail(studentId);
        if (user && user.email) {
          userEmail = user.email;
        }
      } catch (error) {
        console.warn('Could not lookup user for availability check:', error);
      }
    }

    const elevated = isElevatedRole(role);
    if (elevated) await requireInstructorOrAdmin(request);
    const accessOverride = await getHomeworkAccessOverride(setId, userEmail);
    const overrideWindow = toStrictPersonalAccessWindow(accessOverride);
    const availability = getHomeworkAvailabilityInfo(homeworkSet, userEmail, undefined, overrideWindow);
    const studentAccess = buildStudentAccessContext(homeworkSet, userEmail, overrideWindow);

    if (!elevated) {
      if (!homeworkSet.published || homeworkSet.visibility === "archived" || homeworkSet.entryMode === "hidden") {
        const reason = !homeworkSet.published
          ? "not-published"
          : homeworkSet.visibility === "archived"
            ? "archived"
            : "hidden";
        logStudentAccessDenied(setId, reason, {
          role,
          studentId,
          userEmail,
          studentAccess,
        });
        return NextResponse.json(
          {
            error: "שיעור הבית אינו זמין לסטודנטים.",
            accessible: false,
            studentAccess,
          },
          { status: 403 },
        );
      }

      if (!availability.accessible && !allowUnavailablePreview) {
        logStudentAccessDenied(setId, "availability-window", {
          role,
          studentId,
          userEmail,
          studentAccess,
        });
        return NextResponse.json(
          {
            error: availability.availabilityMessage,
            dueAt: homeworkSet.dueAt,
            availableFrom: homeworkSet.availableFrom,
            availableUntil: homeworkSet.availableUntil,
            accessible: false,
            availabilityState: availability.availabilityState,
            studentAccess,
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      ...homeworkSet,
      ...availability,
      accessible: elevated ? true : availability.accessible,
      studentAccess,
    });
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    console.error('Error fetching homework set:', error);
    return NextResponse.json(
      { error: 'Failed to fetch homework set' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request, { params }: RouteParams) {
  try {
    await requireInstructorOrAdmin(request);
    const { setId } = await params;
    const body = await request.json();
    if ("published" in body || ("visibility" in body && body.visibility !== "archived")) {
      return NextResponse.json({ error: "שינוי מצב פרסום נעשה במסך הפרסום." }, { status: 400 });
    }
    if (body.availableFrom || body.availableUntil || body.dueAt) {
      const current = await getHomeworkSetById(setId);
      if (!current) return NextResponse.json({ error: "Homework set not found" }, { status: 404 });
      const start = Date.parse(body.availableFrom ?? current.availableFrom ?? current.createdAt);
      const end = Date.parse(body.availableUntil ?? body.dueAt ?? current.availableUntil ?? current.dueAt);
      if (!(start < end)) return NextResponse.json({ error: "מועד הסגירה חייב להיות אחרי מועד הפתיחה." }, { status: 400 });
    }
    const updates = body.visibility === "archived" ? { ...body, published: false } : body;
    const homeworkSet = await updateHomeworkSet(setId, updates);
    
    if (!homeworkSet) {
      return NextResponse.json({ message: "Homework set not found" }, { status: 404 });
    }
    
    return NextResponse.json(homeworkSet);
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    console.error('Error updating homework set:', error);
    return NextResponse.json(
      { error: 'Failed to update homework set' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    await requireInstructorOrAdmin(request);
    const { setId } = await params;
    const success = await deleteHomeworkSet(setId);
    if (!success) {
      return NextResponse.json({ message: "Homework set not found" }, { status: 404 });
    }
    return NextResponse.json({ message: "Homework set deleted successfully" });
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    console.error('Error deleting homework set:', error);
    return NextResponse.json(
      { error: 'Failed to delete homework set' },
      { status: 500 }
    );
  }
}

// Publish/unpublish endpoint
export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    await requireInstructorOrAdmin(request);
    const { setId } = await params;
    const body = await request.json();
    const { published } = body;
    
    if (typeof published !== 'boolean') {
      return NextResponse.json(
        { error: 'Published field must be a boolean' },
        { status: 400 }
      );
    }
    
    return await globalKeyedMutex.runExclusive(setId, async () => {
      if (published) {
        const current = await getHomeworkSetById(setId);
        if (!current) return NextResponse.json({ error: "Homework set not found" }, { status: 404 });
        const questions = await getQuestionsByHomeworkSet(setId);
        const review = validateSavedHomework(current, questions);
        if (current.entryMode === "hidden") review.blockers.push("המטלה מוסתרת. יש לבחור חשיפה לסטודנטים.");
        if (review.blockers.length) return NextResponse.json({ error: review.blockers[0], blockers: review.blockers }, { status: 422 });
      }
      const homeworkSet = await publishHomeworkSet(setId, published);
    
      if (!homeworkSet) {
        return NextResponse.json({ message: "Homework set not found" }, { status: 404 });
      }
      return NextResponse.json(homeworkSet);
    });
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    console.error('Error publishing homework set:', error);
    return NextResponse.json(
      { error: 'Failed to publish homework set' },
      { status: 500 }
    );
  }
}
