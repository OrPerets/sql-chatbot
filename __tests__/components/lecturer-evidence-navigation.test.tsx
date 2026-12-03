import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StudentProfiles from "@/app/components/admin/StudentProfiles";
import TeachingInsights from "@/app/admin/weekly-analytics/TeachingInsights";

const mockParams = new URLSearchParams();
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
  useRouter: () => ({ replace: jest.fn() }),
}));
jest.mock("@/app/components/admin/AdminShell", () => ({
  useAdminShell: () => ({
    academicPeriod: { year: 2032, semester: 1 },
    academicPeriodQuery: "year=2032&semester=1",
  }),
}));
jest.mock("@/app/admin/weekly-analytics/WeeklyReport", () => () => null);

afterEach(() => {
  for (const k of [...mockParams.keys()]) mockParams.delete(k);
  jest.restoreAllMocks();
});

it("opens student evidence from the keyboard and returns focus to the same roster action", async () => {
  const input = userEvent.setup();
  global.fetch = jest.fn(async (url: RequestInfo | URL) => {
    const route = String(url).split("?")[0];
    const data = route.endsWith("/analytics")
      ? { success: true, data: {} }
      : route.endsWith("/students")
        ? {
            success: true,
            data: {
              profiles: [
                {
                  _id: "p",
                  userId: "student",
                  name: "נועה לדוגמה",
                  email: "example@example.invalid",
                  knowledgeScore: "empty",
                },
              ],
            },
          }
        : { success: false, error: "אין כרגע נתוני פרופיל" };
    return { ok: true, json: async () => data } as Response;
  });
  await act(async () => {
    render(<StudentProfiles />);
  });
  const opener = await screen.findByRole("button", { name: "פתיחת פרופיל" });
  opener.focus();
  await input.keyboard("{Enter}");
  expect(
    await screen.findByRole("dialog", { name: "נועה לדוגמה" }),
  ).toContainElement(document.activeElement as HTMLElement);
  expect(screen.getByRole("button", { name: "סגור" })).toHaveFocus();
  await input.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(opener).toHaveFocus();
});

it("restores the selected insight and links its exact response back to that question", async () => {
  mockParams.set("setId", "set-2");
  mockParams.set("questionId", "q-3");
  global.fetch = jest.fn(
    async () =>
      ({
        ok: true,
        json: async () => ({
          students: 1,
          participants: 1,
          submitted: 1,
          graded: 1,
          sets: [{ id: "set-2", title: "תרגיל", submitted: 1 }],
          selectedSetId: "set-2",
          questions: [
            {
              id: "q-3",
              prompt: "שאלה",
              points: 10,
              assessed: 1,
              deductions: 1,
              rows: [
                {
                  student: "נועה",
                  submissionId: "s-1",
                  questionId: "personal-q-3",
                  points: 12,
                  earned: 0,
                  answered: true,
                },
              ],
            },
          ],
        }),
      }) as Response,
  );
  await act(async () => {
    render(<TeachingInsights />);
  });
  const link = await screen.findByRole("link", { name: "פתיחת תשובה" });
  const url = new URL(link.getAttribute("href")!, "http://localhost");
  expect(url.pathname).toBe("/homework/builder/set-2/grade");
  expect(url.searchParams.get("submissionId")).toBe("s-1");
  expect(url.searchParams.get("questionId")).toBe("personal-q-3");
  expect(url.searchParams.get("year")).toBe("2032");
  expect(url.searchParams.get("semester")).toBe("1");
  expect(screen.getByText("0 מתוך 12")).toBeInTheDocument();
  expect(url.searchParams.get("returnTo")).toBe(
    "/admin/weekly-analytics?year=2032&semester=1&setId=set-2&questionId=q-3",
  );
  expect(screen.getByRole("button", { name: "תשובות (1)" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});
