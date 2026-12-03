import { gradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { getQuestionAnalyticsStats } from "@/lib/question-analytics";

export async function GET(request: Request) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const setId = searchParams.get("setId") ?? undefined;
    const templateId = searchParams.get("templateId") ?? undefined;
    const questionId = searchParams.get("questionId") ?? undefined;
    const studentId = searchParams.get("studentId") ?? undefined;
    const from = searchParams.get("from") ?? undefined;
    const to = searchParams.get("to") ?? undefined;

    const cohort = await gradingCohort(request, setId);
    if (cohort instanceof Response) return cohort;
    const stats = await getQuestionAnalyticsStats({ setId, questionId, studentId, from, to, ...(templateId && { templateId }), ...(cohort && { submissionIds: [...cohort] }) });

    return NextResponse.json({ stats });
  } catch (error) {
    console.error("Failed to fetch question analytics stats", error);
    return NextResponse.json({ error: "Failed to fetch question analytics stats" }, { status: 500 });
  }
}
