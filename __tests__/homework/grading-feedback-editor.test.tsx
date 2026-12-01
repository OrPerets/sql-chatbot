import { fireEvent, render, screen } from "@testing-library/react";
import GradeAnswerEditor from "@/app/homework/builder/[setId]/grade/GradeAnswerEditor";
import type { Feedback, Question, SqlAnswer } from "@/app/homework/types";

jest.mock("@/app/homework/context/HomeworkLocaleProvider", () => ({
  useHomeworkLocale: () => ({
    direction: "ltr", t: (key: string) => key, formatNumber: String, formatDateTime: String,
  }),
}));

function editor(points: number, score: number, modelScore: number, note: string, source?: Feedback["instructorNotesSource"]) {
  const question = { id: "q", prompt: "Question", points, gradingRubric: [] } as Question;
  const answer: SqlAnswer = { sql: "SELECT 1", feedback: {
    questionId: "q", score, instructorNotes: note, instructorNotesSource: source, autoNotes: "Automatic runner note",
    michaelEvaluation: { comment: "Original model feedback", score: modelScore, confidence: 99, queryCorrectness: 90, outputCorrectness: 90 },
    rubricBreakdown: [],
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
