import { test, expect } from "@playwright/test";

test("interactive learning opens the selected lecture and updates the PDF actions", async ({ page }) => {
  await page.goto("/interactive-learning?pdf=lecture02&view=list");

  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("הרצאה 2");
  const lectures = page.getByRole("complementary", { name: "ניווט קבצי לימוד" });
  await expect(lectures.getByRole("button", { name: "הרצאה 2 שבוע 2" })).toHaveAttribute("aria-pressed", "true");
  const actions = page.getByLabel("פעולות", { exact: true });
  await actions.click();
  const pdf = page.getByRole("menuitem", { name: "פתיחה בחלון חדש" });
  await expect(pdf).toHaveAttribute("href", "/api/learning/pdfs/lecture02.pdf");
  await actions.click();

  await lectures.getByRole("button", { name: "הרצאה 1 שבוע 1" }).click();
  await expect(title).toHaveText("הרצאה 1");
  await actions.click();
  await expect(pdf).toHaveAttribute("href", "/api/learning/pdfs/lecture01.pdf");
});
