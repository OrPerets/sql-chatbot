import type { Feedback, HomeworkType, SqlAnswer, Submission } from "../app/homework/types";
import { getAnswerText, hasAnswerText, hasStaleSavedOutput } from "../app/homework/utils/answers";
import type { AssignedQuestion } from "./student-questions";
import type { AIGradingInput, AIGradingResult } from "./ai-grading";
import { isMichaelNote, michaelGradingComment } from "./grading-feedback";
import { enrichHomeworkOneGradingInput } from "./homework-one-grading";

export function buildGradingInput(
  setId: string,
  question: AssignedQuestion,
  answer: SqlAnswer,
  answerType: HomeworkType = "sql",
  additionalInstructions?: string,
): AIGradingInput {
  const input = enrichHomeworkOneGradingInput(setId, {
    questionId: question.sourceQuestionId ?? question.id,
    questionPrompt: question.prompt,
    questionInstructions: question.instructions,
    referenceSql: question.starterSql,
    answerType,
    homeworkType: answerType,
    studentExpression: answer.expression,
    expectedSchema: question.expectedResultSchema ?? [],
    maxPoints: question.points ?? 10,
    rubricCriteria: question.gradingRubric ?? [],
    studentSql: getAnswerText(answer),
    studentResults: hasStaleSavedOutput(answer) ? undefined : answer.resultPreview,
  }, question);
  if (additionalInstructions?.trim()) {
    input.questionInstructions += "\n\nהנחיות המרצה להערכה\n" + additionalInstructions.trim();
  }
  return { ...input, questionId: question.id };
}

export function makeMichaelFeedback(
  previous: Feedback | undefined,
  result: AIGradingResult,
  maxPoints: number,
  overwriteNotes = false,
): Feedback {
  const originalScore = result.scoreAdjustment?.originalScore ?? result.score;
  const comment = michaelGradingComment(originalScore, result.scoreAdjustment?.originalMax ?? maxPoints, result.comment);
  const keepInstructor = !overwriteNotes && previous && !isMichaelNote(previous)
    && (previous.instructorNotesSource === "instructor" || Boolean(previous.instructorNotes?.trim()));
  const previousFeedback = { ...previous };
  delete previousFeedback.scoreAdjustment;
  return {
    ...previousFeedback,
    questionId: result.questionId,
    score: result.score,
    instructorNotes: keepInstructor ? previous.instructorNotes : comment,
    instructorNotesSource: keepInstructor ? "instructor" : "michael",
    rubricBreakdown: result.rubricBreakdown ?? [],
    ...(result.scoreAdjustment && { scoreAdjustment: result.scoreAdjustment }),
    michaelEvaluation: { score: originalScore, comment, confidence: result.confidence, ...(result.deductions && { deductions: result.deductions }), ...(result.fixtureEvidence && { fixtureEvidence: result.fixtureEvidence }), ...result.breakdown },
  };
}

export function makeGradedAnswers(
  submission: Submission,
  results: AIGradingResult[],
  inputs: Pick<AIGradingInput, "questionId" | "maxPoints">[],
): { answers: Submission["answers"]; overallScore: number } {
  const maximums = new Map(inputs.map(input => [input.questionId, input.maxPoints]));
  const byId = new Map(results.map(result => [result.questionId, result]));
  const attempted = Object.entries(submission.answers).filter(([, answer]) => hasAnswerText(answer));
  if (byId.size !== results.length || results.length !== attempted.length) {
    throw new Error("The evaluation must cover every attempted answer exactly once.");
  }

  const answers = { ...submission.answers };
  let overallScore = 0;
  for (const [questionId, answer] of Object.entries(answers)) {
    if (!hasAnswerText(answer)) {
      if (answer.feedback) {
        const feedback = { ...answer.feedback, score: 0, rubricBreakdown: [] };
        delete feedback.scoreAdjustment;
        answers[questionId] = { ...answer, feedback };
      }
      continue;
    }

    const result = byId.get(questionId);
    const maxPoints = maximums.get(questionId);
    if (!result || maxPoints === undefined || !Number.isFinite(result.score) || result.score < 0 || result.score > maxPoints) {
      throw new Error("An answer is missing a valid evaluation.");
    }
    overallScore += result.score;
    answers[questionId] = { ...answer, feedback: makeMichaelFeedback(answer.feedback, result, maxPoints) };
  }
  return { answers, overallScore: Number(overallScore.toFixed(8)) };
}
