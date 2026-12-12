import { NextResponse } from "next/server";
import { parseAcademicPeriodFromSearchParams } from "./academic-period";
import { executeWithRetry } from "./database";
import { getCohortAttempts } from "./lecturer-attempts";

/** An unscoped builder URL refers to the whole assignment. Scoped URLs use today's latest attempts. */
export async function gradingCohort(request: Request, pathSetId?: string): Promise<Set<string> | undefined | Response> {
  const params = new URL(request.url).searchParams;
  if (!params.has("year") && !params.has("semester")) return undefined;
  const period = parseAcademicPeriodFromSearchParams(params);
  const setId = pathSetId || params.get("setId");
  if (!period || !setId) return NextResponse.json({ error: "Choose an assignment and academic period." }, { status: 400 });
  const { attempts } = await executeWithRetry(db => getCohortAttempts(db, period, setId));
  return new Set(attempts.map(attempt => attempt.id));
}

export async function checkGradingCohort(request: Request, ids: string[], setId?: string): Promise<Response | undefined> {
  const cohort = await gradingCohort(request, setId);
  if (cohort instanceof Response) return cohort;
  if (cohort && ids.some(id => !cohort.has(id))) {
    return NextResponse.json({ error: "This submission is outside the selected academic period." }, { status: 404 });
  }
}
