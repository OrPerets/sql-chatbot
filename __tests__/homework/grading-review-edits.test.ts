import { editAnswers, prepareGradeRequest, removeSavedEdits } from "../../app/homework/builder/[setId]/grade/grade-detail-edits";
import { applyReviewFeedback, remainingGradeAnswers } from "@/lib/grading-review";
import type { Submission } from "../../app/homework/types";

const attempt: Submission = {
  id: "submitted", studentId: "student", homeworkSetId: "set", status: "submitted", attemptNumber: 1, overallScore: 12,
  answers: {
    q1: { sql: "SELECT 1", feedback: { questionId: "q1", score: 8, instructorNotes: "Earlier note", rubricBreakdown: [{criterionId:"logic",earned:6}], michaelEvaluation: {score: 8, comment: "Original", confidence: 95, queryCorrectness: 80, outputCorrectness: 100} } },
    q2: { sql: "SELECT 2", feedback: { questionId: "q2", score: 4, rubricBreakdown: [] } },
  },
};
const draft: Submission = { ...attempt, id: "draft", status: "in_progress" };

it("keeps a decimal override in a draft and retains the original weighting calculation", () => {
  const original = attempt.answers.q1.feedback!;
  const scoreAdjustment = { policy: "hw1-2026-11-24-weighted", originalScore: 8.5, originalMax: 10,
    weightedScore: 6.8, maxPoints: 8, deduction: 1.5 } as const;
  const answers = { q1: { ...attempt.answers.q1, feedback: { ...original, score: 5.3, scoreAdjustment } },
    q2: { ...attempt.answers.q2, feedback: { ...attempt.answers.q2.feedback!, score: 2.3 } } };
  const record = { ...attempt, answers };
  const edits = editAnswers({}, [record], "q1", { score: 5.6 }, 8);
  const saved = prepareGradeRequest(record, edits[record.id])!.updates;
  expect(saved.action).toBe("draft");
  expect(saved).not.toHaveProperty("overallScore");
  expect(applyReviewFeedback(answers, saved.feedback).q1.feedback?.scoreAdjustment).toBe(scoreAdjustment);
});

it("builds bulk payloads for only the changed submissions and skips students still drafting", () => {
  const edits = editAnswers({}, [attempt, draft], "q1", { score: 8.25 }, 10);
  expect(Object.keys(edits)).toEqual([attempt.id]);
  const request = prepareGradeRequest(attempt, edits[attempt.id], "q1")!;
  expect(request.updates).not.toHaveProperty("overallScore");
  const reviewed = applyReviewFeedback(attempt.answers, request.updates.feedback);
  expect(reviewed.q2).toBe(attempt.answers.q2);
  expect(reviewed.q1.feedback?.michaelEvaluation).toBe(attempt.answers.q1.feedback?.michaelEvaluation);
  expect(reviewed.q1.feedback?.rubricBreakdown).toBe(attempt.answers.q1.feedback?.rubricBreakdown);
  expect(prepareGradeRequest(attempt)).toBeUndefined();
  expect(prepareGradeRequest(draft, edits[attempt.id], "q1", true)).toBeUndefined();
});

it("keeps edits to other questions and new edits made while waiting for a save", () => {
  const first = editAnswers({}, [attempt], "q1", { instructorNotes: "Updated" }, 10);
  const request = prepareGradeRequest(attempt, first[attempt.id], "q1")!;
  const other = editAnswers(first, [attempt], "q2", { score: 4.75 }, 10);
  expect(removeSavedEdits(other, [request])[attempt.id]).toEqual({q2:other[attempt.id].q2});
  const newer = editAnswers(other, [attempt], "q1", { instructorNotes: "Newer" }, 10);
  expect(removeSavedEdits(newer, [request])).toEqual(newer);
  expect(prepareGradeRequest(attempt, newer[attempt.id], "q2")?.updates.feedback).not.toHaveProperty("q1");
});

it("does not stage another write for reverted edits or unchanged bulk values", () => {
  const published = {...attempt, status:"graded" as const};
  const initial = editAnswers({}, [published], "q1", { score: 9 }, 10);
  expect(editAnswers(initial, [published], "q1", { score: 8 }, 10)).toEqual({});
  expect(editAnswers({}, [published], "q2", { score: 4 }, 10)).toEqual({});
  expect(prepareGradeRequest({...attempt,status:"graded"}, undefined, undefined, true)).toBeUndefined();
  expect(prepareGradeRequest(attempt,undefined,undefined,true)?.updates.action).toEqual("finalize");
});

