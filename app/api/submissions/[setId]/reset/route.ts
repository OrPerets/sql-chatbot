import { NextResponse } from "next/server";
import { AdminAuthError, requireAdmin } from "@/lib/admin-auth";
import { reopenHomeworkSubmission } from "@/lib/admin-homework-management";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function POST(request: Request, { params }: RouteParams) {
  try {
    const { email } = await requireAdmin(request);
    const { setId } = await params;
    const { studentId } = await request.json();
    if (typeof studentId !== "string" || !studentId.trim()) {
      return NextResponse.json({ error: "studentId is required" }, { status: 400 });
    }

    const { id, status, homeworkSetId, studentId: owner } = await reopenHomeworkSubmission(setId, studentId.trim(), email);
    return NextResponse.json({ success: true, submission: { id, status, homeworkSetId, studentId: owner } });
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({ error: "Forbidden" }, { status: error.status });
    if (error instanceof Error && error.message === "Submission not found") {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error("Error reopening submission", error);
    return NextResponse.json({ error: "Failed to reset submission" }, { status: 500 });
  }
}
