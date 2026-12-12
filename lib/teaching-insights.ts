import type {
  InstantiatedQuestion,
  Question,
  QuestionTemplate,
  Submission,
} from "@/app/homework/types";
import { hasAnswerText } from "@/app/homework/utils/answers";
import type { CohortAttempt } from "./lecturer-attempts";
import { resolveQuestionEvidenceKey } from "./question-evidence-key";

export type EvidenceRow = {
  student: string;
  submissionId: string;
  questionId: string | null;
  points: number;
  earned: number | null;
  answered: boolean;
};
export type TeachingQuestion = {
  id: string;
  prompt: string;
  points: number;
  assessed: number;
  deductions: number;
  rows: EvidenceRow[];
};
export type TeachingReport = {
  students: number;
  participants: number;
  submitted: number;
  graded: number;
  sets: { id: string; title: string; submitted: number }[];
  selectedSetId: string | null;
  questions: TeachingQuestion[];
};

type EvidenceQuestion = Pick<
  Question,
  "id" | "prompt" | "points" | "templateId" | "gradingPolicy"
> & {
  templateOnly?: boolean;
};
type EvidenceInstance = Pick<
  InstantiatedQuestion,
  "id" | "studentId" | "templateId" | "points"
>;
type TemplateSummary = Pick<QuestionTemplate, "id" | "name" | "points">;
type StudentIdentity = { id: string; name: string; aliases: string[] };
type EvidenceSubmission = Pick<Submission, "answers" | "releasedFeedback">;

export function templateOnlyQuestions(
  order: string[],
  templates: TemplateSummary[],
  instances: EvidenceInstance[],
): EvidenceQuestion[] {
  const byId = new Map(templates.map((t) => [t.id, t]));
  const stored = new Map(instances.map((i) => [i.templateId, i]));
  const ids = new Set(order.length ? order : stored.keys());
  return Array.from(ids, (id) => ({
    id,
    templateId: id,
    templateOnly: true,
    prompt: byId.get(id)?.name || "שאלה בגרסה אישית",
    points: byId.get(id)?.points ?? stored.get(id)?.points ?? 10,
  }));
}

export function teachingQuestions(
  questions: EvidenceQuestion[],
  attempts: CohortAttempt[],
  students: StudentIdentity[],
  responses: Map<string, EvidenceSubmission>,
  instances: EvidenceInstance[],
): TeachingQuestion[] {
  const studentNames = new Map(students.map((s) => [s.id, s.name]));
  const ownerByAlias = new Map(
    students.flatMap((s) => s.aliases.map((alias) => [alias, s.id] as const)),
  );
  const byStudentTemplate = new Map<string, Map<string, EvidenceInstance[]>>();
  for (const instance of instances) {
    const owner = ownerByAlias.get(instance.studentId);
    if (!owner) continue;
    const templates =
      byStudentTemplate.get(owner) ?? new Map<string, EvidenceInstance[]>();
    const versions = templates.get(instance.templateId) ?? [];
    versions.push(instance);
    templates.set(instance.templateId, versions);
    byStudentTemplate.set(owner, templates);
  }

  const report = questions.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    points: q.points,
    assessed: 0,
    deductions: 0,
    rows: [] as EvidenceRow[],
  }));
  for (const attempt of attempts) {
    const submission = responses.get(attempt.id);
    const answers = submission?.answers ?? {};
    const released = new Map(
      submission?.releasedFeedback?.questions.map((q) => [q.id, q]),
    );
    const seen = new Set<string>();

    questions.forEach((q, index) => {
      const versions = q.templateId
        ? (byStudentTemplate.get(attempt.studentId)?.get(q.templateId) ?? [])
        : [];
      const hasEvidence = (id: string) =>
        Object.prototype.hasOwnProperty.call(answers, id) || released.has(id);
      const instance = versions.find((v) => hasEvidence(v.id)) ?? versions[0];
      const key = resolveQuestionEvidenceKey({
        baseId: q.id,
        templateId: q.templateId,
        instanceIds: versions.map((v) => v.id),
        hasEvidence,
        usedIds: seen,
      });
      const assigned = key ?? instance?.id ?? (q.templateOnly ? null : q.id);
      const questionId = assigned && !seen.has(assigned) ? assigned : null;
      if (questionId) seen.add(questionId);
      const answer = questionId ? answers[questionId] : undefined;
      const published = questionId ? released.get(questionId) : undefined;
      const score =
        published?.score ??
        (submission?.releasedFeedback ? undefined : answer?.feedback?.score);
      const earned =
        attempt.status === "graded" &&
        typeof score === "number" &&
        Number.isFinite(score)
          ? score
          : null;
      const points =
        published?.maxPoints ??
        answer?.feedback?.scoreAdjustment?.maxPoints ??
        (instance && !q.gradingPolicy && (questionId !== q.id || q.templateOnly)
          ? instance.points
          : q.points);
      const group = report[index];
      group.rows.push({
        student: studentNames.get(attempt.studentId) || attempt.email,
        submissionId: attempt.id,
        questionId,
        earned,
        points,
        answered: hasAnswerText(answer),
      });
      if (earned !== null) {
        group.assessed++;
        if (earned < points) group.deductions++;
      }
    });
  }
  return report;
}
