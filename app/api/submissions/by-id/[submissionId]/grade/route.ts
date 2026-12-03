import { checkGradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { GradeReviewError } from "@/lib/grading-review";
import { gradeSubmission } from "@/lib/submissions";

interface RouteParams {
  params: Promise<{ submissionId: string }>;
}

export async function POST(request: Request, { params }: RouteParams) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  let submissionId: string | undefined;
  try {
    const resolved = await params;
    submissionId = resolved.submissionId;
    const outsideCohort = await checkGradingCohort(request, [submissionId]);
    if (outsideCohort) return outsideCohort;
    const payload = await request.json();
    const updated = await gradeSubmission(submissionId, payload);
    if (!updated) {
      console.error(`[API Grade] gradeSubmission returned null for ${submissionId}`);
      return NextResponse.json({ message: "Submission not found" }, { status: 404 });
    }
    
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof GradeReviewError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(`[API Grade] Error grading submission ${submissionId ?? "(unknown)"}:`, error);
    return NextResponse.json(
      { error: "Failed to grade submission", details: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
