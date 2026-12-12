import { type Db, ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { AdminAuthError, requireAdmin } from "@/lib/admin-auth";
import { parseAcademicPeriodFromSearchParams } from "@/lib/academic-period";
import { COLLECTIONS, executeWithRetry } from "@/lib/database";
import { type CohortAttempt, getCohortAttempts } from "@/lib/lecturer-attempts";
import type {
  HomeworkSetModel,
  InstantiatedQuestionModel,
  QuestionTemplateModel,
  SubmissionModel,
} from "@/lib/models";
import {
  isInlineParameterizedQuestion,
  orderQuestionsByHomeworkSet,
} from "@/lib/student-questions";
import { QuestionsService } from "@/lib/questions";
import {
  teachingQuestions,
  templateOnlyQuestions,
  type TeachingReport,
} from "@/lib/teaching-insights";

export const dynamic = "force-dynamic";

async function loadQuestions(
  db: Db,
  setId: string,
  attempts: CohortAttempt[],
  students: Awaited<ReturnType<typeof getCohortAttempts>>["students"],
) {
  const [set, questions, submissions] = await Promise.all([
    db
      .collection<HomeworkSetModel>(COLLECTIONS.HOMEWORK_SETS)
      .findOne(
        { _id: new ObjectId(setId) },
        { projection: { id: 1, questionOrder: 1 } },
      ),
    new QuestionsService(db).getQuestionsByHomeworkSet(setId),
    db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .find(
        { _id: { $in: attempts.map((a) => new ObjectId(a.id)) } },
        { projection: { answers: 1, releasedFeedback: 1 } },
      )
      .toArray(),
  ]);
  if (!set) return [];
  const order = set.questionOrder ?? [];
  const catalog = orderQuestionsByHomeworkSet(questions, {
    questionOrder: order,
  }).map((q) =>
    isInlineParameterizedQuestion(q) ? { ...q, templateId: undefined } : q,
  );
  const studentIds = new Set(attempts.map((a) => a.studentId));
  const participants = students.filter((s) => studentIds.has(s.id));
  const instances =
    !catalog.length || catalog.some((q) => q.templateId)
      ? await db
          .collection<InstantiatedQuestionModel>(
            COLLECTIONS.INSTANTIATED_QUESTIONS,
          )
          .find(
            {
              homeworkSetId: { $in: [setId, set.id] },
              studentId: { $in: participants.flatMap((s) => s.aliases) },
            },
            { projection: { id: 1, studentId: 1, templateId: 1, points: 1 } },
          )
          .sort({ createdAt: 1 })
          .toArray()
      : [];
  const templateIds = order.length
    ? order
    : [...new Set(instances.map((i) => i.templateId))];
  const templates =
    !catalog.length && templateIds.length
      ? await db
          .collection<QuestionTemplateModel>(COLLECTIONS.QUESTION_TEMPLATES)
          .find(
            { id: { $in: templateIds } },
            { projection: { id: 1, name: 1, points: 1 } },
          )
          .toArray()
      : [];
  return teachingQuestions(
    catalog.length
      ? catalog
      : templateOnlyQuestions(order, templates, instances),
    attempts,
    participants,
    new Map(submissions.map((s) => [s._id.toString(), s] as const)),
    instances,
  );
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const period = parseAcademicPeriodFromSearchParams(params);
    if (!period)
      return NextResponse.json(
        { error: "Missing academic year and semester" },
        { status: 400 },
      );
    const report = await executeWithRetry(async (db) => {
      const cohort = await getCohortAttempts(db, period);
      const submitted = cohort.attempts.filter(
        (a) => a.status === "submitted" || a.status === "graded",
      );
      const counts = new Map<string, number>();
      for (const a of submitted)
        counts.set(a.setId, (counts.get(a.setId) || 0) + 1);
      const sets = cohort.sets
        .filter((s) => counts.has(s.id))
        .sort((a, b) => Date.parse(b.dueAt) - Date.parse(a.dueAt))
        .map((s) => ({
          id: s.id,
          title: s.title,
          submitted: counts.get(s.id)!,
        }));
      const requested = params.get("setId");
      const selectedSetId =
        sets.find((s) => s.id === requested)?.id ?? sets[0]?.id ?? null;
      const selected = submitted.filter((a) => a.setId === selectedSetId);
      return {
        students: cohort.students.length,
        participants: new Set(submitted.map((a) => a.studentId)).size,
        submitted: submitted.length,
        graded: submitted.filter((a) => a.status === "graded").length,
        sets,
        selectedSetId,
        questions: selectedSetId
          ? await loadQuestions(db, selectedSetId, selected, cohort.students)
          : [],
      } satisfies TeachingReport;
    });
    return NextResponse.json(report, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AdminAuthError)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    console.error("Failed to load teaching insights", e);
    return NextResponse.json(
      { error: "Teaching insights unavailable" },
      { status: 500 },
    );
  }
}
