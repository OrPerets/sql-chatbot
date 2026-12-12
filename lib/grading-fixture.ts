import { getDatasetById } from "@/lib/datasets";
import { compareFixture, runFixture } from "@/lib/sql-fixture";
import type { AIGradingInput } from "@/lib/ai-grading";
import type { Submission } from "@/app/homework/types";

export async function withFixtureEvidence(input: AIGradingInput, datasetId?: string, assignedRows?: Submission["studentTableData"]): Promise<AIGradingInput> {
  if (input.answerType === "relational_algebra") return input;
  let fixtureEvidence = "בדיקה ידנית נדרשת: חסרים פתרון ייחוס או נתוני דוגמה.";
  if (datasetId && input.referenceSql) {
    try {
      const dataset = await getDatasetById(datasetId);
      const tables = (dataset?.previewTables || []).map(table => ({
        ...table, rows: assignedRows?.[table.name] ?? table.rows,
      }));
      const [reference, actual] = await runFixture(tables, [input.referenceSql, input.studentSql]);
      const ordered = /\border\s+by\b/i.test(input.referenceSql) && /sort|order|מיו[ןנ]|סדר/i.test(input.questionPrompt + " " + input.questionInstructions);
      const check = compareFixture(reference, actual, ordered);
      const lines = [
        "עמודות צפויות: " + check.expectedColumns.join(", ") + ". בפועל: " + check.observedColumns.join(", ") + ".",
        "שורות צפויות: " + check.expectedCount + ". בפועל: " + check.observedCount + ".",
      ];
      lines.push(check.firstDifference
        ? "הבדל ראשון בדוגמה — צפוי: " + (check.firstDifference.expected ?? "אין שורה") + ", בפועל: " + (check.firstDifference.observed ?? "אין שורה")
        : "ערכי השורות תואמים בנתוני הדוגמה.");
      fixtureEvidence = lines.join(" ");
    } catch (error) { fixtureEvidence = "בדיקה ידנית נדרשת: " + (error as Error).message; }
  }
  return { ...input, fixtureEvidence };
}
