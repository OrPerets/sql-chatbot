import type { GradingScope } from "./submissionService";
import { http } from "./http";
import type {
  HomeworkQueryParams,
  HomeworkSet,
  HomeworkSummary,
  PaginatedResponse,
  Question,
  PublishGradesResult,
} from "../types";

const BASE_PATH = "/api/homework";

type HomeworkSetRequestParams = {
  role?: string;
  studentId?: string;
  email?: string;
  allowUnavailablePreview?: boolean;
};

export async function listHomeworkSets(
  params?: HomeworkQueryParams & { page?: number; pageSize?: number; role?: string },
): Promise<PaginatedResponse<HomeworkSummary>> {
  return http(`${BASE_PATH}`, {
    params: params as Record<string, string | number | boolean | undefined>,
    method: "GET",
  });
}

export async function getHomeworkSet(
  setId: string,
  params?: string | HomeworkSetRequestParams,
): Promise<HomeworkSet> {
  const requestParams = typeof params === "string" ? { role: params } : params;

  return http(`${BASE_PATH}/${setId}`, { 
    method: "GET",
    params: requestParams,
  });
}

export async function getHomeworkQuestions(setId: string, studentId?: string, preview = false, reviewAnswerIds?: string[]): Promise<Question[]> {
  if (studentId) {
    // For students, get parametric questions
    const params = new URLSearchParams();
    if (preview) params.set("preview", "true");
    if (reviewAnswerIds) {
      params.set("review", "1");
      for (const id of reviewAnswerIds) params.append("answer", id);
    }
    return http(`${BASE_PATH}/${setId}/questions/student/${encodeURIComponent(studentId)}?${params}`, { method: "GET" });
  } else {
    // For admins, get regular questions
    return http(`${BASE_PATH}/${setId}/questions`, { method: "GET", params: preview ? { gradingCatalog: "1" } : undefined });
  }
}

export async function getHomeworkQuestionsForStudents(
  setId: string,
  studentIds: string[],
  answerKeysByStudent?: Record<string, string[]>,
): Promise<Record<string, Question[]>> {
  return http(`${BASE_PATH}/${setId}/questions/student`, {
    method: "POST",
    body: JSON.stringify({ studentIds, answerKeysByStudent }),
  });
}

export interface UpsertQuestionPayload extends Partial<Question> {
  id?: string;
}

export async function upsertQuestion(setId: string, payload: UpsertQuestionPayload): Promise<Question> {
  return http(`${BASE_PATH}/${setId}/questions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface CreateHomeworkPayload extends Partial<HomeworkSet> {
  questions?: UpsertQuestionPayload[];
}

export async function createHomeworkSet(payload: CreateHomeworkPayload): Promise<HomeworkSet> {
  return http(`${BASE_PATH}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateHomeworkSet(setId: string, payload: Partial<HomeworkSet>): Promise<HomeworkSet> {
  return http(`${BASE_PATH}/${setId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteQuestion(setId: string, questionId: string): Promise<void> {
  await http(`${BASE_PATH}/${setId}/questions/${questionId}`, { method: "DELETE" });
}

export interface SaveHomeworkDraftPayload extends Partial<HomeworkSet> {
  questions?: Question[];
}

export async function saveHomeworkDraft(setId: string, payload: SaveHomeworkDraftPayload): Promise<HomeworkSet & { questions?: Question[] }> {
  return http(`${BASE_PATH}/${setId}/draft`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function publishHomework(setId: string, published: boolean): Promise<HomeworkSet> {
  return http(`${BASE_PATH}/${setId}`, {
    method: "PATCH",
    body: JSON.stringify({ published }),
  });
}

export async function publishHomeworkGrades(setId: string, scope?: GradingScope): Promise<PublishGradesResult> {
  return http(`${BASE_PATH}/${setId}/publish-grades`, {
    method: "POST", params: { ...scope },
  });
}
