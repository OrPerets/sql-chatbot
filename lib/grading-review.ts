import type { Feedback, GradeReviewUpdate, ManualFeedback, Submission } from "@/app/homework/types";
import { hasAnswerText } from "@/app/homework/utils/answers";

export class GradeReviewError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function remainingGradeAnswers(submission: Submission, edits: Record<string, ManualFeedback> = {}): number {
  if (submission.status === "graded") return 0;
  return Object.entries(submission.answers).filter(([id, answer]) => hasAnswerText(answer) &&
    edits[id]?.score === undefined && submission.gradingDraft?.feedback[id]?.score === undefined).length;
}

export function applyReviewFeedback(answers: Submission["answers"], feedback: Record<string, ManualFeedback>) {
  const updated = { ...answers };
  for (const [id, patch] of Object.entries(feedback)) {
    const answer = answers[id];
    if (!answer) throw new GradeReviewError("An answer in this review no longer exists.", 409);
    const previous: Feedback = answer.feedback ?? { questionId: id, score: 0, rubricBreakdown: [] };
    updated[id] = { ...answer, feedback: { ...previous, ...patch } };
  }
  return updated;
}

export function isGradeReviewUpdate(value: unknown): value is GradeReviewUpdate {
  if (!value || typeof value !== "object") return false;
  const update = value as GradeReviewUpdate;
  return (update.action === "draft" || update.action === "finalize") &&
    (update.releaseId === undefined || (typeof update.releaseId === "string" && /^[\w-]{1,100}$/.test(update.releaseId))) &&
    (update.previewDigest === undefined || (typeof update.previewDigest === "string" && /^[a-f0-9]{64}$/.test(update.previewDigest))) &&
    (update.expectedStatus === "submitted" || update.expectedStatus === "graded") &&
    (update.expectedUpdatedAt === null || typeof update.expectedUpdatedAt === "string") &&
    Number.isInteger(update.attemptNumber) &&
    !!update.feedback && typeof update.feedback === "object" && !Array.isArray(update.feedback) &&
    Object.entries(update.feedback).every(([id, patch]) => !!id && !id.startsWith("$") && !id.includes(".") &&
      !["__proto__", "constructor", "prototype"].includes(id) &&
      !!patch && typeof patch === "object" && !Array.isArray(patch) &&
      Object.keys(patch).every(key => ["score", "instructorNotes", "instructorNotesSource"].includes(key)) &&
      (patch.score === undefined || (Number.isFinite(patch.score) && patch.score >= 0)) &&
      (patch.instructorNotes === undefined || typeof patch.instructorNotes === "string") &&
      (patch.instructorNotesSource === undefined || ["instructor", "michael"].includes(patch.instructorNotesSource)));
}
