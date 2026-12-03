import { http } from "./http";
import type { AnalyticsEvent, QuestionAnalyticsStats } from "../types";

export async function listAnalyticsEvents(setId: string) {
  return http<AnalyticsEvent[]>(`/api/analytics/homework/${setId}`, { method: "GET" });
}

export async function getQuestionAnalyticsStats(params: {
  setId?: string;
  year?: number;
  semester?: number;
  questionId?: string;
  templateId?: string;
  studentId?: string;
  from?: string;
  to?: string;
}) {
  const searchParams = new URLSearchParams();
  if (params.setId) searchParams.set("setId", params.setId);
  if (params.year) searchParams.set("year", String(params.year));
  if (params.semester) searchParams.set("semester", String(params.semester));
  if (params.questionId) searchParams.set("questionId", params.questionId);
  if (params.templateId) searchParams.set("templateId", params.templateId);
  if (params.studentId) searchParams.set("studentId", params.studentId);
  if (params.from) searchParams.set("from", params.from);
  if (params.to) searchParams.set("to", params.to);

  const response = await http<{ stats: QuestionAnalyticsStats[] }>(
    `/api/analytics/question/stats?${searchParams.toString()}`,
    { method: "GET" }
  );

  return response.stats;
}
