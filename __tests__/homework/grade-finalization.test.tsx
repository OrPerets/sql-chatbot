import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GradeHomeworkClient } from "@/app/homework/builder/[setId]/grade/GradeHomeworkClient";
import { HomeworkLocaleProvider } from "@/app/homework/context/HomeworkLocaleProvider";
import * as homework from "@/app/homework/services/homeworkService";
import * as submissions from "@/app/homework/services/submissionService";
import type { HomeworkSet, Question, Submission, SubmissionSummary } from "@/app/homework/types";
import { SubmissionsService } from "@/lib/submissions";
import { buildReleasePreview } from "@/lib/release-preview";
import type { Db } from "mongodb";

jest.mock("@/lib/student-questions", () => ({ getRenderedQuestionsForStudent: async () => [] }));
jest.mock("@/app/homework/services/homeworkService");
jest.mock("@/app/homework/services/submissionService");
jest.mock("@/lib/excel-export", () => ({exportHomeworkGradesToExcel: jest.fn()}));
jest.mock("@/lib/data-collection-hooks", () => ({ trackStudentPerformance: jest.fn() }));

it("autosaves a private note, saves the first score on navigation, accepts a reviewed zero and finalizes on click", async () => {
  const questions = ["First question", "Second question"].map((prompt, index) =>
    ({id: "q" + (index + 1), prompt, points: 10, instructions:"Review the answer", gradingRubric: []}) as Question);
  let stored: Submission = {
    id: "s", homeworkSetId:"hw", studentId:"student", status:"submitted", overallScore:0, attemptNumber:1,
    answers: {q1:{sql:"SELECT 1"}, q2:{sql:"SELECT 2"}},
  };
  const db = {collection: () => ({
    findOne: async () => stored,
    findOneAndUpdate: async (filter: Record<string, unknown>, update: { $set: Partial<Submission>; $unset?: object }) => {
      if ((stored.updatedAt ?? null) !== filter.updatedAt) return null;
      stored = {...stored,...update.$set};
      if (update.$unset) delete stored.gradingDraft;
      return stored;
    },
  })} as unknown as Db;
  const service = new SubmissionsService(db);
  jest.mocked(homework.getHomeworkSet).mockResolvedValue({id:"hw", title:"Homework", courseId:"SQL", questionOrder:["q1","q2"]} as HomeworkSet);
  jest.mocked(homework.getHomeworkQuestions).mockResolvedValue(questions);
  jest.mocked(submissions.listSubmissionSummaries).mockImplementation(async () => [{
    id: stored.id, studentId:stored.studentId, studentName:"Student One", status:stored.status,
    overallScore:stored.overallScore, progress:1, attemptNumber:1,
  } as SubmissionSummary]);
  jest.mocked(submissions.getSubmissionById).mockImplementation(async (id, review) => (await service.getSubmissionById(id, review))!);
  jest.mocked(submissions.gradeSubmission).mockImplementation(async (id, payload) => (await service.gradeSubmission(id, payload))!);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {configurable:true, value: function(this: HTMLDialogElement) { this.open = true; }});
  Object.defineProperty(HTMLDialogElement.prototype, "close", {configurable:true, value: function(this: HTMLDialogElement) { this.open = false; }});
  jest.mocked(fetch).mockImplementation(async (input) => ({ok:true, json:async () => {
    if (!String(input).includes("releasePreview=1")) return [];
    const current = (await service.getSubmissionById("s", true))!;
    return { ...(await buildReleasePreview(current)), updatedAt: current.updatedAt, attemptNumber: 1, status: current.status };
  }} as Response));
  const client = new QueryClient({defaultOptions:{queries:{retry:false}, mutations:{retry:false}}});
  jest.useFakeTimers();
  const view = render(<QueryClientProvider client={client}><HomeworkLocaleProvider initialLocale="en">
    <GradeHomeworkClient setId="hw"/>
  </HomeworkLocaleProvider></QueryClientProvider>);
  try {
    const finalize = await screen.findByRole("button", {name:"Preview feedback"});
    expect(screen.getByText("2 answers left to review")).toBeVisible();
    expect(finalize).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", {name:/instructor feedback/i}), {target:{value:"Needs a filter"}});
    await act(async () => { await jest.advanceTimersByTimeAsync(30000); });
    await waitFor(() => expect(stored.gradingDraft?.feedback.q1.instructorNotes).toBe("Needs a filter"));
    expect(stored.answers.q1.feedback).toBeUndefined();
    expect(stored.status).toBe("submitted");
    expect(screen.getByText("2 answers left to review")).toBeVisible();
    fireEvent.change(screen.getByRole("spinbutton"), {target:{value:"6.5"}});
    fireEvent.click(screen.getByRole("button", {name:"Second question", exact:true}));
    await waitFor(() => expect(screen.getByRole("button", {name:"Second question", exact:true})).toHaveAttribute("aria-pressed","true"));
    expect(stored.gradingDraft?.feedback.q1.score).toBe(6.5);
    expect(stored.status).toBe("submitted");
    expect(finalize).toBeDisabled();
    expect(screen.getByText("1 answer left to review")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Mark answer reviewed"}));
    await waitFor(() => expect(finalize).toBeEnabled());
    expect(stored.gradingDraft?.feedback.q2.score).toBe(0);
    expect(stored.overallScore).toBe(0);
    expect(screen.getByText("0 answers left to review")).toBeVisible();
    fireEvent.click(finalize);
    const publish = await screen.findByRole("button", { name: "Release feedback to student" });
    expect(stored.status).toBe("submitted");
    expect(screen.getByRole("dialog")).toHaveTextContent("Needs a filter");
    fireEvent.click(publish);
    await waitFor(() => expect(stored.status).toBe("graded"));
    expect(stored.overallScore).toBe(6.5);
    expect(stored.answers.q1.feedback?.instructorNotes).toBe("Needs a filter");
    expect(stored.releasedFeedback).toMatchObject({score:6.5});
    expect(stored.releasedAt).toBeDefined();
    expect(stored.gradingDraft).toBeUndefined();
  } finally {
    view.unmount();
    client.clear();
    jest.useRealTimers();
  }
});

