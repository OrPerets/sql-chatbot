import { NextResponse } from "next/server";
import { authorizedStudentId, getSubmissionAccess, studentAccessDenied } from "@/lib/grading-access";
import { GradeReviewError } from "@/lib/grading-review";
import type { SqlExecutionRequest } from "@/app/homework/types";
import { executeSqlForSubmission } from "@/lib/submissions";

export async function POST(request: Request) {
  try {
    const access = await getSubmissionAccess(request);
    if (access instanceof Response) return access;
    const payload = (await request.json()) as SqlExecutionRequest;
    const studentId = authorizedStudentId(access, payload.studentId);
    if (!studentId || (payload.preview && !access.staff)) return studentAccessDenied();
    if (typeof payload.submissionId !== "string" || typeof payload.setId !== "string" ||
        typeof payload.questionId !== "string" || typeof payload.sql !== "string" || !Number.isInteger(payload.attemptNumber)) {
      return NextResponse.json({ error: "Invalid SQL attempt" }, { status: 400 });
    }
    const result = await executeSqlForSubmission({ ...payload, studentId });
    if (!result) {
      console.error('❌ SQL execution returned null');
      return NextResponse.json(
        { 
          error: 'Failed to execute SQL',
          details: 'Execution returned null result'
        },
        { status: 500 }
      );
    }
    
    console.log(`✅ SQL execution successful - ${result.rows.length} rows, ${result.columns.length} columns`);
    return NextResponse.json(result);
  } catch (error: any) {
    if (error instanceof GradeReviewError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Error executing SQL', error);
    return NextResponse.json(
      { 
        error: 'Failed to execute SQL'
      },
      { status: 500 }
    );
  }
}
