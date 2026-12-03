import type { Db } from "mongodb";
import type { AcademicPeriod } from "./academic-period";
import { COLLECTIONS } from "./database";
import { getAvailabilityState } from "./deadline-utils";
import { getCohortAttempts } from "./lecturer-attempts";

export type QueueFilter = "awaiting_review" | "review_draft" | "blocked_drafts";
export interface QueueGroup {
  setId: string;
  title: string;
  count: number;
  firstSubmissionId: string;
}
export type LecturerQueue = Record<QueueFilter, QueueGroup[]> & { receivedCount: number };

export async function getLecturerQueue(
  db: Db,
  period: AcademicPeriod,
  now = new Date(),
): Promise<LecturerQueue> {
  const { sets, attempts } = await getCohortAttempts(db, period);
  const setById = new Map(sets.map((set) => [set.id, set]));
  const openAttempts = attempts.filter((attempt) => attempt.status === "in_progress");
  const overrides = openAttempts.length
    ? await db
        .collection(COLLECTIONS.HOMEWORK_ACCESS_OVERRIDES)
        .find(
          {
            homeworkSetId: { $in: [...new Set(openAttempts.map((attempt) => attempt.setId))] },
            userEmail: { $in: [...new Set(openAttempts.map((attempt) => attempt.email))] },
          },
          { projection: { homeworkSetId: 1, userEmail: 1, availableFrom: 1, availableUntil: 1 } },
        )
        .toArray()
    : [];
  const windows = new Map(
    overrides.map((row) => [
      JSON.stringify([row.homeworkSetId, row.userEmail]),
      {
        availableFrom: row.availableFrom,
        availableUntil: row.availableUntil,
        strict: true,
      },
    ]),
  );
  const groups: Record<QueueFilter, Map<string, QueueGroup>> = {
    awaiting_review: new Map(),
    review_draft: new Map(),
    blocked_drafts: new Map(),
  };
  attempts.sort(
    (a, b) => (a.submittedAt || "").localeCompare(b.submittedAt || "") || a.id.localeCompare(b.id),
  );
  for (const attempt of attempts) {
    const set = setById.get(attempt.setId);
    if (!set) continue;
    let filter: QueueFilter;
    if (attempt.hasDraft && attempt.status !== "in_progress") filter = "review_draft";
    else if (attempt.status === "submitted") filter = "awaiting_review";
    else if (
      attempt.status === "in_progress" &&
      set.published &&
      set.visibility !== "archived" &&
      getAvailabilityState(
        set,
        attempt.email,
        now,
        windows.get(JSON.stringify([set.id, attempt.email])),
      ) === "closed"
    )
      filter = "blocked_drafts";
    else continue;
    const group = groups[filter].get(set.id);
    if (group) group.count += 1;
    else
      groups[filter].set(set.id, {
        setId: set.id,
        title: set.title,
        count: 1,
        firstSubmissionId: attempt.id,
      });
  }
  return {
    receivedCount: attempts.filter(
      (attempt) => attempt.status === "submitted" || attempt.status === "graded",
    ).length,
    awaiting_review: [...groups.awaiting_review.values()],
    review_draft: [...groups.review_draft.values()],
    blocked_drafts: [...groups.blocked_drafts.values()],
  };
}
