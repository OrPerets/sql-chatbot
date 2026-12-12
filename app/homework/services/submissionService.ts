import type { AcademicPeriod } from "@/lib/academic-period";
import { http } from "./http";
import type { GradeReviewUpdate, QuestionProgress, Submission, SubmissionSummary } from "../types";

export interface SubmitHomeworkPayload {
  studentId: string;
  aiCommitment?: Submission["aiCommitment"];
  aiConversationFile?: File | null;
}

export type GradingScope = AcademicPeriod & { setId: string };

const BASE_PATH = "/api/submissions";

export async function getSubmission(setId: string, studentId: string) {
  return http<Submission>(`${BASE_PATH}/${setId}`, {
    method: "GET",
    params: { studentId },
  });
}

export async function saveSubmissionDraft(
  setId: string,
  payload: Partial<Submission> & { studentId: string },
) {
  return http<Submission>(`${BASE_PATH}/${setId}/save-draft`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function submitHomework(setId: string, payload: SubmitHomeworkPayload) {
  const formData = new FormData();
  formData.append("studentId", payload.studentId);
  if (payload.aiCommitment) {
    formData.append("aiCommitment", JSON.stringify(payload.aiCommitment));
  }
  if (payload.aiConversationFile) {
    formData.append("aiConversation", payload.aiConversationFile);
  }

  return http<Submission>(`${BASE_PATH}/${setId}/submit`, {
    method: "POST",
    body: formData,
  });
}

export async function gradeSubmission(submissionId: string, payload: GradeReviewUpdate, scope?: GradingScope) {
  return http<Submission>(`${BASE_PATH}/by-id/${submissionId}/grade`, {
    method: "POST",
    body: JSON.stringify(payload),
    params: { ...scope },
  });
}

export async function gradeSubmissions(
  updates: Array<{ submissionId: string; updates: GradeReviewUpdate }>,
  scope?: GradingScope,
) {
  return http<Submission[]>(`${BASE_PATH}/grade-batch`, {
    method: "POST",
    body: JSON.stringify({ updates }),
    params: { ...scope },
  });
}

export async function listSubmissionSummaries(setId: string, scope?: GradingScope) {
  return http<SubmissionSummary[]>(`${BASE_PATH}/${setId}`, {
    method: "GET",
    params: { role: "builder", ...scope },
  });
}

export async function listSubmissions(setId: string, review = false, scope?: GradingScope) {
  return http<Submission[]>(`${BASE_PATH}/${setId}`, {
    method: "GET",
    params: { role: "builder", include: "details", ...scope, ...(review && { review: "1" }) },
  });
}

export async function getSubmissionById(submissionId: string, review = false, scope?: GradingScope) {
  return http<Submission>(`${BASE_PATH}/by-id/${submissionId}`, { method: "GET", params: { ...scope, ...(review && { review: "1" }) } });
}

export async function getSubmissionProgress(setId: string, studentId: string) {
  return http<QuestionProgress[]>(`${BASE_PATH}/${setId}/progress`, {
    method: "GET",
    params: { studentId },
  });
}

export async function getSubmissionProgressById(submissionId: string) {
  return http<QuestionProgress[]>(`${BASE_PATH}/by-id/${submissionId}/progress`, {
    method: "GET",
  });
}
