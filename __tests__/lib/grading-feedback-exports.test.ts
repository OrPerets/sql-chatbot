/**
 * @jest-environment node
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { launch } from "puppeteer-core";
import { buildHomeworkGradesWorkbook } from "@/lib/excel-export";
import { generateSubmissionPdf, generateSubmissionPdfWithFeedback } from "@/lib/submission-pdf";
import type { HomeworkSet, Question, Submission } from "@/app/homework/types";

jest.mock("puppeteer-core", () => ({ launch: jest.fn() }));
jest.mock("puppeteer", () => ({ executablePath: async () => "/test/chrome" }));
jest.mock("@sparticuz/chromium", () => ({
  __esModule: true,
  default: { executablePath: async () => "/test/lambda-chromium", args: ["--headless-shell"] },
}));

const marks = [10, 7.5, 0, undefined, 11, 8];
const questions = marks.map((_, i) => ({ id: `q${i}`, prompt: `Question ${i + 1}`, points: 10 } as Question));
const notes = ["Full-credit praise", "Check the salary conversion", "Missing join condition", "Unscored note", "Bonus note", "Original full-credit praise"];
const submission = {
  id: "s", studentId: "student", status: "graded", overallScore: 36.5,
  answers: Object.fromEntries(questions.map((q, i) => [q.id, {
    sql: "SELECT salary FROM employees",
    feedback: {
      questionId: q.id, score: marks[i], instructorNotes: notes[i], rubricBreakdown: [],
      ...(i === 5 && { michaelEvaluation: { score: 10, comment: notes[i], confidence: 99, queryCorrectness: 100, outputCorrectness: 100 } }),
    },
  }])),
} as Submission;

function exportedRow(questions: Question[], submission: Submission) {
  const workbook = buildHomeworkGradesWorkbook({ homeworkTitle: "Homework", questions, submissions: [submission] });
  const row = workbook.worksheets[0].getRow(2);
  return Array.from({ length: row.cellCount }, (_, index) => row.getCell(index + 1).value);
}

it("exports comments only for deductions in both Excel comment fields and the student report", () => {
  const row = exportedRow(questions, submission);
  expect(row.slice(3, 15)).toEqual([10, "", 7.5, notes[1], 0, notes[2], "", "", 11, "", 8, ""]);
  expect(row.at(-1)).toContain(`7.5/10) - ${notes[1]}`);
  expect(row.at(-1)).toContain(`0/10) - ${notes[2]}`);
  for (const index of [0, 3, 4, 5]) expect(row.at(-1)).not.toContain(notes[index]);
});

async function pdfHtml(submission: Submission, questions: Question[]): Promise<string> {
  const setContent = jest.fn();
  jest.mocked(launch).mockResolvedValue({
    newPage: async () => ({ setContent, pdf: async () => Buffer.from("PDF") }),
    close: async () => undefined,
  } as unknown as Awaited<ReturnType<typeof launch>>);
  await generateSubmissionPdfWithFeedback({ homework: { title: "Homework" } as HomeworkSet, submission, questions });
  return setContent.mock.calls[0][0];
}

it("uses the packaged Chromium executable and arguments for a serverless submission PDF", async () => {
  const original = process.env.VERCEL;
  process.env.VERCEL = "1";
  const close = jest.fn();
  jest.mocked(launch).mockResolvedValue({
    newPage: async () => ({ setContent: jest.fn(), pdf: async () => Buffer.from("PDF") }),
    close,
  } as unknown as Awaited<ReturnType<typeof launch>>);
  try {
    const pdf = await generateSubmissionPdf({ homework: { title: "Homework" } as HomeworkSet, submission, questions });
    expect(pdf).toEqual(Buffer.from("PDF"));
    expect(launch).toHaveBeenLastCalledWith({
      executablePath: "/test/lambda-chromium", args: ["--headless-shell"], headless: true,
    });
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    if (original === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = original;
  }
});

it("keeps all awarded scores in the graded PDF and includes only comments for deducted points", async () => {
  const html = await pdfHtml(submission, questions);
  expect(html).toContain("10/10");
  expect(html).toContain("7.5/10");
  expect(html).toContain("0/10");
  expect(html).toContain(notes[1]);
  expect(html).toContain(notes[2]);
  for (const index of [0, 3, 4, 5]) expect(html).not.toContain(notes[index]);
});

it("exports the weighting and instructor override once per answer with the exact decimal total", async () => {
  const qs = [ { ...questions[0], points: 8 }, { ...questions[1], points: 12 } ];
  const scoreAdjustment = { policy: "hw1-2026-11-24-weighted", originalScore: 8.5, originalMax: 10,
    weightedScore: 6.8, maxPoints: 8, deduction: 1.5 } as const;
  const record = { ...submission, overallScore: undefined, answers: {
    q0: { sql: "SELECT 1", feedback: { questionId: "q0", score: 5.6, rubricBreakdown: [], scoreAdjustment, instructorNotes: "Missing a condition" } },
    q1: { sql: "SELECT 2", feedback: { questionId: "q1", score: 2.3, rubricBreakdown: [] } },
  }};
  const row = exportedRow(qs, record);
  expect(row.at(-2)).toBe(7.9);
  const html = await pdfHtml(record, qs);
  expect(html).toContain("7.9/20");
  for (const report of [row[4], row.at(-1), html]) {
    expect(String(report).match(/Missing a condition/g)).toHaveLength(1);
    expect(String(report).match(/1\.5 נק׳/g)).toHaveLength(1);
    expect(report).toContain("5.3 מתוך 8");
    expect(report).toContain("5.6 מתוך 8");
  }
});
