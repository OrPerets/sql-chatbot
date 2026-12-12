import { getSubmissionAccess } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { getSubmissionById } from "@/lib/submissions";
import { getHomeworkSetById } from "@/lib/homework";
import { getRenderedQuestionsForStudent } from "@/lib/student-questions";
import { generateSubmissionPdf } from "@/lib/submission-pdf";

interface RouteParams {
  params: Promise<{ submissionId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  try {
    const { submissionId } = await params;
    const access = await getSubmissionAccess(request);
    if (access instanceof Response) return access;
    const submission = await getSubmissionById(submissionId, false, { studentIds: access.staff ? undefined : access.studentIds });
    if (!submission) {
      return NextResponse.json({ message: "Submission not found" }, { status: 404 });
    }

    const homework = await getHomeworkSetById(submission.homeworkSetId);
    if (!homework) {
      return NextResponse.json({ message: "Homework not found" }, { status: 404 });
    }

    const questions = await getRenderedQuestionsForStudent(submission.homeworkSetId, submission.studentId, {
      createMissingInstances: false, answerQuestionIds: Object.keys(submission.answers),
    });
    const pdfBuffer = await generateSubmissionPdf({
      submission,
      questions,
      homework,
    });

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="submission-${submission.id}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Failed to generate submission PDF", error);
    return NextResponse.json({ message: "Failed to generate PDF" }, { status: 500 });
  }
}
