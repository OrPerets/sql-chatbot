/** @jest-environment node */

import { POST as applyGrade } from "@/app/api/grading/ai-evaluate/route";
import { POST as preview } from "@/app/api/grading/test-ai/route";
import { evaluateAnswer } from "@/lib/ai-grading";
import { adjustedScore, calculateHomeworkOneAdjustment } from "@/lib/homework-one-adjustment";
import { getHomeworkSetById } from "@/lib/homework";
import { getRenderedQuestionsForStudent } from "@/lib/student-questions";
import { getSubmissionById, getSubmissionSummaries, saveMichaelDraftIfSubmitted } from "@/lib/submissions";
import type { HomeworkSet, Question, Submission, SubmissionSummary } from "@/app/homework/types";

jest.mock("@/lib/grading-access", () => ({ gradingAccessError: () => Promise.resolve(null) }));
jest.mock("@/lib/ai-grading", () => ({ evaluateAnswer: jest.fn() }));
jest.mock("@/lib/homework", () => ({ getHomeworkSetById: jest.fn() }));
jest.mock("@/lib/student-questions", () => ({ getRenderedQuestionsForStudent: jest.fn() }));
jest.mock("@/lib/submissions", () => ({
  getSubmissionById: jest.fn(), getSubmissionSummaries: jest.fn(), saveMichaelDraftIfSubmitted: jest.fn(),
}));

function request(body: object) {
  return new Request("http://localhost/api/grading", { method: "POST", body: JSON.stringify({ homeworkSetId: "hw", ...body }) });
}
function submission(id = "s1"): Submission {
  return {
    id, studentId: id, homeworkSetId: "hw", status: "submitted", attemptNumber: 1, overallScore: 0,
    createdAt: "2026-11-24", answers: {
      q: { sql: "SELECT 1" },
      blank: { sql: " ", feedback: { questionId: "blank", score: 4, rubricBreakdown: [] } },
    },
  };
}
const question = { id: "q", prompt: "Filtering", instructions: "age < 29", points: 10 } as Question;

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getHomeworkSetById).mockResolvedValue({ id: "hw", homeworkType: "sql" } as HomeworkSet);
  jest.mocked(getSubmissionById).mockImplementation(async id => submission(id));
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([question]);
  jest.mocked(evaluateAnswer).mockImplementation(async input => ({
    questionId: input.questionId, score: 8, comment: "משוב", confidence: 90,
    breakdown: { queryCorrectness: 90, outputCorrectness: 90 },
    rubricBreakdown: [{ criterionId: "c", earned: 8 }],
  }));
  jest.mocked(saveMichaelDraftIfSubmitted).mockResolvedValue(true);
});

const complete = {
  questionId: "q", score: 10, comment: "", confidence: 99,
  breakdown: { queryCorrectness: 100, outputCorrectness: 100 },
};

it("previews full credit without a generated comment or database writes", async () => {
  jest.mocked(getSubmissionSummaries).mockResolvedValue([{ id: "s1", status: "submitted" } as SubmissionSummary]);
  jest.mocked(evaluateAnswer).mockResolvedValue(complete);
  const data = await (await preview(request({ questionId: "q" }))).json();
  expect(data.results[0].result).toMatchObject({ score: 10, comment: "" });
  expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
});

it("saves full credit without copying Michael's old feedback and preserves authored notes", async () => {
  for (const authored of [false, true]) {
    const doc = submission();
    doc.answers.q.feedback = {
      questionId: "q", score: 7, instructorNotes: "Earlier note", rubricBreakdown: [],
      ...(authored ? { instructorNotesSource: "instructor" as const } : {}),
      michaelEvaluation: { score: 7, comment: "Earlier note", confidence: 90, queryCorrectness: 75, outputCorrectness: 80 },
    };
    jest.mocked(getSubmissionById).mockResolvedValue(doc);
    jest.mocked(evaluateAnswer).mockResolvedValue(complete);
    const response = await applyGrade(request({ submissionIds: ["s1"] }));
    expect(response.status).toBe(200);
    expect(saveMichaelDraftIfSubmitted).toHaveBeenLastCalledWith(doc, expect.objectContaining({
      q: expect.objectContaining({ feedback: expect.objectContaining({
        score: 10, instructorNotes: authored ? "Earlier note" : "",
        instructorNotesSource: authored ? "instructor" : "michael",
        michaelEvaluation: expect.objectContaining({ comment: "" }),
      }) }),
    }), 10);
  }
});

it("refuses a blank deduction explanation before saving an evaluation", async () => {
  jest.mocked(evaluateAnswer).mockResolvedValue({ ...complete, score: 8, comment: " " });
  const logging = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await applyGrade(request({ submissionIds: ["s1"] }))).status).toBe(500);
    expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
  } finally {
    logging.mockRestore();
  }
});

