import { MongoClient, ObjectId } from "mongodb";
import { expect, test as base } from "@playwright/test";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../lib/session-auth";

const test = base.extend<{ reviewer: { userId: string; email: string } }>({
  reviewer: async ({ baseURL }, use) => {
    const uri = process.env.GRADING_E2E_MONGODB_URI;
    const database = "sql_chatbot_grading_test";
    if (!uri || !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(uri) ||
        uri !== process.env.MONGODB_URI || process.env.DB_NAME !== database ||
        !baseURL || !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname)) {
      throw new Error("Set GRADING_E2E_MONGODB_URI and MONGODB_URI to the same loopback test server, and DB_NAME=sql_chatbot_grading_test.");
    }
    const mongo = new MongoClient(uri, {serverSelectionTimeoutMS: 5000});
    const _id = new ObjectId();
    const userId = _id.toHexString();
    const email = `reviewer-${userId}@example.test`;
    const users = mongo.db(database).collection("users");
    try {
      await users.insertOne({_id, id: userId, email, role:"admin", credentialVersion:0});
      await use({userId, email});
    } finally {
      try { await users.deleteOne({_id, id: userId, email}); }
      finally { await mongo.close(); }
    }
  },
});

const setId = "grading-workspace-fixture";
const homework = { id: setId, title: "SQL practice", courseId: "DB101", dueAt: "2026-11-24T21:59:00Z", questionOrder: ["q1", "q2"] };
const cityInstructions = "Return cities in Japan.";
const citySql = "SELECT City FROM Locations WHERE Country = 'Japan'";
const questions = ["Employee names", "Cities by country"].map((prompt, i) => ({
  id: homework.questionOrder[i], prompt, instructions: i ? cityInstructions : "Return employee names.", points: 10, gradingRubric: [], expectedResultSchema: [],
}));
const submissions = ["graded", "submitted"].map((status, i) => ({
  id: `s${i}`, studentId: `student${i}`, studentName: ["Alex", "Sam"][i], homeworkSetId: setId, status,
  overallScore: i ? 0 : 8, attemptNumber: 1, progress: i ? 1 : 0.5, submittedAt: "2026-11-24T10:00:00Z",
  answers: {
    q1: { sql: "SELECT name FROM Employees", feedback: { score: i ? 0 : 8, rubricBreakdown: [] } },
    ...(i ? { q2: { sql: citySql } } : {}),
  },
}));

test.use({ locale: "en-US", serviceWorkers: "block" });

test("navigates grading views, secondary actions and a read-only Michael preview", async ({ context, page, baseURL, reviewer }) => {
  const session = await createSessionToken({
    ...reviewer,
    role: "admin",
    ttlSeconds: 300,
  });
  await context.addCookies([
    { name: "michael-locale", value: "en", url: baseURL! },
    { name: SESSION_COOKIE_NAME, value: session, url: baseURL!, httpOnly: true },
  ]);
  const writes: string[] = [];
  const previewed: string[] = [];
  await page.route("**/api/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === "POST" && path === "/api/grading/test-ai") {
      const { questionId } = req.postDataJSON();
      previewed.push(questionId);
      return route.fulfill({ json: { success: true, questionId, questionPrompt: questions[1].prompt, results: [{
        submissionId: "s1", studentId: "student1", studentName: "Sam", questionPrompt: questions[1].prompt,
        questionInstructions: cityInstructions, sql: citySql,
        result: { score: 10, comment: "Correct country filter.", confidence: 95, breakdown: { queryCorrectness: 100, outputCorrectness: 100 } },
      }] } });
    }
    if (req.method() === "POST" && path === `/api/homework/${setId}/questions/student`) {
      return route.fulfill({ json: Object.fromEntries(submissions.map(s => [s.studentId, questions])) });
    }
    if (req.method() !== "GET") {
      writes.push(`${req.method()} ${path}`);
      return route.abort();
    }
    if (path === `/api/homework/${setId}`) return route.fulfill({ json: homework });
    if (path.startsWith(`/api/homework/${setId}/questions`)) return route.fulfill({ json: questions });
    if (path === `/api/submissions/${setId}`) return route.fulfill({ json: submissions });
    const submission = submissions.find(s => path === `/api/submissions/by-id/${s.id}`);
    if (submission) return route.fulfill({ json: submission });
    if (path.endsWith("/progress") || path === "/api/comment-bank") return route.fulfill({ json: [] });
    if (path === "/api/analytics/question/stats") return route.fulfill({ json: { stats: [] } });
    return route.fulfill({ status: 404, json: { error: "Unknown fixture endpoint" } });
  });

  await page.goto(`/homework/builder/${setId}/grade`);
  await expect(page.getByRole("heading", { name: homework.title })).toBeVisible();
  const modes = page.getByRole("navigation", { name: "Grading view" });
  await expect(modes.getByRole("button", { name: "By student" })).toHaveAttribute("aria-pressed", "true");
  await modes.getByRole("button", { name: "By question" }).click();
  await expect(page.getByRole("complementary", { name: "Questions" })).toBeVisible();
  await modes.getByRole("button", { name: "Grade insights" }).click();
  await expect(page.getByRole("heading", { name: "Grade insights", exact: true })).toBeVisible();
  await modes.getByRole("button", { name: "By student" }).click();
  await expect(page.getByRole("complementary", { name: "Submissions" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const more = page.getByRole("button", { name: "More actions" });
  const publish = page.getByRole("button", { name: "Check finalized grades" });
  await expect(publish).toBeHidden();
  await more.click();
  await expect(publish).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(publish).toBeHidden();

  const preview = page.getByRole("button", { name: "Preview with Michael" });
  await preview.click();
  const dialog = page.getByRole("dialog", { name: "Preview Michael’s grading" });
  const question = dialog.getByRole("combobox", { name: "Question to preview" });
  await question.selectOption("q2");
  await dialog.getByRole("button", { name: "Run preview" }).click();
  await dialog.getByText("Question, answer and scoring details").click();
  await expect(dialog.getByText("Correct country filter.")).toHaveCount(0);
  await expect(dialog.getByText("Return cities in Japan.")).toBeVisible();
  await dialog.getByRole("button", { name: "Choose another question" }).click();
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(previewed).toEqual(["q2"]);
  expect(writes).toEqual([]);
});
