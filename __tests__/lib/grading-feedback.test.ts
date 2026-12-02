import { deductionComment, hasPointDeduction, isFullCredit, isMichaelNote, michaelGradingComment } from "@/lib/grading-feedback";

describe("per-question feedback", () => {
  it.each([
    [10, 10, true, false], [8, 8, true, false], [2.5, 2.5, true, false],
    [7.75, 8, false, true], [0, 8, false, true], [0, 0, true, false],
    [9, 8, true, false], [undefined, 8, false, false], [10, null, false, false],
    [NaN, 10, false, false], [4, Infinity, false, false],
  ] as const)("handles a score of %s out of %s", (score, max, full, deduction) => {
    expect(isFullCredit(score, max)).toBe(full);
    expect(hasPointDeduction(score, max)).toBe(deduction);
  });

  it("keeps an explanation only for a real deduction", () => {
    expect(michaelGradingComment(8, 8, "Good work")).toBe("");
    expect(michaelGradingComment(7, 8, " Missing WHERE filter. ")).toBe("Missing WHERE filter.");
    expect(() => michaelGradingComment(7, 8, " ")).toThrow();
    expect(() => michaelGradingComment(NaN, 8, "Missing filter")).toThrow();
  });

  it("recognizes legacy copies of Michael's note and respects subsequent authorship", () => {
    const michaelEvaluation = { score: 8, comment: "Missing filter", confidence: 95, queryCorrectness: 75, outputCorrectness: 80 };
    const copy = { michaelEvaluation, instructorNotes: "Missing filter" };
    expect(isMichaelNote(copy)).toBe(true);
    expect(isMichaelNote({ ...copy, instructorNotes: "Instructor's explanation" })).toBe(false);
    expect(isMichaelNote({ ...copy, instructorNotesSource: "instructor" })).toBe(false);
    expect(isMichaelNote({ instructorNotesSource: "michael", instructorNotes: "Reviewed feedback" })).toBe(true);
    expect(isMichaelNote({ instructorNotes: "" })).toBe(false);
    expect(deductionComment({
      questionId: "q", score: 7, rubricBreakdown: [], instructorNotesSource: "michael",
      michaelEvaluation: { ...michaelEvaluation, comment: "All correct" }, instructorNotes: "Missing second sort key",
    }, 8)).toBe("Missing second sort key");
  });
});
