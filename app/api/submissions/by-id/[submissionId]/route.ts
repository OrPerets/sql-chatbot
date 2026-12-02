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
    const submission = await getSubmissionById(submissionId, new URL(request.url).searchParams.get("review") === "1");
    if (!submission) {
      return NextResponse.json({ message: "Not found" }, { status: 404 });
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
