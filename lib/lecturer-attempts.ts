import type { Db, ObjectId } from "mongodb";
import type { HomeworkSet, Submission } from "@/app/homework/types";
import { buildCohortQuery, isPrivilegedUserRecord, type AcademicPeriod } from "./academic-period";
import { COLLECTIONS } from "./database";
import { buildHomeworkSetLookupQuery } from "./homework-set-ids";
import type { HomeworkSetModel, SubmissionModel } from "./models";
import type { UserModel } from "./users";

export function studentAliases(user: UserModel): string[] {
  return [
    ...new Set(
      [user._id?.toString(), user.id, user.email?.trim(), user.email?.trim().toLowerCase()].filter(
        (v): v is string => Boolean(v),
      ),
    ),
  ];
}

export async function getLecturerStudents(db: Db, period?: AcademicPeriod | null) {
  const query = buildCohortQuery(period);
  const users = await db
    .collection(COLLECTIONS.USERS)
    .find(query)
    .project<UserModel & { _id: ObjectId }>({
      id: 1,
      email: 1,
      name: 1,
      firstName: 1,
      lastName: 1,
      studentIdNumber: 1,
      role: 1,
    })
    .sort({ lastName: 1, firstName: 1, name: 1, email: 1 })
    .toArray();
  return users.filter((user) => user.email && !isPrivilegedUserRecord(user));
}

type AttemptOrder = Pick<SubmissionModel, "_id" | "id" | "updatedAt" | "attemptNumber">;

export function isLaterAttempt(
  candidate: AttemptOrder,
  current: AttemptOrder | undefined,
): boolean {
  if (!current) return true;
  const difference = (candidate.attemptNumber ?? 1) - (current.attemptNumber ?? 1);
  if (difference) return difference > 0;
  const time = (Date.parse(candidate.updatedAt) || 0) - (Date.parse(current.updatedAt) || 0);
  if (time) return time > 0;
  return (candidate._id?.toString() || candidate.id) > (current._id?.toString() || current.id);
}

export type LecturerSet = Pick<
  HomeworkSet,
  | "id"
  | "title"
  | "createdAt"
  | "dueAt"
  | "availableFrom"
  | "availableUntil"
  | "visibility"
  | "published"
>;
export interface CohortAttempt {
  id: string;
  setId: string;
  studentId: string;
  email: string;
  status: Submission["status"];
  hasDraft: boolean;
  submittedAt?: string;
}

export async function getCohortAttempts(db: Db, period: AcademicPeriod, setId?: string) {
  const [users, homework] = await Promise.all([
    getLecturerStudents(db, period),
    db
      .collection<HomeworkSetModel>(COLLECTIONS.HOMEWORK_SETS)
      .find(
        setId ? buildHomeworkSetLookupQuery(setId) : {},
        {
          projection: {
            id: 1,
            title: 1,
            dueAt: 1,
            createdAt: 1,
            availableFrom: 1,
            availableUntil: 1,
            visibility: 1,
            published: 1,
          },
        },
      )
      .toArray(),
  ]);
  const students = users.map((user) => ({
    id: user._id.toString(),
    aliases: studentAliases(user),
    email: user.email.trim().toLowerCase(),
    name: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
  }));
  const byStudentAlias = new Map(
    students.flatMap((student) => student.aliases.map((alias) => [alias, student] as const)),
  );
  const sets: LecturerSet[] = homework.map((set) => ({
    id: set._id.toString(),
    title: set.title,
    createdAt: set.createdAt,
    dueAt: set.dueAt,
    availableFrom: set.availableFrom,
    availableUntil: set.availableUntil,
    visibility: set.visibility,
    published: set.published,
  }));
  const bySetAlias = new Map(
    homework.flatMap((set, i) =>
      [set.id, set._id.toString()].map((alias) => [alias, sets[i]] as const),
    ),
  );
  const records = await db
    .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
    .find(
      { studentId: { $in: [...byStudentAlias.keys()] }, ...(setId && { homeworkSetId: { $in: [...bySetAlias.keys()] } }) },
      {
        projection: {
          id: 1,
          homeworkSetId: 1,
          studentId: 1,
          attemptNumber: 1,
          updatedAt: 1,
          status: 1,
          submittedAt: 1,
          "gradingDraft.attemptNumber": 1,
        },
      },
    )
    .toArray();
  const latest = new Map<string, { record: SubmissionModel; attempt: CohortAttempt }>();
  for (const record of records) {
    const student = byStudentAlias.get(record.studentId);
    const set = bySetAlias.get(record.homeworkSetId);
    if (!set || !student) continue;
    const key = JSON.stringify([set.id, student.id]);
    if (!isLaterAttempt(record, latest.get(key)?.record)) continue;
    const submittedTime = record.submittedAt ? new Date(record.submittedAt).getTime() : NaN;
    latest.set(key, {
      record,
      attempt: {
        id: record._id.toString(),
        setId: set.id,
        studentId: student.id,
        email: student.email,
        status: record.status,
        hasDraft: record.gradingDraft?.attemptNumber === (record.attemptNumber ?? 1),
        submittedAt: Number.isFinite(submittedTime)
          ? new Date(submittedTime).toISOString()
          : undefined,
      },
    });
  }
  return { students, sets, attempts: [...latest.values()].map((item) => item.attempt) };
}
