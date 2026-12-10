import { withFixtureEvidence } from "@/lib/grading-fixture";
import { gradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { evaluateAnswer } from "@/lib/ai-grading";
import { buildGradingInput } from "@/lib/grading-inputs";
import { getHomeworkSetById } from "@/lib/homework";
import { getRenderedQuestionsForStudent } from "@/lib/student-questions";
import { getSubmissionById, getSubmissionSummaries } from "@/lib/submissions";
import { getAnswerText, hasAnswerText } from "@/app/homework/utils/answers";
import type { SubmissionSummary } from "@/app/homework/types";

export const maxDuration = 60;

function spreadAcrossDates(summaries: SubmissionSummary[], status: "submitted" | "graded") {
  const eligible = summaries.filter(summary => summary.status === status).sort((a, b) =>
    (a.submittedAt ?? "").localeCompare(b.submittedAt ?? "") || a.id.localeCompare(b.id),
  );
  if (eligible.length < 3) return eligible;
  return [...new Set([eligible[0], eligible[Math.floor((eligible.length - 1) / 2)], eligible[eligible.length - 1], ...eligible])];
}

export async function POST(request: Request) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const { homeworkSetId, questionId, additionalGradingInstructions } = await request.json();
    if (typeof homeworkSetId !== "string" || !homeworkSetId || typeof questionId !== "string" || !questionId ||
        (additionalGradingInstructions !== undefined && typeof additionalGradingInstructions !== "string")) {
      return NextResponse.json({ error: "Choose a homework and question to preview." }, { status: 400 });
    }
    const cohort = await gradingCohort(request, homeworkSetId);
    if (cohort instanceof Response) return cohort;
    const [homework, summaries] = await Promise.all([getHomeworkSetById(homeworkSetId), getSubmissionSummaries(homeworkSetId, cohort)]);
    if (!homework) return NextResponse.json({ error: "Homework not found." }, { status: 404 });

    const priority = [...spreadAcrossDates(summaries, "submitted"), ...spreadAcrossDates(summaries, "graded")];
    const sample = [];
    for (const summary of priority) {
      const submission = await getSubmissionById(summary.id);
      if (!submission || (submission.status !== "submitted" && submission.status !== "graded")) continue;
      const questions = await getRenderedQuestionsForStudent(submission.homeworkSetId, submission.studentId, {
        createMissingInstances: false,
        answerQuestionIds: Object.keys(submission.answers),
      });
      const question = questions.find(q => q.id === questionId || q.sourceQuestionId === questionId) ?? questions.find(q => q.templateId === questionId);
      if (!question) return NextResponse.json({ error: "Assigned question unavailable." }, { status: 422 });
      const answer = submission.answers[question.id] ?? (question.templateId ? submission.answers[question.templateId] : undefined);
      if (!answer || !hasAnswerText(answer)) continue;
      const input = buildGradingInput(homework.id, question, answer, homework.homeworkType, additionalGradingInstructions);
      sample.push({ summary, question, input: await withFixtureEvidence(input, question.datasetId || homework.selectedDatasetId, submission.studentTableData), sql: getAnswerText(answer) });
      if (sample.length === 3) break;
    }
    const results = await Promise.all(sample.map(async ({ summary, question, input, sql }) => ({
      submissionId: summary.id,
      studentId: summary.studentId,
      studentName: summary.studentName,
      studentIdNumber: summary.studentIdNumber,
      studentEmail: summary.studentEmail,
      questionPrompt: question.prompt,
      questionInstructions: question.instructions,
      sql,
      result: await evaluateAnswer(input),
    })));
    return NextResponse.json({ success: true, questionId, questionPrompt: sample[0]?.question.prompt ?? "", results });
  } catch (error) {
    console.error("Michael preview failed", error);
    return NextResponse.json({ error: "Could not preview this question." }, { status: 500 });
  }
}
