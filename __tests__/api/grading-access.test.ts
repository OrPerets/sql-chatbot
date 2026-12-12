/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST as applyGrade } from "@/app/api/grading/ai-evaluate/route";
import { POST as previewGrade } from "@/app/api/grading/test-ai/route";
import { POST as publishGrades } from "@/app/api/homework/[setId]/publish-grades/route";
import { POST as exportGrades } from "@/app/api/homework/export-grades/route";
import { POST as gradeOne } from "@/app/api/submissions/by-id/[submissionId]/grade/route";
import { POST as gradeBatch } from "@/app/api/submissions/grade-batch/route";
import { GET as submissions } from "@/app/api/submissions/[setId]/route";
import { GET as review } from "@/app/api/submissions/by-id/[submissionId]/route";
import { GET as progress } from "@/app/api/submissions/by-id/[submissionId]/progress/route";
import { GET as tables } from "@/app/api/submissions/by-id/[submissionId]/table-data/route";
import * as comments from "@/app/api/comment-bank/route";
import * as analyses from "@/app/api/homework/[setId]/analyze-batch/route";
import { POST as assignedQuestions } from "@/app/api/homework/[setId]/questions/student/route";
import { GET as insights } from "@/app/api/analytics/question/stats/route";
import { GET as pdf } from "@/app/api/submissions/by-id/[submissionId]/pdf/route";
import { GET as analyze } from "@/app/api/submissions/[setId]/analyze/route";
import { POST as reset } from "@/app/api/submissions/[setId]/reset/route";
import { POST as save } from "@/app/api/submissions/[setId]/save-draft/route";
import { POST as submit } from "@/app/api/submissions/[setId]/submit/route";
import { POST as legacyWrite } from "@/app/api/submissions/[setId]/route";
import { POST as sql } from "@/app/api/sql/execute/route";
import { reopenHomeworkSubmission } from "@/lib/admin-homework-management";
import { evaluateAnswer } from "@/lib/ai-grading";
import { connectToDatabase, executeWithRetry } from "@/lib/database";
import { getHomeworkSetById } from "@/lib/homework";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/session-auth";
import { getSubmissionById, getSubmissionForStudent, getSubmissionSummaries, getSubmissionsService, getSubmissionsByHomeworkSet, gradeSubmission, gradeSubmissions, saveSubmissionDraft, submitSubmission, executeSqlForSubmission } from "@/lib/submissions";
import { getRenderedQuestionsForStudent } from "@/lib/student-questions";
import { generateSubmissionPdf } from "@/lib/submission-pdf";
import type { HomeworkSet, Submission } from "@/app/homework/types";

const mockLookup = jest.fn();
jest.mock("@/lib/learner-identity", () => ({ resolveLearnerIdentity: (...args: unknown[]) => mockLookup(...args) }));
jest.mock("@/lib/student-questions");
jest.mock("@/lib/submission-pdf", () => ({ generateSubmissionPdf: jest.fn() }));
jest.mock("@/app/utils/email-service", () => ({ sendEmail: jest.fn() }));
jest.mock("@/lib/admin-homework-management", () => ({ reopenHomeworkSubmission: jest.fn() }));
jest.mock("@/lib/submissions");
jest.mock("@/lib/homework");
jest.mock("@/lib/ai-grading", () => ({ evaluateAnswer: jest.fn() }));
jest.mock("@/lib/database", () => ({ connectToDatabase: jest.fn(), executeWithRetry: jest.fn(), COLLECTIONS: {} }));
jest.mock("@/lib/ai-analysis", () => ({ getAIAnalysisService: jest.fn() }));
jest.mock("@/lib/analysis-service", () => ({ getAnalysisService: jest.fn() }));
jest.mock("@/lib/excel-export", () => ({ generateHomeworkGradesExcelBuffer: jest.fn() }));

