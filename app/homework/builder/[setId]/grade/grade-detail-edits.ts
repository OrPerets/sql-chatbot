import type { Feedback, Submission } from "@/app/homework/types";
import { rawDeductionComment, isFullCredit, isMichaelNote } from "@/lib/grading-feedback";

export interface AnswerEdit { score: number; instructorNotes: string; instructorNotesSource?: Feedback["instructorNotesSource"]; aiSuggested?: boolean }
export type SubmissionEdits = Record<string, AnswerEdit>;
export type ReviewEdits = Record<string, SubmissionEdits>;
export interface GradeRequest {
  submissionId: string;
  updates: Pick<Submission, "answers" | "overallScore" | "status">;
  applied: SubmissionEdits;
}

export function editableReviewNote(saved: Feedback | undefined, edit: Partial<AnswerEdit> | undefined, max?: number): string {
  const instructorNotes = edit?.instructorNotes ?? saved?.instructorNotes ?? "";
  const instructorNotesSource = edit?.instructorNotesSource ?? saved?.instructorNotesSource;
  if (!isMichaelNote({ instructorNotes, instructorNotesSource, michaelEvaluation: saved?.michaelEvaluation })) return instructorNotes;
  return rawDeductionComment(saved && { ...saved, score: edit?.score ?? saved.score, instructorNotes, instructorNotesSource }, max);
}

export function editAnswers(current: ReviewEdits, submissions: Submission[], questionId: string, patch: Partial<AnswerEdit>, max: number, pending: GradeRequest[] = []): ReviewEdits {
  const next = { ...current };
  for (const submission of submissions) {
    const answer = submission.answers[questionId];
    if (!answer || submission.status === "in_progress") continue;
    const original = { score: answer.feedback?.score ?? 0, instructorNotes: answer.feedback?.instructorNotes ?? "", instructorNotesSource: answer.feedback?.instructorNotesSource };
    const edit = { ...original, ...current[submission.id]?.[questionId], ...patch };
    if (!Number.isFinite(edit.score)) continue;
    edit.score = Math.max(0, Math.min(max, edit.score));
    if (patch.instructorNotes !== undefined) {
      const adoptingHiddenNote = !!patch.instructorNotes && isFullCredit(edit.score, max) && isMichaelNote(answer.feedback);
      edit.instructorNotesSource = patch.instructorNotes !== original.instructorNotes || adoptingHiddenNote ? "instructor" : original.instructorNotesSource;
    }
    const values = { ...current[submission.id] };
    const savingThisAnswer = pending.some(request => request.submissionId === submission.id && request.applied[questionId]);
    if (!savingThisAnswer && edit.score === original.score && edit.instructorNotes === original.instructorNotes && edit.instructorNotesSource === original.instructorNotesSource) delete values[questionId];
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
    if (!answer) continue;
    const noteChanged = edit.instructorNotes !== (answer.feedback?.instructorNotes ?? "") || edit.instructorNotesSource !== answer.feedback?.instructorNotesSource;
    if (edit.score === (answer.feedback?.score ?? 0) && !noteChanged) continue;
    answers[id] = { ...answer, feedback: {
      ...answer.feedback, questionId: id, score: edit.score, rubricBreakdown: answer.feedback?.rubricBreakdown ?? [],
      ...(noteChanged ? { instructorNotes: edit.instructorNotes, instructorNotesSource: edit.instructorNotesSource } : {}),
    } };
    applied[id] = edit;
  }
  if (!Object.keys(applied).length && !(approve && submission.status === "submitted")) return;
  const total = Object.values(answers).reduce((sum, answer) => sum + (answer.feedback?.score ?? 0), 0);
  const overallScore = Number(total.toFixed(8));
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
