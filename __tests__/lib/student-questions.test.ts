import { orderQuestionsByHomeworkSet } from "@/lib/student-questions";
import { QuestionsService } from "@/lib/questions";
import { renderQuestionVariables } from "@/lib/question-variable-rendering";
import type { Db } from "mongodb";
import type { HomeworkSet, Question } from "@/app/homework/types";

function createQuestion(id: string): Question {
  return {
    id,
    prompt: `Question ${id}`,
    instructions: "",
    expectedResultSchema: [],
    gradingRubric: [],
    maxAttempts: 3,
    points: 10,
  };
}

describe("student questions", () => {
  it("passes a saved grading policy and maximum through normalization and personal rendering", async () => {
    const row: Question = { ...createQuestion("weighted"), points: 12, gradingPolicy: "hw1-2026-11-24-weighted",
      instructions: "שכר מעל {{min_salary}}", starterSql: "WHERE salary > {{min_salary}}" };
    const db = { collection: () => ({ findOne: jest.fn().mockResolvedValue(row) }) } as unknown as Db;
    const saved = await new QuestionsService(db).getQuestionById(row.id);
    const rendered = renderQuestionVariables(saved!, { homeworkSetId: "homework", studentId: "student" });
    expect(rendered).toMatchObject({ points: 12, gradingPolicy: row.gradingPolicy });
    expect(rendered.instructions).not.toContain("{{");
    expect(rendered.starterSql).not.toContain("{{");
  });
  it("orders regular questions by the homework set questionOrder", () => {
    const questions = [createQuestion("q3"), createQuestion("q1"), createQuestion("q2"), createQuestion("unlisted")];
    const homeworkSet = {
      questionOrder: ["q1", "q2", "q3"],
    } as Pick<HomeworkSet, "questionOrder">;

    const orderedQuestions = orderQuestionsByHomeworkSet(questions, homeworkSet);

    expect(orderedQuestions.map((question) => question.id)).toEqual(["q1", "q2", "q3", "unlisted"]);
  });
});