const set = { params: Promise.resolve({ setId: "hw" }) };
const submission = { params: Promise.resolve({ submissionId: "sub" }) };
const routes: Array<[string, (request: NextRequest) => Promise<Response>]> = [
  ["reopen submission", request => reset(request, set)],
  ["manual grade", request => gradeOne(request, submission)],
  ["batch grade", gradeBatch],
  ["AI grade", applyGrade],
  ["AI preview", previewGrade],
  ["publish grades", request => publishGrades(request, set)],
  ["export grades", exportGrades],
  ["builder cohort", request => submissions(request, set)],
  ["review", request => review(request, submission)],
  ["progress", request => progress(request, submission)],
  ["table data", request => tables(request, submission)],
  ["comments", comments.GET],
  ["create comment", comments.POST],
  ["edit comment", comments.PUT],
  ["remove comment", comments.DELETE],
  ["cohort analysis", request => analyses.POST(request, set)],
  ["cohort analysis history", request => analyses.GET(request, set)],
  ["assigned questions", request => assignedQuestions(request, set)],
  ["question insights", insights],
];

const example: Submission = {
  id: "sub", studentId: "student", homeworkSetId: "hw", attemptNumber: 1,
  status: "submitted", overallScore: 0, createdAt: "2026-01-01", answers: {},
};

async function requestFor(role: "guest" | "student" | "admin" | "instructor", url: string, body?: object) {
  const headers = new Headers();
  if (role !== "guest") {
    const email = role + "@example.test";
    const token = await createSessionToken({ userId: role, email, role });
    headers.set("cookie", SESSION_COOKIE_NAME + "=" + token);
    mockLookup.mockResolvedValue({ canonicalId: role, user: { id: role, role, email } });
  }
  return new NextRequest("http://localhost" + url, {
    method: body ? "POST" : "GET", headers, ...(body && { body: JSON.stringify(body) }),
  });
}

beforeEach(() => jest.clearAllMocks());

describe.each(["guest", "student"] as const)("%s access to grading", role => {
  it.each(routes)("rejects %s before reading homework or changing grades", async (_, handle) => {
    const request = await requestFor(role, "/?role=builder&include=details", {});
    const readBody = jest.spyOn(request, "json");
    expect((await handle(request)).status).toBe(403);
    expect(readBody).not.toHaveBeenCalled();
    for (const operation of [connectToDatabase, getHomeworkSetById, getSubmissionsByHomeworkSet, getSubmissionById, gradeSubmission, gradeSubmissions, evaluateAnswer, getSubmissionSummaries]) {
      expect(operation).not.toHaveBeenCalled();
    }
  });
});

it.each(["instructor", "admin"] as const)("allows %s to review, grade, preview and publish", async role => {
  jest.mocked(getSubmissionById).mockResolvedValue(example);
  jest.mocked(gradeSubmission).mockResolvedValue(example);
  jest.mocked(gradeSubmissions).mockResolvedValue([example]);
  jest.mocked(getSubmissionSummaries).mockResolvedValue([]);
  jest.mocked(getHomeworkSetById).mockResolvedValue(null);

  const draft = { action: "draft", expectedStatus: "submitted", expectedUpdatedAt: null, attemptNumber: 1, feedback: {} };
  expect((await review(await requestFor(role, "/"), submission)).status).toBe(200);
  expect((await gradeOne(await requestFor(role, "/", draft), submission)).status).toBe(200);
  expect((await gradeBatch(await requestFor(role, "/", { updates: [{ submissionId: "sub", updates: draft }] }))).status).toBe(200);
  expect((await publishGrades(await requestFor(role, "/", {}), set)).status).toBe(200);
  expect((await applyGrade(await requestFor(role, "/", { homeworkSetId: "hw", submissionIds: ["sub"] }))).status).toBe(404);
  expect((await previewGrade(await requestFor(role, "/", { homeworkSetId: "hw", questionId: "q" }))).status).toBe(404);
  expect(getHomeworkSetById).toHaveBeenCalledTimes(2);
  expect(getSubmissionSummaries).toHaveBeenCalledWith("hw", undefined);
});

