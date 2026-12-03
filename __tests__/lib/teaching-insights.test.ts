import {
  teachingQuestions,
  templateOnlyQuestions,
} from "@/lib/teaching-insights";
import type { CohortAttempt } from "@/lib/lecturer-attempts";
import type { SqlAnswer, Submission } from "@/app/homework/types";

const question = {
  id: "left-join",
  points: 10,
  prompt: "הציגו גם לקוחות ללא הזמנות",
};
const attempt = (
  id: string,
  status: CohortAttempt["status"],
): CohortAttempt => ({
  id,
  studentId: id,
  setId: "joins",
  email: id + "@example.invalid",
  status,
  hasDraft: false,
});
const student = (id: string) => ({
  id,
  name: "שם " + id,
  aliases: [id, id + "@example.invalid"],
});
const answer = (id: string, score: number): SqlAnswer => ({
  sql: "SELECT 1",
  feedback: { questionId: id, score, rubricBreakdown: [] },
});
const submission = (
  id: string,
  points: number,
): Pick<Submission, "answers" | "releasedFeedback"> => ({
  answers: { [id]: answer(id, points) },
});

it("includes graded zeroes, ignores draft scores, and retains submission and answer identities", () => {
  const attempts = [
    attempt("zero", "graded"),
    attempt("full", "graded"),
    attempt("draft", "submitted"),
    attempt("blank", "submitted"),
  ];
  const responses = new Map([
    ["zero", submission(question.id, 0)],
    ["full", submission(question.id, 10)],
    ["draft", submission(question.id, 6)],
  ]);
  const [result] = teachingQuestions(
    [question],
    attempts,
    [student("zero")],
    responses,
    [],
  );
  expect(result).toMatchObject({ assessed: 2, deductions: 1 });
  expect(
    result.rows.map((r) => [
      r.student,
      r.submissionId,
      r.questionId,
      r.earned,
      r.answered,
    ]),
  ).toEqual([
    ["שם zero", "zero", question.id, 0, true],
    ["full@example.invalid", "full", question.id, 10, true],
    ["draft@example.invalid", "draft", question.id, null, true],
    ["blank@example.invalid", "blank", question.id, null, false],
  ]);
});

it("normalizes mixed regular, generated and older template-keyed answers, including released scoring weights", () => {
  const attempts = ["generated", "legacy", "old-template"].map((id) =>
    attempt(id, "graded"),
  );
  const responses = new Map([
    [
      "generated",
      {
        ...submission("instance-A", 10),
        releasedFeedback: {
          score: 7,
          questions: [
            { id: "instance-A", prompt: "", score: 7, maxPoints: 12, note: "" },
          ],
        },
      },
    ],
    ["legacy", submission(question.id, 10)],
    ["old-template", submission("template", 8)],
  ]);
  const instances = [
    {
      id: "instance-A",
      studentId: "generated@example.invalid",
      templateId: "template",
      points: 12,
    },
    {
      id: "newer-instance",
      studentId: "legacy",
      templateId: "template",
      points: 20,
    },
    {
      id: "instance-C",
      studentId: "old-template",
      templateId: "template",
      points: 8,
    },
  ];
  const [result] = teachingQuestions(
    [{ ...question, templateId: "template" }],
    attempts,
    attempts.map((a) => student(a.id)),
    responses,
    instances,
  );
  expect(result).toMatchObject({ id: question.id, assessed: 3, deductions: 1 });
  expect(result.rows.map((r) => [r.questionId, r.earned, r.points])).toEqual([
    ["instance-A", 7, 12],
    [question.id, 10, 10],
    ["template", 8, 8],
  ]);
});

it("includes ordered template-only assignments and keeps each learner's own question and points", () => {
  const instances = [
    { id: "v1", templateId: "T", studentId: "a", points: 6 },
    { id: "v2", templateId: "T", studentId: "b@example.invalid", points: 8 },
    { id: "outside", templateId: "T", studentId: "unrelated", points: 42 },
  ];
  const questions = templateOnlyQuestions(
    ["T", "retired"],
    [{ id: "T", name: "צירוף אישי", points: 10 }],
    instances,
  );
  const results = teachingQuestions(
    questions,
    ["a", "b", "c"].map((id) => attempt(id, "graded")),
    ["a", "b", "c"].map(student),
    new Map([
      ["a", submission("v1", 6)],
      ["b", submission("v2", 3)],
      ["c", submission("outside", 42)],
    ]),
    instances,
  );
  expect(results.map((q) => q.id)).toEqual(["T", "retired"]);
  expect(results[0]).toMatchObject({
    prompt: "צירוף אישי",
    assessed: 2,
    deductions: 1,
  });
  expect(
    results[0].rows.map((r) => [r.questionId, r.earned, r.points]),
  ).toEqual([
    ["v1", 6, 6],
    ["v2", 3, 8],
    [null, null, 10],
  ]);
  expect(results[1].rows.every((r) => r.questionId === null)).toBe(true);
  expect(templateOnlyQuestions([], [], instances).map((q) => q.id)).toEqual([
    "T",
  ]);
});

it("counts one recorded answer once when two assignment entries reference the same template", () => {
  const questions = [question, { ...question, id: "duplicate" }].map((q) => ({
    ...q,
    templateId: "T",
  }));
  const results = teachingQuestions(
    questions,
    [attempt("a", "graded")],
    [student("a")],
    new Map([["a", submission("v", 4)]]),
    [{ id: "v", studentId: "a", templateId: "T", points: 5 }],
  );
  expect(results.map((q) => q.assessed)).toEqual([1, 0]);
});
