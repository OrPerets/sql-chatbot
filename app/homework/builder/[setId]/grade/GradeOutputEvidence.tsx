import { Columns3, Table2 } from "lucide-react";
import type { Question, SqlAnswer, SqlResult } from "@/app/homework/types";
import { hasStaleSavedOutput } from "@/app/homework/utils/answers";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import ui from "./grade-detail.module.css";

function ResultTable({ result, limit, label }: { result: SqlResult; limit?: number; label: string }) {
  const columns = result.columns.length ? result.columns : Object.keys(result.rows[0] ?? {});
  if (!columns.length) return null;
  return <div className={ui.tableWrap} tabIndex={0}><table dir="ltr" aria-label={label}>
    <thead><tr>{columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead>
    <tbody>{result.rows.slice(0, limit ?? result.rows.length).map((row, index) => <tr key={index}>{columns.map((column, i) =>
      <td key={i}>{row[column] === null ? <em>NULL</em> : String(row[column] ?? "")}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function GradeOutputEvidence({ question, answer }: { question?: Question; answer?: SqlAnswer }) {
  const { direction } = useHomeworkLocale();
  const he = direction === "rtl";
  const result = answer?.resultPreview;
  const stale = hasStaleSavedOutput(answer);
  const schema = question?.expectedResultSchema ?? [];
  const label = he ? "פלט הריצה האחרונה" : "Last saved output";
  return <div className={ui.evidencePair}>
    <section className={ui.evidencePanel} aria-label={label}>
      <h4><Table2 size={15} aria-hidden="true"/>{label}</h4>
      {result ? <>
        <p>{he ? `${result.rows.length} שורות שמורות` : `${result.rows.length} saved ${result.rows.length === 1 ? "row" : "rows"}`}
          {result.truncated && (he ? " · פלט חלקי" : " · truncated result")}</p>
        {stale && <p className={ui.stale}>{he ? "הפלט שייך לגרסה קודמת של התשובה." : "This output belongs to an earlier version of the answer."}</p>}
        <ResultTable label={label} result={result} limit={3}/>
        {result.rows.length > 3 && <details className={ui.disclosure}><summary>{he ? "כל השורות השמורות" : "All saved rows"}</summary>
          <ResultTable label={he ? "כל הפלט השמור" : "Complete saved output"} result={result}/></details>}
      </> : <p>{he ? "אין פלט שמור" : "No saved output"}</p>}
    </section>
    <section className={ui.evidencePanel} aria-label={he ? "דרישות הפלט" : "Expected output requirements"}>
      <h4><Columns3 size={15} aria-hidden="true"/>{he ? "דרישות הפלט" : "Expected output requirements"}</h4>
      {question?.expectedOutputDescription && <p dir="auto">{question.expectedOutputDescription}</p>}
      {schema.length > 0 && <ul aria-label={he ? "עמודות צפויות" : "Expected columns"}>{schema.map(({column,type},i) =>
        <li key={i}><bdi>{column}</bdi> <small>{type}</small></li>)}</ul>}
      {!question?.expectedOutputDescription && !schema.length && <p>{he ? "לא הוגדרו דרישות פלט" : "No output requirements specified"}</p>}
    </section>
  </div>;
}
