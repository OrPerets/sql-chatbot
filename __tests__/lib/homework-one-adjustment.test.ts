import { adjustedScore, calculateHomeworkOneAdjustment } from "@/lib/homework-one-adjustment";
import { deductionComment, rawDeductionComment } from "@/lib/grading-feedback";

it.each([
  [6, 12, 7.2, 1.5, 5.7], [6, 10, 6, 1.5, 4.5], [6, 8, 4.8, 1.5, 3.3],
  [10, 12, 12, 0, 12], [10, 8, 8, 0, 8], [0, 12, 0, 0, 0], [1, 8, 0.8, 0.8, 0],
  [6.75, 12, 8.1, 1.5, 6.6],
])("converts %s/10 to the %s-point scale before the partial deduction", (raw, max, weighted, deduction, final) => {
  const adjustment = calculateHomeworkOneAdjustment(raw, max);
  expect(adjustment).toMatchObject({ originalScore: raw, originalMax: 10, weightedScore: weighted, deduction });
  expect(adjustedScore(adjustment)).toBe(final);
});

it("exposes the calculation to the student while preserving the editable technical note", () => {
  const scoreAdjustment = calculateHomeworkOneAdjustment(6, 12);
  const feedback = { questionId: "q", score: 5.7, instructorNotes: "חסר תנאי סינון.", rubricBreakdown: [], scoreAdjustment };
  expect(rawDeductionComment(feedback, 12)).toBe("חסר תנאי סינון.");
  const report = deductionComment(feedback, 12);
  for (const text of ["חסר תנאי סינון.", "6 מתוך 10", "7.2 מתוך 12", "1.5", "5.7 מתוך 12"]) expect(report).toContain(text);
  expect(deductionComment({ ...feedback, score: 6.5 }, 12)).toContain("הציון הסופי שקבע המרצה הוא 6.5");
  expect(deductionComment({ ...feedback, score: 12 }, 12)).toBe("");
});
