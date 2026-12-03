import { gradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { getSubmissionSummaries } from "@/lib/submissions";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function POST(request: Request, { params }: RouteParams) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  const { setId } = await params;
  const cohort = await gradingCohort(request, setId);
  if (cohort instanceof Response) return cohort;
  const summaries = await getSubmissionSummaries(setId, cohort);
  const finalizedCount = summaries.filter(submission => submission.status === "graded").length;
  return NextResponse.json({
    updated: 0, submissions: [], finalizedCount,
    message: `${finalizedCount} submissions have finalized grades. Remaining reviews must be finalized individually.`,
  });
}