it("uses the selected cohort for grading lists, preview samples, and detailed exports", async () => {
  jest.mocked(executeWithRetry).mockResolvedValue({ attempts: [{ id: "current" }] });
  jest.mocked(getSubmissionSummaries).mockResolvedValue([]);
  jest.mocked(getSubmissionsByHomeworkSet).mockResolvedValue([]);
  const scope = "/?role=builder&year=2026&semester=2";
  expect((await submissions(await requestFor("instructor", scope), set)).status).toBe(200);
  expect((await submissions(await requestFor("instructor", scope + "&include=details"), set)).status).toBe(200);
  expect((await publishGrades(await requestFor("instructor", scope, {}), set)).status).toBe(200);
  await previewGrade(await requestFor("instructor", scope, { homeworkSetId: "hw", questionId: "q" }));
  expect(getSubmissionSummaries).toHaveBeenCalledTimes(3);
  for (const [, cohort] of jest.mocked(getSubmissionSummaries).mock.calls) expect(cohort).toEqual(new Set(["current"]));
  expect(getSubmissionsByHomeworkSet).toHaveBeenCalledWith("hw", false, new Set(["current"]));
  expect((await submissions(await requestFor("instructor", "/?role=builder&year=2026"), set)).status).toBe(400);
});

it("rejects stale scoped submission links and edits before individual or batch grading begins", async () => {
  jest.mocked(executeWithRetry).mockResolvedValue({ attempts: [{ id: "current" }] });
  const url = "/?setId=hw&year=2026&semester=2";
  const draft = { action: "draft", expectedStatus: "submitted", expectedUpdatedAt: null, attemptNumber: 1, feedback: {} };
  expect((await review(await requestFor("instructor", url + "&releasePreview=1"), submission)).status).toBe(404);
  expect((await gradeOne(await requestFor("instructor", url, draft), submission)).status).toBe(404);
  expect((await gradeBatch(await requestFor("instructor", url, { updates: [
    { submissionId: "current", updates: draft }, { submissionId: "sub", updates: draft },
  ] }))).status).toBe(404);
  expect((await applyGrade(await requestFor("instructor", url, { homeworkSetId: "hw", submissionIds: ["sub"] }))).status).toBe(404);
  for (const operation of [getSubmissionById, gradeSubmission, gradeSubmissions, evaluateAnswer]) {
    expect(operation).not.toHaveBeenCalled();
  }
});

it("retains the runner's own submission read", async () => {
  jest.mocked(getSubmissionForStudent).mockResolvedValue(example);
  const response = await submissions(await requestFor("student", "/?studentId=student"), set);
  expect(response.status).toBe(200);
  expect(getSubmissionForStudent).toHaveBeenCalledWith("hw", "student");
  expect(getSubmissionsByHomeworkSet).not.toHaveBeenCalled();
});

const studentActions: Array<[string, (request: NextRequest) => Promise<Response>]> = [
  ["student submission", req => submissions(req, set)],
  ["student draft", req => save(req, set)],
  ["student submit", req => submit(req, set)],
  ["legacy student draft", req => legacyWrite(req, set)],
  ["student SQL", sql],
];

it.each(studentActions)("binds %s to the signed-in account", async (_, handle) => {
  for (const [role, expected] of [["guest", 401], ["student", 403]] as const) {
    const req = await requestFor(role, "/?studentId=other", { studentId: "other", action: "save_draft" });
    expect((await handle(req)).status).toBe(expected);
  }
  for (const operation of [getSubmissionForStudent, getHomeworkSetById, saveSubmissionDraft, submitSubmission, executeSqlForSubmission]) {
    expect(operation).not.toHaveBeenCalled();
  }
});

it("resolves a legacy email identifier from the current database account", async () => {
  jest.mocked(getSubmissionForStudent).mockResolvedValue(example);
  const response = await submissions(await requestFor("student", "/?studentId=STUDENT%40EXAMPLE.TEST"), set);
  expect(response.status).toBe(200);
  expect(getSubmissionForStudent).toHaveBeenCalledWith("hw", "student@example.test");
});

it("requires a current staff role even when a previously issued session had instructor access", async () => {
  const request = await requestFor("instructor", "/", {});
  mockLookup.mockResolvedValue({ canonicalId: "instructor", user: { id: "instructor", role: "student", email: "instructor@example.test" } });
  expect((await applyGrade(request)).status).toBe(403);
  expect(getHomeworkSetById).not.toHaveBeenCalled();
});

