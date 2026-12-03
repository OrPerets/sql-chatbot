import { TemplateSystem } from "./template-system";
import { getQuestionGenerator } from '@/lib/question-generator';
import { getHomeworkService } from '@/lib/homework';
import { getQuestionsService } from '@/lib/questions';
import { getTemplateService } from '@/lib/template-service';
import { instantiateInlineQuestion } from '@/app/homework/utils/inline-question-parameters';
import { extractQuestionVariableNames, renderQuestionVariables } from '@/lib/question-variable-rendering';
import type { HomeworkSet, Question, QuestionTemplate } from '@/app/homework/types';

const BATCH_CONCURRENCY = 4;

export type AssignedQuestion = Question & { sourceQuestionId?: string };

interface StudentQuestionOptions {
  createMissingInstances?: boolean;
  answerQuestionIds?: string[];
}

export class HomeworkSetNotFoundError extends Error {
  constructor(setId: string) {
    super(`Homework set not found: ${setId}`);
    this.name = 'HomeworkSetNotFoundError';
  }
}

interface StudentQuestionsContext {
  generator: Awaited<ReturnType<typeof getQuestionGenerator>>;
  homeworkSet: HomeworkSet;
  regularQuestions: Question[];
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];

  for (let index = 0; index < items.length; index += limit) {
    const slice = items.slice(index, index + limit);
    const mapped = await Promise.all(slice.map(mapper));
    results.push(...mapped);
  }

  return results;
}

async function getTemplatesIfNeeded(questions: Question[]): Promise<QuestionTemplate[]> {
  const needsTemplates = questions.some(
    (question) => Boolean(question.templateId) || extractQuestionVariableNames(question).length > 0,
  );
  if (!needsTemplates) return [];

  const templateService = await getTemplateService();
  return templateService.getTemplates();
}

function renderQuestionsForStudent(
  questions: Question[],
  options: {
    homeworkSetId: string;
    studentId: string;
    templates: QuestionTemplate[];
  },
): Question[] {
  return questions.map((question) => renderQuestionForStudent(question, options));
}

export function isInlineParameterizedQuestion(question: Question): boolean {
  return (
    (question.parameterMode ?? (question.parameters?.length ? 'parameterized' : 'static')) === 'parameterized' &&
    (question.parameters?.length ?? 0) > 0
  );
}

function renderQuestionForStudent(
  question: Question,
  options: {
    homeworkSetId: string;
    studentId: string;
    templates: QuestionTemplate[];
  },
): Question {
  if (isInlineParameterizedQuestion(question)) {
    return instantiateInlineQuestion(question, {
      homeworkSetId: options.homeworkSetId,
      studentId: options.studentId,
    }).question;
  }

  return renderQuestionVariables(question, options);
}

export function orderQuestionsByHomeworkSet(questions: Question[], homeworkSet: Pick<HomeworkSet, 'questionOrder'>): Question[] {
  const questionOrder = homeworkSet.questionOrder ?? [];
  if (questionOrder.length === 0) return questions;

  const questionsById = new Map(questions.map((question) => [question.id, question]));
  const orderedQuestions = questionOrder
    .map((questionId) => questionsById.get(questionId))
    .filter((question): question is Question => Boolean(question));
  const orderedIds = new Set(orderedQuestions.map((question) => question.id));
  const remainingQuestions = questions.filter((question) => !orderedIds.has(question.id));

  return [...orderedQuestions, ...remainingQuestions];
}

async function getStudentQuestionsContext(setId: string): Promise<StudentQuestionsContext> {
  const [generator, homeworkService] = await Promise.all([
    getQuestionGenerator(),
    getHomeworkService(),
  ]);

  const homeworkSet = await homeworkService.getHomeworkSetById(setId);
  if (!homeworkSet) {
    throw new HomeworkSetNotFoundError(setId);
  }

  const questionsService = await getQuestionsService();
  const regularQuestions = await questionsService.getQuestionsByHomeworkSet(setId);

  return {
    generator,
    homeworkSet,
    regularQuestions,
  };
}