it("renders both personalized question versions and saves a bulk score under each student's answer ID", async () => {
  const base = { id: "base", templateId: "template", prompt: "Comparable question", points: 10, gradingRubric: [] } as Question;
  const variants = [0, 1].map(i => ({ ...base, id: "version" + i, instructions: "Instructions for version " + i, sourceQuestionId: base.id }));
  const attempts = variants.map((q, i) => ({
    id: "s" + i, homeworkSetId: "hw", studentId: "learner" + i, status: "submitted", attemptNumber: 1,
    answers: { [q.id]: { sql: "SELECT " + i } },
  } as Submission));
  jest.mocked(homework.getHomeworkSet).mockResolvedValue({ id: "hw", title: "Versions", questionOrder: ["base"] } as HomeworkSet);
  jest.mocked(homework.getHomeworkQuestions).mockResolvedValue([base]);
  jest.mocked(homework.getHomeworkQuestionsForStudents).mockResolvedValue({ learner0: [variants[0]], learner1: [variants[1]] });
  jest.mocked(submissions.listSubmissions).mockResolvedValue(attempts);
  jest.mocked(submissions.listSubmissionSummaries).mockResolvedValue(attempts.map(a => ({
    ...a, studentName: a.studentId, progress: 1, overallScore: 0,
  } as SubmissionSummary)));
  jest.mocked(submissions.gradeSubmissions).mockResolvedValue(attempts);
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => [] } as Response);
  const confirm = jest.spyOn(window, "confirm").mockReturnValue(true);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><HomeworkLocaleProvider initialLocale="en">
    <GradeHomeworkClient setId="hw" initialQuestion="base" />
  </HomeworkLocaleProvider></QueryClientProvider>);
  try {
    expect(await screen.findByText("2 answers in queue")).toBeVisible();
    expect(screen.getByRole("region", { name: "Submitted answer" })).toHaveTextContent("SELECT 0");
    fireEvent.change(screen.getByLabelText("Choose an answer"), { target: { value: "s1" } });
    await waitFor(() => expect(screen.getByRole("region", { name: "Submitted answer" })).toHaveTextContent("SELECT 1"));
    fireEvent.click(screen.getByText("Select and edit multiple answers"));
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Score for the selected answers" }), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save drafts (2)" }));
    await waitFor(() => expect(submissions.gradeSubmissions).toHaveBeenCalledWith(attempts.map((a, i) => ({
      submissionId: a.id,
      updates: expect.objectContaining({ action: "draft", feedback: { [variants[i].id]: { score: 6 } } }),
    }))));
  } finally {
    confirm.mockRestore();
    view.unmount();
    client.clear();
  }
});
