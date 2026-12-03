import { fireEvent, render, screen } from "@testing-library/react";
import { GradeOutputEvidence } from "@/app/homework/builder/[setId]/grade/GradeOutputEvidence";
import GradeAnswerEditor from "@/app/homework/builder/[setId]/grade/GradeAnswerEditor";
import type { Feedback, Question, SqlAnswer } from "@/app/homework/types";

jest.mock("@/app/homework/context/HomeworkLocaleProvider", () => ({
  useHomeworkLocale: () => ({
    direction: "ltr", t: (key: string) => key, formatNumber: String, formatDateTime: String,
  }),
}));

function editor(points: number, score: number, modelScore: number, note: string, source?: Feedback["instructorNotesSource"],
  adjustment?: Feedback["scoreAdjustment"]) {
  const question = { id: "q", prompt: "Question", points, gradingRubric: [
    { id: "sql", description: "SQL correctness", weight: 80 },
    { id: "style", label: "Readability", weight: 20 },
  ] } as Question;
  const answer: SqlAnswer = { sql: "SELECT 1", feedback: {
    questionId: "q", score, instructorNotes: note, instructorNotesSource: source, autoNotes: "Automatic runner note",
    michaelEvaluation: { comment: "Original model feedback", score: modelScore, confidence: 99, queryCorrectness: 90, outputCorrectness: 90 },
    scoreAdjustment: adjustment,
    rubricBreakdown: adjustment ? [{ criterionId: "sql", earned: adjustment.originalScore - 2 }, { criterionId: "style", earned: 2 }] : [],
  }};
  return <GradeAnswerEditor answer={answer} title="Question" question={question} score={score} notes={note}
    algebra={false} saveStatus="idle" onChange={jest.fn()} bank={null} actions={null} />;
}

it.each([10, 8, 2.5])("silences legacy copies and model comments on a final %s-point full award", points => {
  render(editor(points, points, points - .25, "Original model feedback"));
  expect(screen.getByText("Michael’s original score")).toBeVisible();
  expect(screen.queryByText("Original model feedback")).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue("Original model feedback")).not.toBeInTheDocument();
  expect(screen.queryByText("Automatic runner note")).not.toBeInTheDocument();
  expect(screen.queryByText("Instructor-authored note")).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("keeps an intentionally written instructor note behind the instructor control at full credit", () => {
  render(editor(8, 8, 8, "Original model feedback", "instructor"));
  const textarea = screen.getByDisplayValue("Original model feedback");
  expect(textarea).not.toBeVisible();
  fireEvent.click(screen.getByText("Instructor-authored note"));
  expect(textarea).toBeVisible();
});

it("keeps a distinct legacy moderation note closed at full credit", () => {
  render(editor(8, 8, 6.5, "Reviewed by an instructor"));
  expect(screen.getByDisplayValue("Reviewed by an instructor")).not.toBeVisible();
  expect(screen.queryByText("Original model feedback")).not.toBeInTheDocument();
});

it("retains an updated deduction explanation that differs from Michael's original full-credit feedback", () => {
  render(editor(8, 7.5, 8, "Missing the last projected column", "michael"));
  expect(screen.getByRole("textbox")).toHaveValue("Missing the last projected column");
  expect(screen.queryByText("Original model feedback")).not.toBeInTheDocument();
});

it("shows final deduction feedback and removes it immediately on a full-credit edit", () => {
  const view = render(editor(8, 7.75, 7.75, "Original model feedback", "michael"));
  expect(screen.getByRole("textbox")).toHaveValue("Original model feedback");
  view.rerender(editor(8, 8, 7.75, "Original model feedback", "michael"));
  expect(screen.queryByDisplayValue("Original model feedback")).not.toBeInTheDocument();
  view.rerender(editor(8, 7.5, 8, "Missing secondary ordering", "instructor"));
  expect(screen.getByRole("textbox")).toHaveValue("Missing secondary ordering");
  expect(screen.queryByText("Original model feedback")).not.toBeInTheDocument();
});

it("keeps the original model scale and editable note separate from the award after weighting or an instructor edit", () => {
  const adjustment = { policy: "hw1-2026-11-24-weighted", originalScore: 9, originalMax: 10,
    weightedScore: 7.2, maxPoints: 8, deduction: 1.5 } as const;
  const view = render(editor(8, 5.7, 8.5, "Original model feedback", "michael", adjustment));
  expect(screen.getByText("Michael’s original suggestion")).toHaveTextContent("8.5 / 10");
  expect(screen.getByText("Original rubric score").nextElementSibling).toHaveTextContent("9 / 10");
  expect(screen.getByText("SQL correctness").nextElementSibling).toHaveTextContent("7 / 8");
  expect(screen.getByText("Readability").nextElementSibling).toHaveTextContent("2 / 2");
  expect(screen.getByText("Weighted score before deduction").nextElementSibling).toHaveTextContent("7.2 / 8");
  expect(screen.getByText("Partial-credit deduction").nextElementSibling).toHaveTextContent("−1.5");
  expect(screen.getByText("Award under the weighting policy").nextElementSibling).toHaveTextContent("5.7 / 8");
  expect(screen.getByRole("textbox")).toHaveValue("Original model feedback");
  expect(screen.queryByText("Award after instructor edit")).toBeNull();
  view.rerender(editor(8, 6.25, 8.5, "Original model feedback", "michael", adjustment));
  expect(screen.getByText("Award after instructor edit").nextElementSibling).toHaveTextContent("6.25 / 8");
  expect(screen.getByText("Award under the weighting policy").nextElementSibling).toHaveTextContent("5.7 / 8");
});

it("hides copied full-credit model praise when an instructor lowers a 12-point weighted award", () => {
  render(editor(12, 9, 10, "Original model feedback", "michael", {
    policy: "hw1-2026-11-24-weighted", originalScore: 10, originalMax: 10, weightedScore: 12, maxPoints: 12, deduction: 0,
  }));
  expect(screen.getByText("Michael’s original score")).toHaveTextContent("10 / 10");
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(screen.queryByText("Original model feedback")).not.toBeInTheDocument();
  expect(screen.getByText("Award after instructor edit").nextElementSibling).toHaveTextContent("9 / 12");
  expect(screen.queryByText("Partial-credit deduction")).not.toBeInTheDocument();
});

it("shows saved output and expected schema directly, distinguishing missing, empty, partial and stale output", () => {
  const q = {expectedResultSchema:[{column:"city",type:"TEXT"}],expectedOutputDescription:"Alphabetical city names"} as Question;
  const view = render(<GradeOutputEvidence question={q}/>);
  expect(screen.getByText("No saved output")).toBeVisible();
  expect(screen.getByText("Alphabetical city names")).toBeVisible();
  expect(screen.getByText("city")).toBeVisible();
  const result = {columns:["city"], rows:[], executionMs:1, truncated:false};
  view.rerender(<GradeOutputEvidence question={q} answer={{sql:"SELECT 2", resultPreview:result}}/>);
  expect(screen.getByText("0 saved rows")).toBeVisible();
  expect(screen.queryByText(/earlier version/)).toBeNull();
  view.rerender(<GradeOutputEvidence question={q} answer={{sql:"SELECT 2",lastExecutedSql:"SELECT 1",resultPreview:{...result,rows:[{city:"Haifa"}],truncated:true}}}/>);
  expect(screen.getByText("Haifa")).toBeVisible();
  expect(screen.getByText(/1 saved row.*truncated/)).toBeVisible();
  expect(screen.getByText(/earlier version/)).toBeVisible();
});
