import { NextResponse } from "next/server";
import { AdminAuthError, requireAdmin } from "@/lib/admin-auth";
import { parseAcademicPeriodFromSearchParams } from "@/lib/academic-period";
import { executeWithRetry } from "@/lib/database";
import { getLecturerQueue } from "@/lib/lecturer-queue";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const period = parseAcademicPeriodFromSearchParams(new URL(request.url).searchParams);
    if (!period)
      return NextResponse.json({ error: "יש לבחור שנת לימודים וסמסטר." }, { status: 400 });
    const queue = await executeWithRetry((db) => getLecturerQueue(db, period));
    return NextResponse.json(queue, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof AdminAuthError)
      return NextResponse.json({ error: "Forbidden" }, { status: error.status });
    console.error("Unable to load lecturer queue", error);
    return NextResponse.json({ error: "טעינת ההגשות נכשלה." }, { status: 500 });
  }
}
