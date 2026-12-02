import { submissionStudentId } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { getSubmissionProgressForStudent } from "../../../_mock/homeworkStore";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const { setId } = await params;
  const { searchParams } = new URL(request.url);
  const studentId = await submissionStudentId(request, searchParams.get("studentId"));
  if (studentId instanceof Response) return studentId;
  const progress = getSubmissionProgressForStudent(setId, studentId);
  if (!progress) {
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  }
  return NextResponse.json(progress);
}