it("limits learner PDF and analysis lookups by the current owner's aliases", async () => {
  const access = { studentIds: ["student", "student@example.test"] };
  jest.mocked(getSubmissionById).mockResolvedValue(null);
  const service = { getSubmissionById: jest.fn().mockResolvedValue(null) };
  jest.mocked(getSubmissionsService).mockResolvedValue(service as unknown as Awaited<ReturnType<typeof getSubmissionsService>>);
  expect((await pdf(await requestFor("guest", "/"), submission)).status).toBe(401);
  expect(getSubmissionById).not.toHaveBeenCalled();
  expect((await pdf(await requestFor("student", "/"), submission)).status).toBe(404);
  expect(getSubmissionById).toHaveBeenCalledWith("sub", false, access);
  expect((await analyze(await requestFor("student", "/?submissionId=sub"), set)).status).toBe(404);
  expect(service.getSubmissionById).toHaveBeenCalledWith("sub", false, { ...access, homeworkSetId: "hw" });
  expect((await analyze(await requestFor("student", "/"), set)).status).toBe(403);
  expect((await analyze(await requestFor("student", "/?studentId=other"), set)).status).toBe(403);
});

it("applies the owner constraint alongside either stored submission ID", async () => {
  const { SubmissionsService } = jest.requireActual<typeof import("@/lib/submissions")>("@/lib/submissions");
  const findOne = jest.fn().mockResolvedValue(null);
  const db = { collection: () => ({ findOne }) } as unknown as import("mongodb").Db;
  await new SubmissionsService(db).getSubmissionById("submission-id", false, { studentIds: ["my-id", "my-email"] });
  expect(findOne).toHaveBeenCalledWith({ $or: [{ id: "submission-id" }], studentId: { $in: ["my-id", "my-email"] } });
});

it("executes a learner's current SQL attempt using their verified student ID", async () => {
  const attempt = { setId: "hw", questionId: "q", submissionId: "sub", sql: "SELECT 1", attemptNumber: 1, studentId: "student" };
  jest.mocked(executeSqlForSubmission).mockResolvedValue({ columns: ["one"], rows: [{ one: 1 }], executionMs: 1, truncated: false });
  const response = await sql(await requestFor("student", "/", attempt));
  expect(response.status).toBe(200);
  expect(executeSqlForSubmission).toHaveBeenCalledWith(attempt);
});

it("uses the existing audited admin action to reopen a submission", async () => {
  jest.mocked(reopenHomeworkSubmission).mockResolvedValue({ ...example, status: "in_progress" });
  expect((await reset(await requestFor("instructor", "/", { studentId: "student" }), set)).status).toBe(403);
  expect(reopenHomeworkSubmission).not.toHaveBeenCalled();
  expect((await reset(await requestFor("admin", "/", { studentId: "student" }), set)).status).toBe(200);
  expect(reopenHomeworkSubmission).toHaveBeenCalledWith("hw", "student", "admin@example.test");
});

it("returns the signed-in learner's PDF without generating new questions", async () => {
  jest.mocked(getSubmissionById).mockResolvedValue(example);
  jest.mocked(getHomeworkSetById).mockResolvedValue({ id: "hw" } as HomeworkSet);
  jest.mocked(getRenderedQuestionsForStudent).mockResolvedValue([]);
  jest.mocked(generateSubmissionPdf).mockResolvedValue(Buffer.from("fixture PDF"));
  const response = await pdf(await requestFor("student", "/"), submission);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(getRenderedQuestionsForStudent).toHaveBeenCalledWith("hw", "student", { createMissingInstances: false, answerQuestionIds: [] });
});

it("keeps SQL preview mode staff-only", async () => {
  const req = await requestFor("student", "/", { setId: "hw", submissionId: "sub", studentId: "student", preview: true });
  expect((await sql(req)).status).toBe(403);
  expect(executeSqlForSubmission).not.toHaveBeenCalled();
});