it("requires a single ID and excludes drafts and already graded submissions", async () => {
  expect((await applyGrade(request({}))).status).toBe(400);
  expect((await applyGrade(request({ submissionIds: ["s1", "s2"] }))).status).toBe(400);
  for (const status of ["graded", "in_progress"] as const) {
    jest.mocked(getSubmissionById).mockResolvedValue({ ...submission(), status });
    expect((await applyGrade(request({ submissionIds: ["s1"] }))).status).toBe(409);
  }
  expect(evaluateAnswer).not.toHaveBeenCalled();
  expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
});

it("saves all attempted answers once and counts blank answers as zero", async () => {
  expect((await applyGrade(request({ submissionIds: ["s1"], additionalGradingInstructions: "Extra" }))).status).toBe(200);
  expect(getRenderedQuestionsForStudent).toHaveBeenCalledWith("hw", "s1", { createMissingInstances: false, answerQuestionIds: ["q", "blank"] });
  expect(evaluateAnswer).toHaveBeenCalledWith(expect.objectContaining({ questionInstructions: expect.stringContaining("age < 29") }));
  expect(evaluateAnswer).toHaveBeenCalledWith(expect.objectContaining({ questionInstructions: expect.stringContaining("Extra") }));
  expect(saveMichaelDraftIfSubmitted).toHaveBeenCalledWith(submission(), expect.objectContaining({
    q: expect.objectContaining({ feedback: expect.objectContaining({ score: 8, instructorNotesSource: "michael", instructorNotes: "משוב", michaelEvaluation: expect.objectContaining({ confidence: 90, comment: "משוב" }) }) }),
    blank: expect.objectContaining({ feedback: expect.objectContaining({ score: 0 }) }),
  }), 8);
  jest.mocked(saveMichaelDraftIfSubmitted).mockResolvedValue(false);
  expect((await applyGrade(request({ submissionIds: ["s1"] }))).status).toBe(409);
});

it("leaves the entire submission alone if one evaluation fails", async () => {
  const sub = submission();
  sub.answers.q2 = { sql: "SELECT 2" };
  jest.mocked(getSubmissionById).mockResolvedValue(sub);
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([question, { ...question, id: "q2" }]);
  jest.mocked(evaluateAnswer).mockRejectedValueOnce(new Error("provider unavailable"));
  const logging = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await applyGrade(request({ submissionIds: ["s1"] }))).status).toBe(500);
    expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
  } finally {
    logging.mockRestore();
  }
});

it("previews early, middle and late submitted records with their assigned question and never saves", async () => {
  const ids = ["1", "2", "3", "4", "5", "6", "7"];
  const summaries = ids.map(id => ({ id, submittedAt: id, status: id === "1" ? "in_progress" : "submitted" }));
  jest.mocked(getSubmissionSummaries).mockResolvedValue(summaries as SubmissionSummary[]);
  const data = await (await preview(request({ questionId: "q", additionalGradingInstructions: "same instructions" }))).json();
  expect(data.results.map((r: { submissionId: string }) => r.submissionId)).toEqual(["2", "4", "7"]);
  expect(evaluateAnswer).toHaveBeenCalledWith(expect.objectContaining({ questionInstructions: expect.stringContaining("same instructions") }));
  expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
});

it("previews a saved instance by its regular question ID and uses that question's calibrated rubric", async () => {
  const homeworkSetId = "6af5ba685ee3b6532e362b4e";
  const sourceQuestionId = "6af5e4385d3808b8c04daff0";
  const doc = { ...submission(), homeworkSetId, answers: { assigned: { sql: "SELECT 1" } } };
  jest.mocked(getHomeworkSetById).mockResolvedValue({ id: homeworkSetId, homeworkType: "sql" } as HomeworkSet);
  jest.mocked(getSubmissionById).mockResolvedValue(doc);
  jest.mocked(getSubmissionSummaries).mockResolvedValue([{ id: doc.id, status: "submitted" } as SubmissionSummary]);
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([{
    ...question, id: "assigned", templateId: "template", sourceQuestionId,
    points: 8, gradingPolicy: "hw1-2026-11-24-weighted",
  }]);
  const result = await (await preview(request({ homeworkSetId, questionId: sourceQuestionId }))).json();
  expect(result.results).toHaveLength(1);
  expect((await applyGrade(request({ homeworkSetId, submissionIds: [doc.id] }))).status).toBe(200);
  expect(jest.mocked(evaluateAnswer).mock.calls[0][0]).toEqual(jest.mocked(evaluateAnswer).mock.calls[1][0]);
  expect(evaluateAnswer).toHaveBeenCalledWith(expect.objectContaining({
    questionId: "assigned", maxPoints: 8, gradingProfile: "sql-correctness-readability",
    gradingPolicy: "hw1-2026-11-24-weighted",
  }));
});

