import { createHash } from "node:crypto";
import type { ReleasedFeedback, Submission } from "@/app/homework/types";
import { hasAnswerText } from "@/app/homework/utils/answers";
import { deductionComment, isMichaelNote } from "./grading-feedback";
import { getRenderedQuestionsForStudent } from "./student-questions";

export async function buildReleasePreview(submission: Submission) {
  const questions = await getRenderedQuestionsForStudent(submission.homeworkSetId, submission.studentId, {
    createMissingInstances: false, answerQuestionIds: Object.keys(submission.answers),
  });
  const rows: ReleasedFeedback["questions"] = [];
  const seen = new Set<string>();
  for (const question of questions ?? []) {
    const id = [question.id, question.templateId, question.sourceQuestionId]
      .find(key => key && !seen.has(key) && submission.answers[key]) ?? question.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const answer = submission.answers[id];
    const score = hasAnswerText(answer) ? answer?.feedback?.score ?? 0 : 0;
    const feedback = answer?.feedback;
    const note = (feedback && !isMichaelNote(feedback) && feedback.instructorNotes?.trim()) || deductionComment(feedback, question.points);
    rows.push({ id, prompt: question.prompt, maxPoints: question.points, score, note });
  }
  for (const [id, answer] of Object.entries(submission.answers)) {
    if (seen.has(id)) continue;
    rows.push({id, prompt: "", score: hasAnswerText(answer) ? answer.feedback?.score ?? 0 : 0, note: answer.feedback?.instructorNotes?.trim() ?? ""});
  }
  const report: ReleasedFeedback = { score: Number(rows.reduce((total, row) => total + row.score, 0).toFixed(8)), questions: rows };
  const digest = createHash("sha256").update(JSON.stringify(report)).digest("hex");
  const releaseId = createHash("sha256").update(JSON.stringify([submission.id, submission.attemptNumber, submission.updatedAt, digest])).digest("hex");
  return { report, digest, releaseId };
}