it("retains an explicit reversion to the old grade while the intermediate award is saving", () => {
  const initial = editAnswers({}, [attempt], "q1", { score: 9 }, 10);
  const inFlight = prepareGradeRequest(attempt, initial[attempt.id], "q1")!;
  const reverted = editAnswers(initial, [attempt], "q1", { score: 8 }, 10, [inFlight]);
  const remaining = removeSavedEdits(reverted, [inFlight]);
  const saved = { ...attempt, answers: applyReviewFeedback(attempt.answers, inFlight.updates.feedback) };
  expect(prepareGradeRequest(saved, remaining[attempt.id], "q1")?.updates.feedback.q1.score).toBe(8);
});

it("does not convert a score-only change into an authored note, including when existing notes are absent", () => {
  const own = editAnswers({}, [attempt], "q1", { score: 10 }, 10);
  const feedback = applyReviewFeedback(attempt.answers, prepareGradeRequest(attempt, own[attempt.id], "q1")!.updates.feedback).q1.feedback!;
  expect(feedback.instructorNotes).toBe("Earlier note");
  expect(feedback).not.toHaveProperty("instructorNotesSource");
  const missing = editAnswers({}, [attempt], "q2", { score: 10 }, 10);
  expect(prepareGradeRequest(attempt, missing[attempt.id], "q2")!.updates.feedback.q2).not.toHaveProperty("instructorNotes");
});

it("marks authored or explicitly adopted notes while preserving untouched automatic text", () => {
  const answer = attempt.answers.q1;
  const feedback = { ...answer.feedback!, score:10, instructorNotes:"Original", instructorNotesSource:"michael" as const };
  const record = { ...attempt, answers:{...attempt.answers,q1:{...answer,feedback}} };
  const scoreEdit = editAnswers({}, [record], "q1", {score:9.75}, 10);
  expect(applyReviewFeedback(record.answers, prepareGradeRequest(record,scoreEdit[record.id],"q1")!.updates.feedback).q1.feedback?.instructorNotesSource).toBe("michael");
  for (const instructorNotes of ["Original", "Instructor note"]) {
    const noteEdit = editAnswers({}, [record], "q1", {instructorNotes}, 10);
    const saved = applyReviewFeedback(record.answers, prepareGradeRequest(record,noteEdit[record.id],"q1")!.updates.feedback).q1.feedback!;
    expect(saved.instructorNotesSource).toBe("instructor");
    expect(saved.instructorNotes).toBe(instructorNotes);
  }
});

it("requires a reviewed score for an attempted answer, even after a note-only draft, and allows a deliberate zero", () => {
  const current = { ...attempt, answers: { q: {sql:"SELECT 1"}, blank: {sql:" "} } };
  const note = editAnswers({}, [current], "q", {instructorNotes:"In review"}, 10);
  const draft = prepareGradeRequest(current, note[current.id])!.updates;
  expect(draft.action).toBe("draft");
  expect(draft.feedback.q).not.toHaveProperty("score");
  const saved = {...current, gradingDraft: { attemptNumber: 1, feedback: draft.feedback }, answers: applyReviewFeedback(current.answers, draft.feedback)};
  expect(remainingGradeAnswers(saved)).toBe(1);
  const reviewed = prepareGradeRequest(saved, undefined, "q", true)!.updates;
  expect(reviewed.action).toBe("draft");
  expect(reviewed.feedback.q.score).toBe(0);
  expect(remainingGradeAnswers(saved, reviewed.feedback)).toBe(0);
});

it("keeps other feedback fields from a concurrent review when the editor refreshes", () => {
  const notes = editAnswers({}, [attempt], "q1", {instructorNotes: "My note"}, 10);
  const scores = editAnswers({}, [attempt], "q1", {score: 6}, 10);
  const refreshed = {...attempt, answers: applyReviewFeedback(attempt.answers, {
    q1: {score: 7, instructorNotes: "Another instructor's note"},
  })};
  expect(prepareGradeRequest(refreshed, notes[attempt.id])!.updates.feedback.q1).toEqual({
    instructorNotes: "My note", instructorNotesSource:"instructor",
  });
  expect(prepareGradeRequest(refreshed, scores[attempt.id])!.updates.feedback.q1).toEqual({score:6});
});
