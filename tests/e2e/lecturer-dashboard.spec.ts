import { randomBytes } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";
import { expect, test } from "@playwright/test";
import { hashPassword } from "../../lib/password-credentials";

test("a scoped lecturer queue opens the matching roster and next submission", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  const uri = process.env.GRADING_E2E_MONGODB_URI;
  const dbName = "sql_chatbot_grading_test";
  if (
    !uri ||
    !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(uri) ||
    uri !== process.env.MONGODB_URI ||
    process.env.DB_NAME !== dbName ||
    !baseURL ||
    !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)
  ) {
    throw new Error("An isolated loopback grading test server and database are required.");
  }
  test.setTimeout(100_000);
  const mongo = new MongoClient(uri);
  const db = mongo.db(dbName);
  const setId = new ObjectId();
  const legacySet = "assignment-" + setId;
  const title = "תרגיל 3 · צירופי טבלאות";
  const students = Array.from({ length: 6 }, (_, i) => {
    const _id = new ObjectId();
    return {
      _id,
      id: "student-" + _id,
      email: _id + "@example.test",
      name: "סטודנט " + (i + 1),
      year: i === 5 ? 2025 : 2026,
      semester: i === 1 ? "2" : i === 2 ? "B" : 2,
      role: "student",
    };
  });
  const password = randomBytes(24).toString("hex");
  const adminId = new ObjectId();
  const email = adminId + "@example.test";
  const question = new ObjectId();
  const studentSql = [
    "SELECT c.name, COUNT(o.id) AS orders",
    "FROM customers c",
    "JOIN orders o ON o.customer_id = c.id",
    "GROUP BY c.name",
  ].join("\n");
  const now = new Date().toISOString();
  const past = new Date(Date.now() - 86400000).toISOString();
  const future = new Date(Date.now() + 86400000).toISOString();
  const attempts = [
    {
      studentId: students[0].email,
      homeworkSetId: legacySet,
      status: "submitted",
      attemptNumber: 1,
    },
    {
      studentId: students[0]._id.toString(),
      homeworkSetId: setId.toString(),
      status: "submitted",
      attemptNumber: 2,
    },
    {
      studentId: students[1].id,
      homeworkSetId: legacySet,
      status: "submitted",
      gradingDraft: { attemptNumber: 1, feedback: {} },
    },
    { studentId: students[2].id, homeworkSetId: legacySet, status: "in_progress" },
    { studentId: students[3].id, homeworkSetId: legacySet, status: "in_progress" },
    { studentId: students[4].email, homeworkSetId: legacySet, status: "graded", overallScore: 8 },
    { studentId: students[5].id, homeworkSetId: legacySet, status: "submitted" },
  ].map((attempt) => ({
    attemptNumber: 1,
    _id: new ObjectId(),
    id: new ObjectId().toString(),
    answers: {
      [question.toString()]: {
        sql: studentSql,
        lastExecutedSql: studentSql,
        resultPreview: {
          columns: ["name", "orders"],
          rows: [
            { name: "Maya", orders: 2 },
            { name: "Noam", orders: 1 },
          ],
          executionMs: 3,
          truncated: false,
        },
      },
    },
    createdAt: past,
    updatedAt: now,
    submittedAt: past,
    ...attempt,
  }));
  try {
    await db.collection("users").insertMany([
      ...students,
      {
        _id: adminId,
        email,
        name: "מרצה לדוגמה",
        role: "admin",
        passwordHash: await hashPassword(password),
        isFirst: false,
      },
    ]);
    await db.collection("homework_sets").insertOne({
      _id: setId,
      id: legacySet,
      title,
      published: true,
      visibility: "published",
      courseId: "SQL",
      questionOrder: [question.toString()],
      homeworkType: "sql",
      datasetPolicy: "shared",
      availableFrom: past,
      availableUntil: past,
      dueAt: past,
      updatedAt: now,
      createdAt: past,
    });
    await db.collection("questions").insertOne({
      _id: question,
      id: question.toString(),
      homeworkSetId: setId.toString(),
      points: 10,
      prompt: "כמה הזמנות ביצע כל לקוח?",
      instructions: "הציגו את כל הלקוחות, כולל מי שעדיין לא ביצע הזמנה.",
      gradingRubric: [],
      expectedOutputDescription: "שורה לכל לקוח עם שמו ומספר ההזמנות שלו.",
      expectedResultSchema: [
        { column: "name", type: "TEXT" },
        { column: "orders", type: "INTEGER" },
      ],
    });
    await db.collection("submissions").insertMany(attempts);
    await db.collection("homework_access_overrides").insertOne({
      homeworkSetId: setId.toString(),
      userEmail: students[3].email,
      availableFrom: past,
      availableUntil: future,
    });

    const login = await context.request.post("/api/users/login", { data: { email, password } });
    expect(login.status()).toBe(200);
    const signedIn = await login.json();
    await context.addInitScript(
      ({ email, name }) => {
        localStorage.setItem("currentUser", JSON.stringify({ email, name }));
        localStorage.setItem("admin_academic_period", JSON.stringify({ year: 2026, semester: 2 }));
      },
      { email: signedIn.email, name: signedIn.name },
    );
    const queue = await context.request.get("/api/admin/lecturer-queue?year=2026&semester=2");
    expect(queue.status()).toBe(200);
    const data = await queue.json();
    for (const key of ["awaiting_review", "review_draft", "blocked_drafts"]) {
      const group = data[key].find((item: { setId: string }) => item.setId === setId.toString());
      expect(group.count).toBe(1);
    }
    expect(
      data.awaiting_review.find((item: { setId: string }) => item.setId === setId.toString())
        .firstSubmissionId,
    ).toBe(attempts[1]._id.toString());

    await page.goto("/admin?queue=awaiting_review");
    const target = page.locator('[id="queue-' + setId + '"]');
    await expect(target).toContainText(title, { timeout: 30_000 });
    await expect(
      page.getByRole("navigation", { name: "סינון תור המרצה" }).getByRole("link"),
    ).toHaveCount(3);
    const review = page.getByRole("link", { name: "לבדיקת ההגשה הבאה" });
    await expect(review).toBeVisible();
    const gradeUrl = new URL((await review.getAttribute("href"))!, page.url());
    expect(gradeUrl.searchParams.get("year")).toBe("2026");
    expect(gradeUrl.searchParams.get("semester")).toBe("2");
    if (testInfo.project.name.includes("mobile")) {
      expect((await review.boundingBox())!.y).toBeLessThan(500);
      await page.getByRole("button", { name: "פתח תפריט" }).click();
      await expect(
        page.getByRole("navigation", { name: "ניווט מרצה" }).getByRole("link"),
      ).toHaveCount(5);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.screenshot({ path: testInfo.outputPath("today.png") });
    await testInfo.attach("today", {
      path: testInfo.outputPath("today.png"),
      contentType: "image/png",
    });
    await target.click();
    await expect(page).toHaveURL(/view=awaiting_review/);
    await expect(page.getByText(students[0].name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(students[5].name, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath("roster.png") });
    const gradeRow = page
      .locator("a[data-roster-action]")
      .filter({ hasText: "בדיקת הגשה" })
      .first();
    await gradeRow.click();
    await expect(page).toHaveURL(new RegExp("submissionId=" + attempts[1]._id), {
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: "דרישות הפלט" })).toBeVisible();
    const gradeParams = new URL(page.url()).searchParams;
    expect(gradeParams.get("year")).toBe("2026");
    expect(gradeParams.get("semester")).toBe("2");
    await expect(page.getByText(students[5].name, { exact: true })).toHaveCount(0);
    const scopedList = await context.request.get(
      "/api/submissions/" + setId + "?role=builder&year=2026&semester=2",
    );
    expect(scopedList.status()).toBe(200);
    const scopedIds = (await scopedList.json()).map((item: { id: string }) => item.id);
    expect(scopedIds.sort()).toEqual(
      attempts
        .slice(1, 6)
        .map((item) => item._id.toString())
        .sort(),
    );
    await page.screenshot({ path: testInfo.outputPath("grading.png") });
    await page.getByRole("link", { name: /חזרה לרשימה|Back to list/ }).click();
    await expect(page).toHaveURL(/view=awaiting_review/, { timeout: 30_000 });
    await expect(gradeRow).toBeFocused({ timeout: 30_000 });
  } finally {
    await Promise.all([
      db
        .collection("users")
        .deleteMany({ _id: { $in: [adminId, ...students.map((student) => student._id)] } }),
      db
        .collection("submissions")
        .deleteMany({ _id: { $in: attempts.map((attempt) => attempt._id) } }),
      db.collection("homework_sets").deleteOne({ _id: setId }),
      db.collection("questions").deleteOne({ _id: question }),
      db.collection("homework_access_overrides").deleteOne({ homeworkSetId: setId.toString() }),
    ]);
    await mongo.close();
  }
});
