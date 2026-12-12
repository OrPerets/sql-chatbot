import { withFixtureEvidence } from "@/lib/grading-fixture";
import { checkGradingCohort } from "@/lib/grading-cohort";
import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from "next/server";
import { evaluateAnswer, type AIGradingResult } from "@/lib/ai-grading";
import { buildGradingInput, makeGradedAnswers } from "@/lib/grading-inputs";
import { getHomeworkSetById } from "@/lib/homework";
import { getRenderedQuestionsForStudent } from "@/lib/student-questions";
import { getSubmissionById, saveMichaelDraftIfSubmitted } from "@/lib/submissions";
import { hasAnswerText } from "@/app/homework/utils/answers";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const { homeworkSetId, submissionIds, additionalGradingInstructions } = await request.json();
    if (typeof homeworkSetId !== "string" || !homeworkSetId ||
        !Array.isArray(submissionIds) || submissionIds.length !== 1 || typeof submissionIds[0] !== "string" ||
        (additionalGradingInstructions !== undefined && typeof additionalGradingInstructions !== "string")) {
      return NextResponse.json({ error: "Choose one submitted assignment to grade." }, { status: 400 });
    }

    const outsideCohort = await checkGradingCohort(request, submissionIds, homeworkSetId);
    if (outsideCohort) return outsideCohort;
    const [homework, submission] = await Promise.all([
      getHomeworkSetById(homeworkSetId),
      getSubmissionById(submissionIds[0], true),
    ]);
    if (!homework || !submission) {
      return NextResponse.json({ error: "Homework or submission not found." }, { status: 404 });
    }
    if (submission.homeworkSetId !== homeworkSetId && submission.homeworkSetId !== homework.id) {
      const owner = await getHomeworkSetById(submission.homeworkSetId);
      if (owner?.id !== homework.id) {
        return NextResponse.json({ error: "Submission not found in this homework." }, { status: 404 });
      }
    }
    if (submission.gradingDraft) {
      return NextResponse.json({ error: "An instructor is already reviewing this submission." }, { status: 409 });
    }
    if (submission.status !== "submitted") {
      return NextResponse.json({ error: "Only submitted, ungraded assignments can be graded." }, { status: 409 });
    }

    const questions = await getRenderedQuestionsForStudent(submission.homeworkSetId, submission.studentId, {
      createMissingInstances: false,
      answerQuestionIds: Object.keys(submission.answers),
    });
    const attempted = Object.entries(submission.answers).filter(([, answer]) => hasAnswerText(answer));
    const inputs = attempted.map(([questionId, answer]) => {
      const question = questions.find(q => q.id === questionId) ?? questions.find(q => q.templateId === questionId);
      if (!question) throw new Error("An attempted answer could not be matched to its assigned question.");
      const input = buildGradingInput(homework.id, question, answer, homework.homeworkType, additionalGradingInstructions);
      return { ...input, questionId, datasetId: question.datasetId || homework.selectedDatasetId };
    });

    const results: AIGradingResult[] = [];
    for (let start = 0; start < inputs.length; start += 5) {
      results.push(...await Promise.all(inputs.slice(start, start + 5).map(async ({ datasetId, ...input }) =>
        evaluateAnswer(await withFixtureEvidence(input, datasetId, submission.studentTableData)),
      )));
    }
    const { answers, overallScore } = makeGradedAnswers(submission, results, inputs);
    if (!await saveMichaelDraftIfSubmitted(submission, answers, overallScore)) {
      return NextResponse.json({ error: "The submission changed during evaluation. Refresh and review it." }, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      results: [{ submissionId: submission.id, studentId: submission.studentId, results, totalScore: overallScore, draftSavedAt: new Date().toISOString() }],
      totalSubmissions: 1,
      totalQuestionsGraded: results.length,
    });
  } catch (error) {
    console.error("Michael submission evaluation failed", error);
    return NextResponse.json({ error: "Evaluation failed. Refresh the submission before retrying." }, { status: 500 });
  }
}
