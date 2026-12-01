import type { HomeworkType, Question, SqlAnswer, Submission } from "../app/homework/types";
import { getAnswerText, hasAnswerText } from "../app/homework/utils/answers";
import type { AIGradingInput, AIGradingResult } from "./ai-grading";
import { enrichHomeworkOneGradingInput } from "./homework-one-grading";

export function buildGradingInput(
  setId: string,
  question: Question,
  answer: SqlAnswer,
  answerType: HomeworkType = "sql",
  additionalInstructions?: string,
): AIGradingInput {
  const input = enrichHomeworkOneGradingInput(setId, {
    questionId: question.id,
    questionPrompt: question.prompt,
    questionInstructions: question.instructions,
    referenceSql: question.starterSql,
    answerType,
    expectedSchema: question.expectedResultSchema ?? [],
    maxPoints: question.points ?? 10,
    rubricCriteria: question.gradingRubric ?? [],
    studentSql: getAnswerText(answer),
    studentResults: answer.resultPreview,
  });
  if (additionalInstructions?.trim()) {
    input.questionInstructions += "\n\nהנחיות המרצה להערכה\n" + additionalInstructions.trim();
  }
  return input;
}

export function makeGradedAnswers(
  submission: Submission,
  results: AIGradingResult[],
): { answers: Submission["answers"]; overallScore: number } {
  const byId = new Map(results.map(result => [result.questionId, result]));
  const attempted = Object.entries(submission.answers).filter(([, answer]) => hasAnswerText(answer));
  if (byId.size !== results.length || results.length !== attempted.length) {
    throw new Error("The evaluation must cover every attempted answer exactly once.");
  }

  const answers = { ...submission.answers };
  let overallScore = 0;
  for (const [questionId, answer] of Object.entries(answers)) {
    if (!hasAnswerText(answer)) {
      if (answer.feedback) answers[questionId] = { ...answer, feedback: { ...answer.feedback, score: 0, rubricBreakdown: [] } };
      continue;
    }

    const result = byId.get(questionId);
    if (!result || !Number.isFinite(result.score) || result.score < 0 || !result.comment?.trim()) {
      throw new Error("An answer is missing a valid evaluation.");
    }
    overallScore += result.score;
    answers[questionId] = {
      ...answer,
      feedback: {
        ...answer.feedback,
        questionId,
        score: result.score,
        instructorNotes: answer.feedback?.instructorNotes?.trim() || result.comment,
        rubricBreakdown: result.rubricBreakdown ?? [],
        michaelEvaluation: {
          score: result.score,
          comment: result.comment,
          confidence: result.confidence,
          ...result.breakdown,
        },
      },
    };
  }
  return { answers, overallScore };
}
