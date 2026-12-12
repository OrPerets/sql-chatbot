import { test, expect } from "@playwright/test";
import { ObjectId } from "mongodb";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../lib/session-auth";
import { gradingTestDatabase } from "./fixtures/grading-database";

test.describe("Homework runner", () => {
  test("lists multiple homework sets with availability states", async ({ page }) => {
    await page.route("**/api/homework", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "hw-open",
              title: "Open Homework",
              courseId: "DB101",
              questionOrder: ["q1", "q2"],
              dueAt: "2099-03-12T20:00:00.000Z",
              availableFrom: "2099-03-10T08:00:00.000Z",
              availableUntil: "2099-03-12T20:00:00.000Z",
              availabilityState: "open",
              availabilityMessage: "זמין להגשה עד 12.03.2099, 20:00",
            },
            {
              id: "hw-upcoming",
              title: "Upcoming Homework",
              courseId: "DB102",
              questionOrder: ["q1"],
              dueAt: "2099-03-20T20:00:00.000Z",
              availableFrom: "2099-03-15T08:00:00.000Z",
              availableUntil: "2099-03-20T20:00:00.000Z",
              availabilityState: "upcoming",
              availabilityMessage: "שיעור הבית ייפתח ב-15.03.2099, 08:00",
            },
          ],
          page: 1,
          totalPages: 1,
          totalItems: 2,
        }),
      });
    });

    await page.goto("/homework/start");

    await expect(page.getByRole("heading", { name: "שיעורי בית פתוחים" })).toBeVisible();
    const openCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Open Homework" }) });
    const upcomingCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Upcoming Homework" }) });
    await expect(openCard.getByText("פתוח", { exact: true })).toBeVisible();
    await expect(openCard.getByRole("button", { name: "כניסה למטלה" })).toBeVisible();
    await expect(upcomingCard.getByText("נפתח בקרוב", { exact: true })).toBeVisible();
    await expect(upcomingCard.getByRole("button", { name: "פרטי זמינות" })).toBeVisible();
  });

  for (const { state, badge, message, availableFrom, availableUntil } of [
    {
      state: "upcoming", badge: "נפתח בקרוב", message: "שיעור הבית ייפתח ב-10.03.2099, 08:00",
      availableFrom: "2099-03-10T08:00:00Z", availableUntil: "2099-03-12T20:00:00Z",
    },
    {
      state: "closed", badge: "נסגר", message: "חלון ההגשה נסגר ב-02.03.2020, 20:00",
      availableFrom: "2020-03-01T08:00:00Z", availableUntil: "2020-03-02T20:00:00Z",
    },
  ]) {
    test(`shows the ${state} window and denies submission after sign-in`, async ({ page }) => {
      const id = `hw-${state}`;
      const title = `Homework · ${state}`;
      const email = "student@example.test";
      await page.route("**/api/homework/student-login", route => route.fulfill({
        json: { id: "test-student", email },
      }));
      await page.route(url => url.pathname === `/api/homework/${id}`, route => {
        const params = new URL(route.request().url()).searchParams;
        if (params.get("allowUnavailablePreview") === "true") {
          return route.fulfill({
            json: { id, title, accessible: false, availabilityState: state, availabilityMessage: message, availableFrom, availableUntil },
          });
        }
        expect(params.get("studentId")).toBe("test-student");
        expect(params.get("email")).toBe(email);
        return route.fulfill({ status: 403, json: { error: message, availabilityState: state, accessible: false } });
      });

      await page.goto(`/homework/start/${id}`);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByText(badge, { exact: true })).toBeVisible();
      await page.getByPlaceholder("your.email@example.com").fill(email);
      await page.getByPlaceholder("הזן סיסמה").fill("synthetic-password");
      await page.getByRole("button", { name: "התחבר", exact: true }).click();
      await expect(page.getByText(message)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/homework/start/${id}$`));
    });
  }

  test("loads the authenticated student's runner workspace", async ({ page, context, baseURL }) => {
    const { client, db } = gradingTestDatabase(baseURL);
    const userId = new ObjectId();
    const email = `${userId}@example.test`;
    const setId = new ObjectId();
    const questionId = new ObjectId();
    const prompt = "List the customer names.";
    const expectedOutput = "One name per customer.";
    const dataStructureNotes = "Customers stores customer IDs and names.";
    try {
      await db.collection("users").insertOne({ _id: userId, email, role: "student" });
      await db.collection("homework_sets").insertOne({
        _id: setId, title: "Customers", courseId: "DB101", homeworkType: "sql",
        dataStructureNotes, published: true, visibility: "published",
        availableFrom: "2020-01-01T00:00:00Z", availableUntil: "2099-12-31T23:59:00Z",
        dueAt: "2099-12-31T23:59:00Z", questionOrder: [questionId.toString()],
      });
      await db.collection("questions").insertOne({
        _id: questionId, id: questionId.toString(), homeworkSetId: setId.toString(),
        prompt, points: 10, gradingRubric: [], expectedOutputDescription: expectedOutput,
        expectedResultSchema: [{ column: "name", type: "TEXT" }],
      });
      const token = await createSessionToken({ userId: userId.toString(), email, role: "student" });
      await context.addCookies([
        { name: SESSION_COOKIE_NAME, value: token, url: baseURL!, httpOnly: true },
        { name: "michael-locale", value: "en", url: baseURL! },
      ]);

      await page.goto(`/homework/runner/${setId}`);
      await expect(page.getByRole("heading", { name: "Data Structure" })).toBeVisible();
      await expect(page.getByText(dataStructureNotes, { exact: true })).toBeVisible();
      await expect(page.getByText(prompt, { exact: true })).toBeVisible();
      await expect(page.getByText(expectedOutput, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Run query" })).toBeEnabled();
    } finally {
      try {
        await Promise.all([
          db.collection("users").deleteOne({ _id: userId }),
          db.collection("homework_sets").deleteOne({ _id: setId }),
          db.collection("questions").deleteOne({ _id: questionId }),
          db.collection("submissions").deleteMany({ homeworkSetId: setId.toString() }),
        ]);
      } finally {
        await client.close();
      }
    }
  });
});
