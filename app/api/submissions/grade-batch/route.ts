import { checkGradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { gradeSubmissions } from "@/lib/submissions";
import { GradeReviewError, isGradeReviewUpdate } from "@/lib/grading-review";
import type { GradeReviewUpdate } from "@/app/homework/types";

interface GradeSubmissionBatchEntry {
  submissionId: string;
  updates: GradeReviewUpdate;
}

function isGradeBatchEntry(value: unknown): value is GradeSubmissionBatchEntry {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<GradeSubmissionBatchEntry>;
  return typeof candidate.submissionId === "string"
    && candidate.submissionId.trim().length > 0
    && isGradeReviewUpdate(candidate.updates) && candidate.updates.action === "draft";
}

export async function POST(request: Request) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => ({}));
    const updates = body.updates;

    if (!Array.isArray(updates) || updates.length === 0 || !updates.every(isGradeBatchEntry)) {
      return NextResponse.json({ error: "updates must contain at least one grade update" }, { status: 400 });
    }

    const outsideCohort = await checkGradingCohort(request, updates.map(entry => entry.submissionId));
    if (outsideCohort) return outsideCohort;
    const submissions = await gradeSubmissions(updates);
    return NextResponse.json(submissions);
  } catch (error) {
    if (error instanceof GradeReviewError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[API Grade Batch] Error grading submissions:", error);
    return NextResponse.json(
      {
        error: "Failed to grade submissions",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
