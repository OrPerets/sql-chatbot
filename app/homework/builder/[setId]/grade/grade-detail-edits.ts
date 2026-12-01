import type { Submission } from "@/app/homework/types";

export interface AnswerEdit { score: number; instructorNotes: string; aiSuggested?: boolean }
export type SubmissionEdits = Record<string, AnswerEdit>;
export type ReviewEdits = Record<string, SubmissionEdits>;
export interface GradeRequest {
  submissionId: string;
  updates: Pick<Submission, "answers" | "overallScore" | "status">;
  applied: SubmissionEdits;
}

export function editAnswers(current: ReviewEdits, submissions: Submission[], questionId: string, patch: Partial<AnswerEdit>, max: number, pending: GradeRequest[] = []): ReviewEdits {
  const next = { ...current };
  for (const submission of submissions) {
    const answer = submission.answers[questionId];
    if (!answer || submission.status === "in_progress") continue;
    const original = { score: answer.feedback?.score ?? 0, instructorNotes: answer.feedback?.instructorNotes ?? "" };
    const edit = { ...original, ...current[submission.id]?.[questionId], ...patch };
    if (!Number.isFinite(edit.score)) continue;
    edit.score = Math.max(0, Math.min(max, edit.score));
    const values = { ...current[submission.id] };
    const savingThisAnswer = pending.some(request => request.submissionId === submission.id && request.applied[questionId]);
    if (!savingThisAnswer && edit.score === original.score && edit.instructorNotes === original.instructorNotes) delete values[questionId];
    else values[questionId] = edit;
    if (Object.keys(values).length) next[submission.id] = values;
    else delete next[submission.id];
  }
  return next;
}

export function prepareGradeRequest(submission: Submission, changes?: SubmissionEdits, questionId?: string, approve = false): GradeRequest | undefined {
  if (submission.status === "in_progress") return;
  const answers = { ...submission.answers };
  const applied: SubmissionEdits = {};
  for (const [id, edit] of Object.entries(changes ?? {})) {
    if (questionId && id !== questionId) continue;
    const answer = answers[id];
    if (!answer || (edit.score === (answer.feedback?.score ?? 0) && edit.instructorNotes === (answer.feedback?.instructorNotes ?? ""))) continue;
    answers[id] = { ...answer, feedback: { ...answer.feedback, questionId: id, score: edit.score, instructorNotes: edit.instructorNotes, rubricBreakdown: answer.feedback?.rubricBreakdown ?? [] } };
    applied[id] = edit;
  }
  if (!Object.keys(applied).length && !(approve && submission.status === "submitted")) return;
  const overallScore = Object.values(answers).reduce((sum, answer) => sum + (answer.feedback?.score ?? 0), 0);
  return { submissionId: submission.id, applied, updates: { answers, overallScore, status: "graded" } };
}

export function removeSavedEdits(current: ReviewEdits, requests: GradeRequest[]): ReviewEdits {
  const next = { ...current };
  for (const request of requests) {
    const values = { ...next[request.submissionId] };
    for (const [id, edit] of Object.entries(request.applied)) {
      if (values[id] === edit) delete values[id];
    }
    if (Object.keys(values).length) next[request.submissionId] = values;
    else delete next[request.submissionId];
  }
  return next;
}
