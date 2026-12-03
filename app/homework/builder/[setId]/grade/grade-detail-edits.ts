import type { Feedback, GradeReviewUpdate, ManualFeedback, Submission } from "@/app/homework/types";
import { rawDeductionComment, isFullCredit, isMichaelNote } from "@/lib/grading-feedback";

export interface AnswerEdit {
  score: number;
  instructorNotes: string;
  instructorNotesSource?: Feedback["instructorNotesSource"];
  aiSuggested?: boolean;
  scoreEdited?: boolean;
  notesEdited?: boolean;
  scoreReviewed?: boolean;
}
export type SubmissionEdits = Record<string, AnswerEdit>;
export type ReviewEdits = Record<string, SubmissionEdits>;
export interface GradeRequest {
  submissionId: string;
  updates: GradeReviewUpdate;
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
    if (patch.score !== undefined) {
      edit.scoreEdited = true;
      edit.scoreReviewed = submission.status === "submitted" && submission.gradingDraft?.feedback[questionId]?.score === undefined;
    }
    if (!Number.isFinite(edit.score)) continue;
    edit.score = Math.max(0, Math.min(max, edit.score));
    if (patch.instructorNotes !== undefined) {
      edit.notesEdited = true;
      const adoptingHiddenNote = !!patch.instructorNotes && isFullCredit(edit.score, max) && isMichaelNote(answer.feedback);
      edit.instructorNotesSource = patch.instructorNotes !== original.instructorNotes || adoptingHiddenNote ? "instructor" : original.instructorNotesSource;
    }
    const values = { ...current[submission.id] };
    const savingThisAnswer = pending.some(request => request.submissionId === submission.id && request.applied[questionId]);
    if (!savingThisAnswer && !edit.scoreReviewed && edit.score === original.score && edit.instructorNotes === original.instructorNotes && edit.instructorNotesSource === original.instructorNotesSource) delete values[questionId];
    else values[questionId] = edit;
    if (Object.keys(values).length) next[submission.id] = values;
    else delete next[submission.id];
  }
  return next;
}

export function prepareGradeRequest(submission: Submission, changes?: SubmissionEdits, questionId?: string, finish = false): GradeRequest | undefined {
  if (submission.status === "in_progress") return;
  const feedback: Record<string, ManualFeedback> = {};
  const applied: SubmissionEdits = {};
  for (const [id, edit] of Object.entries(changes ?? {})) {
    if (questionId && id !== questionId) continue;
    const answer = submission.answers[id];
    if (!answer) continue;
    const saved = answer.feedback;
    const changedScore = edit.scoreEdited && (edit.scoreReviewed || edit.score !== (saved?.score ?? 0));
    const changedNote = edit.notesEdited && (edit.instructorNotes !== (saved?.instructorNotes ?? "") || edit.instructorNotesSource !== saved?.instructorNotesSource);
    if (!changedScore && !changedNote) continue;
    feedback[id] = {
      ...(changedScore && { score: edit.score }),
      ...(changedNote && { instructorNotes: edit.instructorNotes, instructorNotesSource: edit.instructorNotesSource }),
    };
    applied[id] = edit;
  }
  // Finishing one answer accepts its displayed score, including an explicit zero.
  if (finish && questionId && submission.answers[questionId]) {
    feedback[questionId] = { ...feedback[questionId], score: feedback[questionId]?.score ?? submission.answers[questionId].feedback?.score ?? 0 };
  }
  const finalize = finish && !questionId;
  if (!Object.keys(feedback).length && (!finalize || (submission.status === "graded" && !submission.gradingDraft))) return;
  return {
    submissionId: submission.id, applied,
    updates: {
      action: finalize ? "finalize" : "draft", feedback,
      expectedUpdatedAt: submission.updatedAt ?? null, expectedStatus: submission.status, attemptNumber: submission.attemptNumber ?? 1,
    },
  };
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
