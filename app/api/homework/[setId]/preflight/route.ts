import { requireInstructorOrAdmin } from "@/lib/admin-auth";
import { getHomeworkSetById } from "@/lib/homework";
import { getLecturerPreviewQuestions } from "@/lib/student-questions";
import { getDatasetById } from "@/lib/datasets";
import { compareFixture, runFixture } from "@/lib/sql-fixture";
import { after } from "next/server";
import { ObjectId } from "mongodb";
import { executeWithRetry } from "@/lib/database";
import type { HomeworkSet } from "@/app/homework/types";

export const maxDuration = 60;
type Context = { params: Promise<{ setId: string }> };
type Report = { setId: string; owner: string; status: "running" | "complete" | "failed"; started: Date; findings: string[] };
async function review(setId: string, homework: HomeworkSet) {
  const questions = await getLecturerPreviewQuestions(setId);
  const findings: string[] = [];
  for (const [index, question] of questions.entries()) {
    const label = "שאלה " + (index + 1);
    const sql = question.starterSql?.trim();
    if (!sql || homework.homeworkType === "relational_algebra") {
      findings.push(label + " — דרושה בדיקה ידנית של הנוסח והפתרון."); continue;
    }
    const id = question.datasetId || homework.selectedDatasetId;
    try {
      const tables = id ? (await getDatasetById(id))?.previewTables || [] : [];
      const variant = sql.replace(/\bLEFT\s+(?:OUTER\s+)?JOIN\b/i, "INNER JOIN");
      const [result, alternate] = await runFixture(tables, variant === sql ? [sql] : [sql, variant]);
      const expected = (question.expectedResultSchema || []).map(column => column.column);
      const notes = [result.rows.length + " שורות בדוגמת הנתונים."];
      if (expected.length && JSON.stringify(expected) !== JSON.stringify(result.columns))
        notes.push("בדקו את העמודות. בפועל: " + result.columns.join(", ") + ". צפוי: " + expected.join(", "));
      if (/\border\s+by\b/i.test(sql) && !/sort|order|מיו[ןנ]|סדר/i.test(question.prompt + " " + question.instructions + " " + (question.expectedOutputDescription || "")))
        notes.push("הפתרון ממיין שורות. ודאו שדרישת המיון ברורה בנוסח.");
      if (alternate && !compareFixture(result, alternate, false).firstDifference)
        notes.push("החלפת LEFT JOIN ב־INNER JOIN מחזירה אותן שורות. הוסיפו לדוגמה שורה ללא התאמה.");
      findings.push(label + " — " + notes.join(" "));
    } catch (error) { findings.push(label + " — נדרשת בדיקה ידנית: " + (error as Error).message); }
  }
  return findings;
}

export async function POST(request: Request, context: Context) {
  try {
    const { email: owner } = await requireInstructorOrAdmin(request);
    const { setId } = await context.params;
    const homework = await getHomeworkSetById(setId);
    if (!homework) return Response.json({ error: "Assignment unavailable" }, { status: 404 });
    const _id = new ObjectId();
    const report: Report = { setId, owner, status: "running", started: new Date(), findings: [] };
    await executeWithRetry(db => db.collection<Report>("assignmentPreflights").updateOne({ _id }, { $setOnInsert: report }, { upsert: true }));
    after(async () => {
      try {
        const findings = await review(setId, homework);
        await executeWithRetry(db => db.collection<Report>("assignmentPreflights").updateOne({ _id }, { $set: { findings, status: "complete" } }));
      } catch {
        await executeWithRetry(db => db.collection<Report>("assignmentPreflights").updateOne({ _id }, { $set: { status: "failed" } }));
      }
    });
    return Response.json(report, { status: 202 });
  } catch (error) {
    return Response.json({ error: "Assignment review unavailable" }, { status: (error as { status?: number }).status || 500 });
  }
}

export async function GET(request: Request, context: Context) {
  try {
    const { email: owner } = await requireInstructorOrAdmin(request);
    const { setId } = await context.params;
    const report = await executeWithRetry(db => db.collection<Report>("assignmentPreflights").findOne({ setId, owner }, { sort: { _id: -1 } }));
    if (report?.status === "running" && Date.now() - report.started.getTime() > 90000) report.status = "failed";
    return Response.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: "Report unavailable" }, { status: (error as { status?: number }).status || 500 });
  }
}