async function getRenderedQuestionsFromContext(
  context: StudentQuestionsContext,
  setId: string,
  studentId: string,
  { createMissingInstances = true, answerQuestionIds }: StudentQuestionOptions = {},
): Promise<AssignedQuestion[]> {
  const { generator, homeworkSet, regularQuestions } = context;

  if (regularQuestions.length > 0) {
    const templateQuestions = regularQuestions.filter(
      (question) => Boolean(question.templateId) && !isInlineParameterizedQuestion(question),
    );

    if (templateQuestions.length > 0) {
      const templateService = await getTemplateService();
      if (createMissingInstances) {
        const uniqueTemplateIds = new Set(templateQuestions.map((question) => question.templateId!));
        for (const templateId of uniqueTemplateIds) {
          const seed = `${setId}-${templateId}-${studentId}`;
          await templateService.instantiateQuestion(templateId, studentId, setId, seed);
        }
      }

      const studentQuestions = await generator.getQuestionsForStudent(setId, studentId);
      const questionsByTemplateId = new Map<string, Question>();
      for (const instance of studentQuestions) {
        if (!instance.templateId) continue;
        const existing = questionsByTemplateId.get(instance.templateId);
        if (!existing || answerQuestionIds?.includes(instance.id) || !answerQuestionIds?.includes(existing.id)) {
          questionsByTemplateId.set(instance.templateId, instance);
        }
      }
      const templates = await templateService.getTemplates();

      return regularQuestions.map((question) => {
        const instance = question.templateId && !isInlineParameterizedQuestion(question)
          ? questionsByTemplateId.get(question.templateId) : undefined;
        // Older submissions used the regular question ID and its rendered wording.
        if (!instance || (question.id !== instance.id && answerQuestionIds?.includes(question.id))) {
          return renderQuestionForStudent(question, { homeworkSetId: setId, studentId, templates });
        }
        return {
          ...instance,
          ...(!createMissingInstances && { sourceQuestionId: question.id }),
          ...(question.gradingPolicy && {
            gradingPolicy: question.gradingPolicy,
            points: question.points,
            gradingRubric: question.gradingRubric,
          }),
        };
      });
    }

    const templates = await getTemplatesIfNeeded(regularQuestions);
    return renderQuestionsForStudent(orderQuestionsByHomeworkSet(regularQuestions, homeworkSet), {
      homeworkSetId: setId,
      studentId,
      templates,
    });
  }

  const isParametric = homeworkSet.questionOrder && homeworkSet.questionOrder.length > 0;

  if (isParametric && createMissingInstances) {
    const templateService = await getTemplateService();
    const errors: string[] = [];

    for (const templateId of homeworkSet.questionOrder) {
      try {
        const seed = `${setId}-${templateId}-${studentId}`;
        await templateService.instantiateQuestion(templateId, studentId, setId, seed);
      } catch (error) {
        errors.push(`Failed to instantiate template ${templateId}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }

    if (errors.length > 0) {
      throw new Error(`Failed to generate parametric questions: ${errors.join('; ')}`);
    }
  }

  const questions = await generator.getQuestionsForStudent(setId, studentId);
  return homeworkSet.questionOrder?.length
    ? homeworkSet.questionOrder
        .map((templateId) => questions.find((question) => question.templateId === templateId && answerQuestionIds?.includes(question.id))
          ?? questions.find((question) => question.templateId === templateId))
        .filter((question): question is Question => Boolean(question))
    : questions;
}

/** Render an independent lecturer preview, including legacy template-only assignments. */
export async function getLecturerPreviewQuestions(setId: string): Promise<Question[]> {
  const { homeworkSet, regularQuestions } = await getStudentQuestionsContext(setId);
  const studentId = "student-demo";
  const ordered = orderQuestionsByHomeworkSet(regularQuestions, homeworkSet);
  if (ordered.length && !ordered.some(question => question.templateId)) {
    return renderQuestionsForStudent(ordered, {homeworkSetId:setId, studentId, templates:await getTemplatesIfNeeded(ordered)});
  }
  const templates = await (await getTemplateService()).getTemplates();
  const byId = new Map(templates.map(template => [template.id, template]));
  const sample = (template: QuestionTemplate, id: string): Question => ({
    ...TemplateSystem.instantiateQuestion(template, studentId, setId, `${setId}-${template.id}-${studentId}`),
    id,
  });
  if (ordered.length) {
    return ordered.map(question => {
      const template = question.templateId && byId.get(question.templateId);
      return template && !isInlineParameterizedQuestion(question)
        ? {...question, ...sample(template, question.id), gradingPolicy:question.gradingPolicy}
        : renderQuestionForStudent(question, {homeworkSetId:setId, studentId, templates});
    });
  }
  return (homeworkSet.questionOrder || []).flatMap(id => {
    const template = byId.get(id);
    return template ? [sample(template, id)] : [];
  });
}

export async function getRenderedQuestionsForStudent(
  setId: string,
  studentId: string,
  options: StudentQuestionOptions = {},
): Promise<AssignedQuestion[]> {
  const context = await getStudentQuestionsContext(setId);
  return getRenderedQuestionsFromContext(context, setId, studentId, options);
}

export async function getRenderedQuestionsForStudents(
  setId: string,
  studentIds: string[],
  answerKeysByStudent?: Record<string, string[]>,
): Promise<Record<string, AssignedQuestion[]>> {
  const uniqueStudentIds = Array.from(new Set(studentIds.filter(Boolean)));
  const context = await getStudentQuestionsContext(setId);
  const entries = await mapWithConcurrency(uniqueStudentIds, BATCH_CONCURRENCY, async (studentId) => {
    const options = answerKeysByStudent ? { createMissingInstances: false, answerQuestionIds: answerKeysByStudent[studentId] ?? [] } : undefined;
    const questions = await getRenderedQuestionsFromContext(context, setId, studentId, options);
    return [studentId, questions] as const;
  });

  return Object.fromEntries(entries);
}
