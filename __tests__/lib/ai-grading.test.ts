/**
 * @jest-environment node
 */

import { evaluateAnswer, evaluateSubmission, type AIGradingInput } from "@/lib/ai-grading";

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

it("uses the actual maximum to suppress generated comments on full-credit algebra answers", async () => {
  mockCreate.mockResolvedValueOnce(respond({ ...fullCredit, score: 4 }));
  await expect(evaluateAnswer({ ...input, maxPoints: 4, gradingProfile: undefined, answerType: "relational_algebra" }))
    .resolves.toMatchObject({ score: 4, comment: "" });
});
