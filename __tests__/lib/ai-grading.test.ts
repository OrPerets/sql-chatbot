/**
 * @jest-environment node
 */

import { evaluateAnswer, evaluateSubmission, type AIGradingInput } from "@/lib/ai-grading";
import { getModelForRole } from "@/lib/openai/model-registry";
import { buildGradingInput, makeGradedAnswers } from "@/lib/grading-inputs";
import type { Question, Submission } from "@/app/homework/types";

jest.mock("openai", () => ({
  __esModule: true,
  default: class {
    chat = { completions: { create: (...args: unknown[]) => mockCreate(...args) } };
  },
}));

const mockCreate = jest.fn();
const input: AIGradingInput = {
  gradingProfile: "sql-correctness-readability",
  questionId: "q1",
  questionPrompt: "שאלה 1",
  questionInstructions: "הציגו את כל העובדים שנולדו בשנת 1989.",
  referenceSql: undefined,
  maxPoints: 10,
  rubricCriteria: [
    { id: "r-b", label: "קריטריון", description: "קריאות ושימוש נכון בפונקציות", weight: 20 },
    { id: "r-c", label: "ללא משקל", description: "", weight: 0 },
    { id: "r-a", label: "נכונות", description: "", weight: 80 },
  ],
  expectedSchema: [],
  studentSql: "SELECT * FROM Employees WHERE Birth_date = 1989",
  studentResults: { rows: [], columns: [] },
};
const fullCredit = {
  comment: "סינון השנה ושימוש בעמודות נכונים.",
  confidence: 100,
  queryCorrectness: 100,
  outputCorrectness: 100,
  correctnessPoints: 8,
  stylePoints: 2,
};

function respond(payload: unknown, finishReason = "stop") {
  return { choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(payload) } }] };
}

beforeEach(() => mockCreate.mockReset());

it("preserves the configured arbitrary criterion IDs and explains the rendered question and empty preview", async () => {
  mockCreate.mockResolvedValueOnce(respond(fullCredit));
  await expect(evaluateAnswer(input)).resolves.toMatchObject({
    score: 10,
    comment: "",
    rubricBreakdown: [{ criterionId: "r-a", earned: 8 }, { criterionId: "r-b", earned: 2 }],
  });
  const request = mockCreate.mock.calls[0][0];
  expect(request.messages[1].content).toContain(input.questionInstructions);
  expect(request.messages[1].content).toContain("0 row(s) in this preview");
  expect(request.temperature).toBe(0);
  expect(request.model).toBe("gpt-4.1-2025-04-14");
  expect(request.response_format.json_schema.schema.required).not.toContain("score");
  expect(request.response_format.json_schema.strict).toBe(true);
});

it("accepts a genuine zero supported by a complete evaluation", async () => {
  mockCreate.mockResolvedValueOnce(respond({
    ...fullCredit, correctnessPoints: 0, stylePoints: 0, queryCorrectness: 0,
    outputCorrectness: 0, comment: "התשובה אינה מכילה שאילתה.",
  }));
  await expect(evaluateAnswer(input)).resolves.toMatchObject({ score: 0, confidence: 100 });
});

it.each([
  { correctnessPoints: undefined }, { correctnessPoints: null }, { correctnessPoints: "8" }, { correctnessPoints: -1 },
  { confidence: undefined }, { confidence: 101 }, { queryCorrectness: -1 }, { outputCorrectness: undefined },
  { comment: " ", correctnessPoints: 7 }, { correctnessPoints: 9, stylePoints: 1 }, { stylePoints: 3, correctnessPoints: 7 },
  { stylePoints: undefined }, { confidence: 0.98 },
])("requires complete, bounded, reconciled awards: %j", async overrides => {
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, ...overrides }));
  await expect(evaluateAnswer(input)).rejects.toThrow();
});

it("rejects a nonfinite number parsed from valid JSON", async () => {
  const payload = JSON.stringify(fullCredit).replace('"correctnessPoints":8', '"correctnessPoints":1e999');
  mockCreate.mockResolvedValueOnce({ choices: [{ finish_reason: "stop", message: { content: payload } }] });
  await expect(evaluateAnswer(input)).rejects.toThrow("correctnessPoints");
});

it("rejects a truncated or malformed completion and propagates provider failures", async () => {
  mockCreate
    .mockResolvedValueOnce(respond(fullCredit, "length"))
    .mockResolvedValueOnce({ choices: [{ finish_reason: "stop", message: { content: "{" } }] })
    .mockResolvedValueOnce({ choices: [{ finish_reason: "stop", message: { refusal: "No", content: "{}" } }] })
    .mockRejectedValueOnce(new Error("Connection timed out"));
  await expect(evaluateAnswer(input)).rejects.toThrow();
  await expect(evaluateAnswer(input)).rejects.toThrow();
  await expect(evaluateAnswer(input)).rejects.toThrow();
  await expect(evaluateSubmission("s", "student", [input])).rejects.toThrow("Connection timed out");
});

it("rejects an incorrectly configured calibrated rubric before a model call", async () => {
  await expect(evaluateAnswer({ ...input, rubricCriteria: [] })).rejects.toThrow("80%");
  expect(mockCreate).not.toHaveBeenCalled();
});

