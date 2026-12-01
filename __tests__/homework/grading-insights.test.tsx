import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GradingInsights } from "@/app/homework/builder/[setId]/grade/GradingInsights";
import {
  MichaelApplyDialog,
  MichaelPreviewDialog,
} from "@/app/homework/builder/[setId]/grade/MichaelGradingDialogs";
import type { Question, Submission, SubmissionSummary } from "@/app/homework/types";

jest.mock("@/app/homework/context/HomeworkLocaleProvider", () => ({
  useHomeworkLocale: () => ({ direction: "ltr", formatNumber: (n: number) => String(n) }),
}));
jest.mock("@/app/homework/services/submissionService", () => ({ listSubmissions: jest.fn() }));
jest.mock("@/app/homework/services/analyticsService", () => ({
  getQuestionAnalyticsStats: jest.fn().mockResolvedValue([]),
}));

const q = { id: "q1", prompt: "Question one", points: 10 } as Question;

it("uses only saved final grades and includes genuine zero scores when computing question and cohort statistics", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const statuses = [
    ["a", "graded", 10],
    ["b", "graded", 0],
    ["c", "submitted", 10],
    ["d", "in_progress", 0],
  ];
  const summaries = statuses.map(([id, status, overallScore]) => ({
    id,
    status,
    overallScore,
  })) as SubmissionSummary[];
  const details = summaries.map(({ id, status, overallScore }) => ({
    id,
    status,
    answers: { q1: { sql: "SELECT 1", feedback: { score: overallScore } } },
  })) as Submission[];
  client.setQueryData(["submissions", "set", "all"], details);
  render(
    <QueryClientProvider client={client}>
      <GradingInsights setId="set" questions={[q]} summaries={summaries} />
    </QueryClientProvider>,
  );
  expect(screen.getByText("Based on 2 graded submissions. Maximum 10 points.")).toBeInTheDocument();
  expect(screen.getByText("Mean").parentElement).toHaveTextContent("5");
  fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "q1" } });
  expect(screen.getByText("Based on 2 graded answers. Maximum 10 points.")).toBeInTheDocument();
  expect(screen.getByText("Submitted answers").parentElement).toHaveTextContent("3");
  expect(within(screen.getByRole("table")).getAllByRole("row")[1]).toHaveTextContent("Question one325 / 10");
});

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

it("runs the preview only on explicit request and exposes its named dialog", () => {
  const onRun = jest.fn();
  render(
    <MichaelPreviewDialog
      questions={[q]}
      instructions=""
      onInstructions={jest.fn()}
      selectedId={null}
      onSelect={jest.fn()}
      onRun={onRun}
      busy={false}
      results={null}
      onBack={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  expect(screen.getByRole("dialog", { name: "Preview Michael’s grading" })).toBeInTheDocument();
  expect(onRun).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Run preview" }));
  expect(onRun).toHaveBeenCalledWith("q1");
});

it("calls apply only from explicit confirmation and disables it with zero eligible submissions", () => {
  const onApply = jest.fn(),
    onClose = jest.fn();
  const props = { instructions: "", onInstructions: jest.fn(), onApply, onClose, busy: false };
  const view = render(<MichaelApplyDialog {...props} count={0} />);
  expect(screen.getByRole("button", { name: "Grade and save" })).toBeDisabled();
  view.rerender(<MichaelApplyDialog {...props} count={2} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Grade and save" }));
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("shows only deductions in a preview using the selected question's own fractional maximum", () => {
  const values = [[2.5,"Unneeded praise"], [2.25,"Missing a filter"]] as const;
  const results = {
    success:true, questionId:"q2", questionPrompt:"Question two",
    results: values.map(([score,comment],i) => ({submissionId:String(i),studentId:String(i),sql:"SELECT 1",questionPrompt:"Question two",questionInstructions:"Answer",
      result:{score,comment,confidence:95,breakdown:{queryCorrectness:90,outputCorrectness:90}}})),
  };
  render(<MichaelPreviewDialog questions={[q,{...q,id:"q2",prompt:"Question two",points:2.5}]} instructions="" onInstructions={jest.fn()} selectedId="q1"
    onSelect={jest.fn()} onRun={jest.fn()} busy={false} results={results} onBack={jest.fn()} onClose={jest.fn()}/>);
  expect(screen.queryByText("Unneeded praise")).not.toBeInTheDocument();
  expect(screen.getByText("Missing a filter")).toBeVisible();
  expect(screen.getByText("2.5 / 2.5")).toBeVisible();
});

it("previews the adjusted award and the original rubric breakdown for a weighted question", () => {
  const question = { ...q, points: 12, gradingRubric: [
    { id: "sql", description: "SQL correctness", weight: 80 },
    { id: "style", label: "Readability", weight: 20 },
  ] } as Question;
  const results = { success: true, questionId: q.id, questionPrompt: q.prompt, results: [{
    submissionId: "s", studentId: "A", sql: "SELECT 1", questionPrompt: q.prompt, questionInstructions: "Use the assigned year",
    result: { score: 9.3, comment: "Missing one filter", confidence: 95, breakdown: { queryCorrectness: 90, outputCorrectness: 90 },
      scoreAdjustment: { policy: "hw1-2026-11-24-weighted", originalScore: 9, originalMax: 10, weightedScore: 10.8, maxPoints: 12, deduction: 1.5 } as const,
      rubricBreakdown: [{criterionId: "sql", earned: 7}, {criterionId: "style", earned: 2}] },
  }] };
  render(<MichaelPreviewDialog questions={[question]} selectedId={q.id} instructions="" busy={false} results={results}
    onInstructions={jest.fn()} onSelect={jest.fn()} onRun={jest.fn()} onBack={jest.fn()} onClose={jest.fn()} />);
  expect(within(screen.getByRole("article")).getByText("A").closest("header")).toHaveTextContent("9.3 / 12");
  expect(screen.getByText("Partial-credit deduction")).toBeVisible();
  expect(screen.getByText("Partial-credit deduction").nextElementSibling).toHaveTextContent("−1.5");
  expect(screen.getByText("Original rubric score").nextElementSibling).toHaveTextContent("9 / 10");
  expect(screen.getByText("SQL correctness").nextElementSibling).toHaveTextContent("7 / 8");
  expect(screen.getByText("Readability").nextElementSibling).toHaveTextContent("2 / 2");
  expect(screen.getByText("Weighted score before deduction").nextElementSibling).toHaveTextContent("10.8 / 12");
  expect(screen.getAllByText("Missing one filter")).toHaveLength(1);
  expect(screen.queryByText("Award after instructor edit")).not.toBeInTheDocument();
});
