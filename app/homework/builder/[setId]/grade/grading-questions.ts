import type { Question, Submission } from "@/app/homework/types";
import { resolveQuestionEvidenceKey } from "@/lib/question-evidence-key";

type AssignedQuestion = Question & { sourceQuestionId?: string };

export function buildQuestionLookup(questions: AssignedQuestion[] = []) {
  const lookup = new Map<string, AssignedQuestion>();
  for (const question of questions) {
    lookup.set(question.id, question);
    if (question.sourceQuestionId) lookup.set(question.sourceQuestionId, question);
    if (question.templateId && !lookup.has(question.templateId)) lookup.set(question.templateId, question);
  }
  return lookup;
}

export function resolveQuestionFromLookup(id: string, base?: Question, lookup?: Map<string, Question>) {
  return lookup?.get(id) ?? (base?.templateId ? lookup?.get(base.templateId) : undefined) ?? base;
}

export function reviewAnswerId(submission: Submission, base: Question, assigned?: Question) {
  return resolveQuestionEvidenceKey({
    baseId: base.id, templateId: base.templateId ?? assigned?.templateId,
    instanceIds: assigned ? [assigned.id] : [],
    hasEvidence: id => Object.hasOwn(submission.answers, id),
  });
}

export function answerKeysByStudent(submissions: Submission[]) {
  const keys: Record<string, string[]> = Object.create(null);
  for (const submission of submissions) {
    keys[submission.studentId] = [...new Set([...(keys[submission.studentId] ?? []), ...Object.keys(submission.answers)])];
  }
  return keys;
}

export function catalogAnswers(submission: Submission, questions: Question[], assigned: Question[]) {
  const lookup = buildQuestionLookup(assigned);
  const answers: Submission["answers"] = {};
  for (const question of questions) {
    const id = reviewAnswerId(submission, question, resolveQuestionFromLookup(question.id, question, lookup));
    if (id) answers[question.id] = submission.answers[id];
  }
  return { ...submission, answers };
}
