import { headers } from "next/headers";
import Link from "next/link";
import { getSubmissionAccess } from "@/lib/grading-access";
import { getHomeworkSetById } from "@/lib/homework";
import { getSubmissionsService } from "@/lib/submissions";
import { StudentEntryClient } from "../../StudentEntryClient";
import { SubmittedPage } from "../../runner/[setId]/SubmittedPage";

export default async function FeedbackPage({ params }: { params: Promise<{ setId: string }> }) {
  const { setId } = await params;
  const access = await getSubmissionAccess(new Request("http://localhost/homework/feedback", { headers: await headers() }));
  if (access instanceof Response) {
    if (access.status === 401) return <StudentEntryClient forcedSetId={setId} feedbackOnly />;
    throw new Error("Unable to verify the current student.");
  }
  const service = await getSubmissionsService();
  const submission = await service.getCompletedSubmissionForStudent(setId, access.studentIds);
  if (!submission) return <main dir="rtl"><h1>עדיין אין הגשה שהושלמה במטלה זו</h1><Link href="/homework/start">חזרה למטלות</Link></main>;
  const homework = await getHomeworkSetById(setId);
  return <SubmittedPage homeworkTitle={homework?.title} submittedAt={submission.submittedAt}
    releasedAt={submission.releasedAt} report={submission.releasedFeedback}
    legacyScore={submission.status === "graded" && !submission.releasedAt ? submission.overallScore : undefined} />;
}
