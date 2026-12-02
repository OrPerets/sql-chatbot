import type { FeedbackScoreAdjustment } from "../app/homework/types";

export function calculateHomeworkOneAdjustment(originalScore: number, maxPoints: number): FeedbackScoreAdjustment {
  if (!Number.isFinite(originalScore) || originalScore < 0 || originalScore > 10 || ![8, 10, 12].includes(maxPoints)) {
    throw new Error("Invalid score or question weight for the November 24 homework.");
  }
  const weightedScore = Number((originalScore * maxPoints / 10).toFixed(6));
  const deduction = originalScore > 0 && originalScore < 10 ? Math.min(1.5, weightedScore) : 0;
  return { policy: "hw1-2026-11-24-weighted", originalScore, originalMax: 10, weightedScore, maxPoints, deduction };
}

export function adjustedScore(adjustment: FeedbackScoreAdjustment): number {
  return Number((adjustment.weightedScore - adjustment.deduction).toFixed(6));
}
