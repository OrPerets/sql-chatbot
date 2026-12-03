import { gradingCohort } from "@/lib/grading-cohort";
import { GradeReviewError } from "@/lib/grading-review";
import { gradingAccessError, submissionStudentId } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import {
  getSubmissionForStudent,
  getSubmissionsByHomeworkSet,
  getSubmissionSummaries,
  saveSubmissionDraft,
  submitSubmission,
} from "@/lib/submissions";
import type { SaveSubmissionDraftPayload } from "@/app/homework/types";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const include = searchParams.get("include");

    if (role === "builder") {
      const denied = await gradingAccessError(request);
      if (denied) return denied;
      const cohort = await gradingCohort(request, setId);
      if (cohort instanceof Response) return cohort;

      if (include === "details") {
        const submissions = await getSubmissionsByHomeworkSet(setId, searchParams.get("review") === "1", cohort);
        return NextResponse.json(submissions);
      }

      const summaries = await getSubmissionSummaries(setId, cohort);
      return NextResponse.json(summaries);
    }

    const studentId = await submissionStudentId(request, searchParams.get("studentId"));
    if (studentId instanceof Response) return studentId;
    let submission = await getSubmissionForStudent(setId, studentId);
    
    // If no submission exists, create a new one
    if (!submission) {
      submission = await saveSubmissionDraft(setId, {
        studentId,
        answers: {},
      });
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

export async function POST(request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const body = await request.json();
    const { action, studentId: requested, ...payload } = body;
    const studentId = await submissionStudentId(request, requested);
    if (studentId instanceof Response) return studentId;

    if (action === 'save_draft') {
      const submissionData: SaveSubmissionDraftPayload = {
        studentId,
        ...payload,
      };
      const submission = await saveSubmissionDraft(setId, submissionData);
      return NextResponse.json(submission);
    }

    if (action === 'submit') {
      const submission = await submitSubmission(setId, studentId);
      if (!submission) {
        return NextResponse.json({ message: "Submission not found" }, { status: 404 });
      }
      return NextResponse.json(submission);
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    if (error instanceof GradeReviewError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Error processing submission:', error);
    return NextResponse.json(
      { error: 'Failed to process submission' },
      { status: 500 }
    );
  }
}
