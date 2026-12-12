import { parseAcademicPeriodFromSearchParams } from "@/lib/academic-period";
import type { Viewport } from "next";
import { GradeHomeworkClient } from "./GradeHomeworkClient";

export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 10, userScalable: true };

interface GradePageProps {
  params: Promise<{ setId: string }>;
  searchParams?: Promise<{ submissionId?: string; questionId?: string; returnTo?: string; year?: string; semester?: string }>;
}

export default async function GradeHomeworkPage({ params, searchParams }: GradePageProps) {
  const { setId } = await params;
  const query = (await searchParams) ?? {};
  const returnTo = typeof query.returnTo === "string" && /^\/admin(?:[/?]|$)/.test(query.returnTo) && !/[\\\x00-\x20]/.test(query.returnTo)
    ? query.returnTo : undefined;
  const periodParams = new URLSearchParams();
  for (const key of ["year", "semester"] as const) {
    if (typeof query[key] === "string") periodParams.set(key, query[key]);
  }
  const period = parseAcademicPeriodFromSearchParams(periodParams);
  if ((query.year !== undefined || query.semester !== undefined) && !period) {
    return <main dir="rtl"><h1>יש לבחור שנה וסמסטר</h1><a href="/admin">חזרה למסך המרצה</a></main>;
  }
  return <GradeHomeworkClient key={JSON.stringify([setId, periodParams.toString(), query.submissionId, query.questionId])} period={period ?? undefined} setId={setId} initialSubmission={query.submissionId} initialQuestion={query.questionId} returnTo={returnTo} />;
}
