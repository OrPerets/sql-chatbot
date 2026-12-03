import { checkGradingCohort } from "@/lib/grading-cohort";
import { buildReleasePreview } from "@/lib/release-preview";
import { remainingGradeAnswers } from "@/lib/grading-review";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { getSubmissionById } from "@/lib/submissions";

interface RouteParams {
  params: Promise<{ submissionId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const { submissionId } = await params;
    const outsideCohort = await checkGradingCohort(request, [submissionId]);
    if (outsideCohort) return outsideCohort;
    const query = new URL(request.url).searchParams;
    const preview = query.get("releasePreview") === "1";
    const submission = await getSubmissionById(submissionId, preview || query.get("review") === "1");
    if (!submission) {
      return NextResponse.json({ message: "Not found" }, { status: 404 });
    }
    if (preview) {
      if (submission.status === "in_progress" || remainingGradeAnswers(submission)) {
        return NextResponse.json({ message: "Review all submitted answers first." }, { status: 422 });
      }
      return NextResponse.json({ ...(await buildReleasePreview(submission)), updatedAt: submission.updatedAt ?? null,
        status: submission.status, attemptNumber: submission.attemptNumber });
    }
    return NextResponse.json(submission);
  } catch (error) {
    console.error('Error fetching submission:', error);
    return NextResponse.json(
      { error: 'Failed to fetch submission' },
      { status: 500 }
    );
  }
}
