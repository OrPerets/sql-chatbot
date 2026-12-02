import { http } from "./http";
import type { GradeReviewUpdate, QuestionProgress, Submission, SubmissionSummary } from "../types";

export interface SubmitHomeworkPayload {
  studentId: string;
  aiCommitment?: Submission["aiCommitment"];
  aiConversationFile?: File | null;
}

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

export async function gradeSubmission(submissionId: string, payload: GradeReviewUpdate) {
  return http<Submission>(`${BASE_PATH}/by-id/${submissionId}/grade`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function gradeSubmissions(
  updates: Array<{ submissionId: string; updates: GradeReviewUpdate }>,
) {
  return http<Submission[]>(`${BASE_PATH}/grade-batch`, {
    method: "POST",
    body: JSON.stringify({ updates }),
  });
}

export async function listSubmissionSummaries(setId: string) {
  return http<SubmissionSummary[]>(`${BASE_PATH}/${setId}`, {
    method: "GET",
    params: { role: "builder" },
  });
}

export async function listSubmissions(setId: string, review = false) {
  return http<Submission[]>(`${BASE_PATH}/${setId}`, {
    method: "GET",
    params: { role: "builder", include: "details", ...(review && { review: "1" }) },
  });
}

export async function getSubmissionById(submissionId: string, review = false) {
  return http<Submission>(`${BASE_PATH}/by-id/${submissionId}`, { method: "GET", params: review ? { review: "1" } : undefined });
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
