import type { Feedback } from "../app/homework/types";
import { adjustedScore } from "./homework-one-adjustment";

type Points = number | null | undefined;

function validPoints(value: Points): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isFullCredit(score: Points, maxPoints: Points): boolean {
  return validPoints(score) && validPoints(maxPoints) && score >= maxPoints;
}

export function hasPointDeduction(score: Points, maxPoints: Points): boolean {
  return validPoints(score) && validPoints(maxPoints) && score < maxPoints;
}

export function michaelGradingComment(score: number, maxPoints: number, comment: unknown): string {
  if (isFullCredit(score, maxPoints)) return "";
  if (!hasPointDeduction(score, maxPoints)) throw new Error("Invalid points for this question.");
  if (typeof comment !== "string" || !comment.trim()) {
    throw new Error("A point deduction requires an explanation.");
  }
  return comment.trim();
}

/** Older evaluations copied Michael's comment into the editable feedback field. */
export function isMichaelNote(
  feedback?: Pick<Feedback, "instructorNotes" | "instructorNotesSource" | "michaelEvaluation">,
): boolean {
  if (feedback?.instructorNotesSource) return feedback.instructorNotesSource === "michael";
  const note = feedback?.instructorNotes?.trim();
  return Boolean(note && note === feedback?.michaelEvaluation?.comment?.trim());
}

/** Use the awarded score when publishing feedback, including an instructor's override of Michael. */
export function rawDeductionComment(feedback: Feedback | undefined, maxPoints: Points): string {
  if (!hasPointDeduction(feedback?.score, maxPoints)) return "";
  const note = feedback?.instructorNotes?.trim() ?? "";
  const original = feedback?.michaelEvaluation;
  if (isMichaelNote(feedback) && isFullCredit(original?.score, feedback?.scoreAdjustment?.originalMax ?? maxPoints) && note === original?.comment?.trim()) return "";
  return note;
}

export function deductionComment(feedback: Feedback | undefined, maxPoints: Points): string {
  if (!feedback || !hasPointDeduction(feedback.score, maxPoints)) return "";
  const note = rawDeductionComment(feedback, maxPoints);
  const adjustment = feedback.scoreAdjustment;
  if (!adjustment || adjustment.deduction === 0) return note;

  const { originalScore, originalMax, weightedScore, deduction } = adjustment;
  const policyScore = adjustedScore(adjustment);
  const calculation = `לפי המחוון התקבלו ${originalScore} מתוך ${originalMax}. לאחר השקלול התקבלו ${weightedScore} מתוך ${adjustment.maxPoints}. ההפחתה על תשובה חלקית היא ${deduction} נק׳, והציון המשוקלל הוא ${policyScore} מתוך ${adjustment.maxPoints}.`;
  const override = feedback.score !== policyScore ? `הציון הסופי שקבע המרצה הוא ${feedback.score} מתוך ${maxPoints}.` : "";
  return [note, calculation, override].filter(Boolean).join(" ");
}
