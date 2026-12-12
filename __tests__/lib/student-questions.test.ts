import { getRenderedQuestionsForStudent, orderQuestionsByHomeworkSet } from "@/lib/student-questions";
import { getQuestionsService, QuestionsService } from "@/lib/questions";
import { renderQuestionVariables } from "@/lib/question-variable-rendering";
import { getHomeworkService } from "@/lib/homework";
import { getQuestionGenerator } from "@/lib/question-generator";
import { getTemplateService } from "@/lib/template-service";
import type { Db } from "mongodb";
import type { HomeworkSet, Question } from "@/app/homework/types";

jest.mock("@/lib/homework", () => ({ getHomeworkService: jest.fn() }));
jest.mock("@/lib/questions", () => ({
  ...jest.requireActual("@/lib/questions"), getQuestionsService: jest.fn(),
}));
jest.mock("@/lib/question-generator", () => ({ getQuestionGenerator: jest.fn() }));
jest.mock("@/lib/template-service", () => ({ getTemplateService: jest.fn() }));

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
  it("reads the submitted question version without creating instances and still generates them for a new attempt", async () => {
    const regular = {
      ...createQuestion("regular"), templateId: "template", points: 8,
      gradingPolicy: "hw1-2026-11-24-weighted" as const,
    };
    const instance = { ...createQuestion("assigned"), templateId: "template", instructions: "Assigned wording" };
    const inline = { ...createQuestion("inline"), instructions: "Use {{value}}", parameters: [{
      id: "value", name: "value", type: "number" as const, constraints: { min: 3, max: 3 }, sourceFields: [],
    }] };
    const staticQuestion = createQuestion("static");
    const instantiateQuestion = jest.fn();
    jest.mocked(getHomeworkService).mockResolvedValue({
      getHomeworkSetById: async () => ({ id: "hw" }),
    } as unknown as Awaited<ReturnType<typeof getHomeworkService>>);
    jest.mocked(getQuestionsService).mockResolvedValue({
      getQuestionsByHomeworkSet: async () => [regular, inline, staticQuestion],
    } as unknown as QuestionsService);
    jest.mocked(getQuestionGenerator).mockResolvedValue({
      getQuestionsForStudent: async () => [instance],
    } as unknown as Awaited<ReturnType<typeof getQuestionGenerator>>);
    jest.mocked(getTemplateService).mockResolvedValue({
      getTemplates: async () => [], instantiateQuestion,
    } as unknown as Awaited<ReturnType<typeof getTemplateService>>);

    const read = (answerId: string) => getRenderedQuestionsForStudent("hw", "student", {
      createMissingInstances: false, answerQuestionIds: [answerId],
    });
    const assigned = await read(instance.id);
    expect(assigned[0]).toMatchObject({
      id: instance.id, sourceQuestionId: regular.id, instructions: instance.instructions,
      points: regular.points, gradingPolicy: regular.gradingPolicy,
    });
    expect(assigned[1]).toMatchObject({ id: inline.id, instructions: "Use 3" });
    expect(assigned[2]).toEqual(staticQuestion);
    expect((await read(regular.id))[0]).toEqual(regular);
    expect(instantiateQuestion).not.toHaveBeenCalled();

    expect((await getRenderedQuestionsForStudent("hw", "student"))[0].id).toBe(instance.id);
    expect(instantiateQuestion).toHaveBeenCalledWith("template", "student", "hw", "hw-template-student");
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