it("does not replace a different weighting with an 80/20 rubric", async () => {
  const { correctnessPoints, stylePoints, ...genericGrade } = fullCredit;
  mockCreate.mockResolvedValueOnce(respond({ ...genericGrade, score: 10 }));
  const generic = await evaluateAnswer({
    ...input,
    gradingProfile: undefined,
    rubricCriteria: [
      { id: "a", weight: 60, label: "joins", description: "" },
      { id: "b", weight: 40, label: "filtering", description: "" },
    ],
  });
  expect(generic.rubricBreakdown).toBeUndefined();
  expect(generic.comment).toBe("");
  const request = mockCreate.mock.calls[0][0];
  expect(request.model).toBe(getModelForRole("aiGrading"));
  expect(request.messages[1].content).toContain('"weight":60');
  expect(request.response_format.json_schema.schema.required).not.toContain("correctnessPoints");
});


it("derives partial credit from the two validated awards", async () => {
  const deficit = "חסר סינון לשנת הלידה שהוקצתה.";
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, correctnessPoints: 5.5, stylePoints: 1.5, comment: " " + deficit + " " }));
  await expect(evaluateAnswer(input)).resolves.toMatchObject({ score: 7, comment: deficit });
});

it("requires the model total when the rubric is generic", async () => {
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit }));
  await expect(evaluateAnswer({ ...input, gradingProfile: undefined, rubricCriteria: [] })).rejects.toThrow("score");
});

it("accepts an empty full-credit comment for a calibrated question", async () => {
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, comment: "" }));
  await expect(evaluateAnswer(input)).resolves.toMatchObject({ score: 10, comment: "" });
});

it.each([{ answerType: "relational_algebra" }, { homeworkType: "relational_algebra" }] as const)(
  "uses the algebra prompt and actual maximum for %j", async routing => {
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, score: 4 }));
  await expect(evaluateAnswer({ ...input, maxPoints: 4, gradingProfile: undefined, ...routing }))
    .resolves.toMatchObject({ score: 4, comment: "" });
  expect(mockCreate.mock.calls[0][0].messages[1].content).toContain("Question in relational algebra");
});

const novemberSet = "6af5ba685ee3b6532e362b4e";
const weightedQuestion: Question = {
  id: "6af5e4385d3808b8c04daff0", prompt: "שאלה 8", instructions: "Tokyo",
  points: 8, gradingPolicy: "hw1-2026-11-24-weighted", maxAttempts: 3,
  expectedResultSchema: [], gradingRubric: input.rubricCriteria,
};

it.each([
  { max: 8, correctness: 6.5, style: 2, final: 5.3 },
  { max: 10, correctness: 6.5, style: 2, final: 7 },
  { max: 12, correctness: 6.5, style: 2, final: 8.7 },
  { max: 12, correctness: 8, style: 2, final: 12 },
  { max: 8, correctness: 0, style: 0, final: 0 },
])("grades the original 8+2 rubric, then applies the explicit HW1 policy once: %j", async ({max, correctness, style, final}) => {
  const question = { ...weightedQuestion, points: max };
  const studentAnswer = { sql: "SELECT First_name FROM Employees" };
  const raw = correctness + style;
  const comment = raw === 10 ? "" : "חסר סינון לעיר טוקיו.";
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, correctnessPoints: correctness, stylePoints: style, comment }));
  const gradingInput = buildGradingInput(novemberSet, question, studentAnswer);
  const result = await evaluateAnswer(gradingInput);
  expect(mockCreate.mock.calls[0][0].messages[1].content).toContain("Maximum score: 10");
  expect(mockCreate.mock.calls[0][0].messages[1].content).toContain("correctnessPoints out of 8");
  expect(mockCreate.mock.calls[0][0].messages[1].content).toContain("stylePoints out of 2");
  expect(result).toMatchObject({ score: final, comment, scoreAdjustment: {
    policy: question.gradingPolicy, originalScore: raw, originalMax: 10, maxPoints: max,
  } });
  const submission = { answers: { [question.id]: studentAnswer } } as Submission;
  const { answers, overallScore } = makeGradedAnswers(submission, [result], [gradingInput]);
  expect(overallScore).toBe(final);
  expect(answers[question.id].feedback).toMatchObject({
    score: final, instructorNotes: comment, scoreAdjustment: result.scoreAdjustment,
    michaelEvaluation: { score: raw, comment },
    rubricBreakdown: [{ criterionId: "r-a", earned: correctness }, { criterionId: "r-b", earned: style }],
  });
});

it("enables adjustment only for a flagged November assignment question and rejects unrendered variables", () => {
  const answer = { sql: "SELECT 1" };
  expect(buildGradingInput("other-set", weightedQuestion, answer).gradingPolicy).toBeUndefined();
  expect(buildGradingInput(novemberSet, { ...weightedQuestion, gradingPolicy: undefined }, answer).gradingPolicy).toBeUndefined();
  expect(buildGradingInput(novemberSet, { ...weightedQuestion, id: "new-question" }, answer).gradingPolicy).toBeUndefined();
  const variant = { ...weightedQuestion, id: "student-instance", templateId: weightedQuestion.id };
  expect(buildGradingInput(novemberSet, variant, answer)).toMatchObject({ questionId: "student-instance", gradingPolicy: weightedQuestion.gradingPolicy, maxPoints: 8 });
  expect(() => buildGradingInput(novemberSet, { ...variant, instructions: "{{city}}" }, answer)).toThrow("rendered");
});
