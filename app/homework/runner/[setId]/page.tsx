import type { Metadata } from "next";
import { RunnerClient } from "./RunnerClient";
import { SubmittedPage } from "./SubmittedPage";
import { getSubmissionForStudent } from "@/lib/submissions";
import { getHomeworkSetById } from "@/lib/homework";
import { isHomeworkAccessible } from "@/lib/deadline-utils";
import { getHomeworkAccessOverride, toStrictPersonalAccessWindow } from "@/lib/homework-access-overrides";
import { headers } from "next/headers";
import { authorizedStudentId, getSubmissionAccess } from "@/lib/grading-access";
import { redirect } from "next/navigation";

interface RunnerPageProps {
  params: Promise<{ setId: string }>;
  searchParams?: Promise<{ studentId?: string }>;
}

export const metadata: Metadata = {
  title: "Homework Runner",
};

export default async function RunnerPage({ params, searchParams }: RunnerPageProps) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams ?? {};
  const access = await getSubmissionAccess(new Request("http://localhost/homework/runner", { headers: await headers() }));
  if (access instanceof Response) redirect(`/homework/start/${resolvedParams.setId}`);
  const studentId = authorizedStudentId(access, resolvedSearchParams.studentId);
  if (!studentId) redirect(`/homework/start/${resolvedParams.setId}`);
  
  // Get homework set and check deadline
  const homeworkSet = await getHomeworkSetById(resolvedParams.setId);
  if (!homeworkSet) {
    redirect("/homework/start");
  }

  // Check if submission is already submitted
  try {
    const submission = await getSubmissionForStudent(resolvedParams.setId, studentId);
    
    if (submission && (submission.status === "submitted" || submission.status === "graded")) {
      return (
        <SubmittedPage 
          homeworkTitle={homeworkSet.title}
          submittedAt={submission.submittedAt}
          report={submission.releasedFeedback}
          releasedAt={submission.releasedAt}
          legacyScore={submission.status === "graded" && !submission.releasedAt ? submission.overallScore : undefined}
        />
      );
    }
  } catch (error) {
    // If there's an error checking submission, continue to show runner
    // (might be first time accessing)
    console.error("Error checking submission status:", error);
  }
  
  if (!access.staff) {
    const personalWindow = toStrictPersonalAccessWindow(await getHomeworkAccessOverride(resolvedParams.setId, access.email));
    if (!isHomeworkAccessible(homeworkSet, access.email, undefined, personalWindow)) {
      redirect(`/homework/start/${resolvedParams.setId}`);
    }
  }

  return <RunnerClient setId={resolvedParams.setId} studentId={studentId} />;
}