it("only updates the unmodified submitted answer snapshot", async () => {
  const { SubmissionsService } = jest.requireActual<typeof import("@/lib/submissions")>("@/lib/submissions");
  const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 0 });
  const collection = jest.fn().mockReturnValue({ updateOne });
  const service = new SubmissionsService({ collection } as unknown as import("mongodb").Db);
  const original = { ...submission(), updatedAt: "2026-11-24T10:00:00Z" };
  expect(await service.saveMichaelDraftIfSubmitted(original, {}, 0)).toBe(false);
  expect(updateOne).toHaveBeenCalledWith(expect.objectContaining({
    studentId: original.studentId,
    homeworkSetId: original.homeworkSetId,
    answers: original.answers,
    updatedAt: original.updatedAt,
    status: "submitted",
    attemptNumber: { $in: [1, null] },
  }), { $set: { gradingDraft: { attemptNumber:1, feedback:{}, suggestions:{}, suggestedScore:0 }, updatedAt: expect.any(String) } });
});

it("previews graded work with each student's verbatim instructions after the cohort is graded", async () => {
  const summaries = [
    { id: "draft", status: "in_progress" },
    { id: "graded", status: "graded", submittedAt: "2026-11-24" },
  ];
  jest.mocked(getSubmissionSummaries).mockResolvedValue(summaries as SubmissionSummary[]);
  jest.mocked(getSubmissionById).mockResolvedValue({ ...submission("graded"), status: "graded" });
  const instructions = "Find the assigned value 29.\nUse a strict inequality.";
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([{ ...question, instructions }]);
  const data = await (await preview(request({ questionId: "q" }))).json();
  expect(data.results).toHaveLength(1);
  expect(data.results[0]).toMatchObject({ submissionId: "graded", questionPrompt: question.prompt, questionInstructions: instructions });
  expect(getSubmissionById).not.toHaveBeenCalledWith("draft");
  expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
});

it("uses the same weighted policy in preview and apply, preserving the original evaluation", async () => {
  const setId = "6af5ba685ee3b6532e362b4e";
  const q: Question = { ...question, id: "6af5e4385d3808b8c04daff0", points: 8, gradingPolicy: "hw1-2026-11-24-weighted" };
  const doc = { ...submission(), homeworkSetId: setId, answers: { [q.id]: { sql: "SELECT 1" } } };
  jest.mocked(getHomeworkSetById).mockResolvedValue({ id: setId, homeworkType: "sql" } as HomeworkSet);
  jest.mocked(getSubmissionById).mockResolvedValue(doc);
  jest.mocked(getSubmissionSummaries).mockResolvedValue([{ id: doc.id, status: "submitted" } as SubmissionSummary]);
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([q]);
  const adjustment = calculateHomeworkOneAdjustment(8.5, q.points);
  const result = { ...complete, questionId: q.id, score: adjustedScore(adjustment), scoreAdjustment: adjustment,
    comment: "חסר מיון משני.", rubricBreakdown: [{ criterionId: "c", earned: 6.5 }, { criterionId: "s", earned: 2 }] };
  jest.mocked(evaluateAnswer).mockResolvedValue(result);
  const previewData = await (await preview(request({ homeworkSetId: setId, questionId: q.id }))).json();
  expect(previewData.results[0].result).toEqual(result);
  expect(saveMichaelDraftIfSubmitted).not.toHaveBeenCalled();
  const applied = await (await applyGrade(request({ homeworkSetId: setId, submissionIds: [doc.id] }))).json();
  expect(applied.results[0].results[0]).toEqual(previewData.results[0].result);
  expect(jest.mocked(evaluateAnswer).mock.calls[1][0]).toEqual(jest.mocked(evaluateAnswer).mock.calls[0][0]);
  expect(evaluateAnswer).toHaveBeenCalledWith(expect.objectContaining({ gradingPolicy: q.gradingPolicy, maxPoints: 8 }));
  expect(saveMichaelDraftIfSubmitted).toHaveBeenCalledWith(doc, {
    [q.id]: { ...doc.answers[q.id], feedback: expect.objectContaining({ score: result.score, scoreAdjustment: adjustment,
      rubricBreakdown: result.rubricBreakdown, michaelEvaluation: expect.objectContaining({ score: 8.5, comment: result.comment }) }) },
  }, result.score);
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([]);
  const logging = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await preview(request({ homeworkSetId: setId, questionId: q.id }))).status).toBe(422);
    expect((await applyGrade(request({ homeworkSetId: setId, submissionIds: [doc.id] }))).status).toBe(500);
    expect(evaluateAnswer).toHaveBeenCalledTimes(2);
    expect(saveMichaelDraftIfSubmitted).toHaveBeenCalledTimes(1);
  } finally {
    logging.mockRestore();
  }
});
