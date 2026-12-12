import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DatasetEditor from "@/app/admin/databases/page";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams("datasetId=course-example"),
}));
jest.mock("@/app/components/admin/AdminLayout", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));

it("saves edited schema names with the original preview values from a linked dataset", async () => {
  const source = {
    id: "course-example",
    name: "תרגול לקוחות",
    tags: [],
    previewTables: [
      {
        name: "customers",
        columns: ["id", "name"],
        rows: [{ id: 2, name: "Example" }],
      },
    ],
  };
  const fetchMock = jest.fn(
    async (url: RequestInfo | URL, options?: RequestInit) =>
      ({
        ok: true,
        json: async () =>
          String(url).endsWith("/api/datasets") ? { items: [] } : source,
      }) as Response,
  );
  global.fetch = fetchMock;
  const alert = jest.spyOn(window, "alert").mockImplementation(() => {});
  try {
    render(<DatasetEditor />);
    const column = await screen.findByDisplayValue("name");
    fireEvent.change(column, { target: { value: "display_name" } });
    fireEvent.click(screen.getByRole("button", { name: "שמור שינויים" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((call) => call[1]?.method === "PUT"),
      ).toBe(true),
    );
    const body = JSON.parse(
      String(
        fetchMock.mock.calls.find((call) => call[1]?.method === "PUT")![1]!
          .body,
      ),
    );
    expect(body.previewTables[0]).toMatchObject({
      name: "customers",
      columns: ["id", "display_name"],
      rows: [{ id: 2, display_name: "Example" }],
    });
  } finally {
    alert.mockRestore();
  }
});
