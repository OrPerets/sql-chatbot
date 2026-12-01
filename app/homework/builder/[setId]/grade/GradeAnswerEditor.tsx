"use client";

import type { ReactNode } from "react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { Feedback, Question, SqlAnswer } from "@/app/homework/types";
import { getAnswerText } from "@/app/homework/utils/answers";
import { hasPointDeduction, isFullCredit } from "@/lib/grading-feedback";
import { editableReviewNote } from "./grade-detail-edits";
import ui from "./grade-detail.module.css";

interface Props {
  question?: Question;
  title: string;
  answer?: SqlAnswer;
  algebra: boolean;
  readOnly?: boolean;
  saveStatus: "idle" | "unsaved" | "saving" | "saved" | "error";
  score: number;
  notes: string;
  notesSource?: Feedback["instructorNotesSource"];
  suggested?: boolean;
  onChange: (update: { score?: number; instructorNotes?: string }) => void;
  bank: ReactNode;
  actions: ReactNode;
}

const tokenPattern = /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\b(?:SELECT|DISTINCT|FROM|INNER|LEFT|RIGHT|JOIN|ON|WHERE|GROUP|BY|HAVING|ORDER|DESC|ASC|AS|AND|OR|NOT|IN|BETWEEN|LIKE|IS|NULL|UNION|ALL|EXISTS|LIMIT|TOP|WITH|CASE|WHEN|THEN|ELSE|END|AVG|SUM|COUNT|MIN|MAX)\b)/gi;

function SqlSource({ text }: { text: string }) {
  return <>{text.split(tokenPattern).map((part, index) => {
    if (index % 2 === 0) return part;
    const style = part.startsWith("--") || part.startsWith("/*") ? ui.comment
      : part.startsWith("'") || part.startsWith('"') ? ui.literal : ui.keyword;
    return <span key={index} className={style}>{part}</span>;
  })}</>;
}

export default function GradeAnswerEditor({ question, title, answer, algebra, score, notes, notesSource, suggested, onChange, bank, actions, readOnly, saveStatus }: Props) {
  const { direction, t, formatDateTime, formatNumber } = useHomeworkLocale();
  const he = direction === "rtl";
  const text = getAnswerText(answer);
  const saved = answer?.feedback;
  const michael = saved?.michaelEvaluation;
  const max = question?.points ?? 100;
  const source = notesSource ?? saved?.instructorNotesSource;
  const changed = !!answer && (score !== (saved?.score ?? 0) || notes !== (saved?.instructorNotes ?? "") || source !== saved?.instructorNotesSource);
  const fullCredit = isFullCredit(score, question?.points);
  const deduction = hasPointDeduction(score, question?.points);
  const editableNote = editableReviewNote(saved, { score, instructorNotes: notes, instructorNotesSource: source }, question?.points);
  const hasInstructorNote = Boolean(editableNote.trim() || (fullCredit && editableReviewNote(saved, { score }, question?.points).trim()));
  const michaelComment = deduction && !isFullCredit(michael?.score, question?.points) ? michael?.comment?.trim() : "";
  const executionNote = fullCredit ? undefined : saved?.autoNotes;
  const preview = answer?.resultPreview;
  const rubric = saved?.rubricBreakdown ?? [];
  const hasModelScore = typeof michael?.score === "number";
  const instructions = question?.instructions;
  const pendingVariant = Boolean(instructions && /\{\{\s*\w+\s*\}\}/.test(instructions));
  const noteField = (
    <label className={ui.notesLabel}>{t("builder.grade.notes.label")}
      <textarea dir="auto" rows={3} value={editableNote} placeholder={t("builder.grade.notes.placeholder")} onChange={e => onChange({ instructorNotes: e.target.value })} />
    </label>
  );

  return (
    <article className={ui.editor}>
      <header className={ui.question}>
        <div className={ui.sectionTitle}>
          <h3>{title}</h3>
          {question && <span>{he ? `עד ${formatNumber(max)} נקודות` : `Up to ${formatNumber(max)} points`}</span>}
        </div>
        {instructions && <p dir="auto">{pendingVariant ? (he ? "הנוסח האישי טרם נטען." : "Personalized instructions are not available yet.") : instructions}</p>}
      </header>
      <section aria-label={he ? "התשובה שהוגשה" : "Submitted answer"}>
        <div className={ui.codeHeader}>
          <h4>{he ? "התשובה שהוגשה" : "Submitted answer"}</h4>
          <span dir="ltr">{algebra ? (he ? "אלגברת יחסים" : "Relational algebra") : "SQL"}</span>
        </div>
        {text.trim() ? <pre className={ui.code} dir="ltr" tabIndex={0}><code>{algebra ? text : <SqlSource text={text} />}</code></pre> :
          <p className={ui.noAnswer}>{t("builder.grade.noResponse")}</p>}
        {(preview || executionNote || answer?.executionCount || answer?.lastExecutedAt) ? (
          <details className={ui.disclosure}>
            <summary>{he ? "פרטי ההרצה" : "Execution details"}{preview && <small>{he ? `${preview.rows.length} שורות בתצוגה` : `${preview.rows.length} preview rows`}</small>}</summary>
            <div className={ui.disclosureBody}>
              {!!preview?.rows.length && <div className={ui.tableWrap} tabIndex={0}>
                <table dir="ltr" aria-label={t("builder.grade.resultPreview")}><thead><tr>{preview.columns.map((column, i) => <th scope="col" key={i}>{column}</th>)}</tr></thead>
                  <tbody>{preview.rows.slice(0, 3).map((row, i) => <tr key={i}>{preview.columns.map((column, j) => <td key={j}>{String(row[column] ?? "")}</td>)}</tr>)}</tbody></table>
              </div>}
              {executionNote && <p dir="auto">{executionNote}</p>}
              <div className={ui.meta}>
                {answer?.executionCount != null && <span>{t("builder.grade.attempts")} · {answer.executionCount}</span>}
                {answer?.lastExecutedAt && <span>{t("builder.grade.lastExecuted")} · {formatDateTime(answer.lastExecutedAt)}</span>}
              </div>
            </div>
          </details>
        ) : null}
      </section>
      {answer && <>
        {michael && (michaelComment ? <details className={ui.disclosure}>
          <summary>{he ? "ההצעה המקורית של מיכאל" : "Michael’s original suggestion"}
            {hasModelScore && <small dir="ltr">{formatNumber(michael.score)} / {formatNumber(max)}</small>}</summary>
          <div className={ui.disclosureBody}><p dir="auto">{michaelComment}</p></div>
        </details> : hasModelScore && <div className={ui.modelScore}>
          {he ? "הציון המקורי של מיכאל" : "Michael’s original score"} <bdi>{formatNumber(michael.score)}{question && ` / ${formatNumber(question.points)}`}</bdi>
        </div>)}
        {rubric.length > 0 && <details className={ui.disclosure}>
          <summary>{he ? "ניקוד שמור לפי המחוון" : "Saved rubric awards"}</summary>
          <div className={ui.disclosureBody}><dl className={ui.rubric}>{rubric.map(entry => {
            const criteria = question?.gradingRubric ?? [];
            const criterion = criteria.find(c => c.id === entry.criterionId);
            const weightSum = criteria.reduce((sum,c) => sum + c.weight, 0);
            return <div key={entry.criterionId}><dt>{criterion?.description || criterion?.label || entry.criterionId}</dt><dd dir="ltr">{formatNumber(entry.earned)}{criterion && weightSum > 0 ? ` / ${formatNumber(max * criterion.weight / weightSum)}` : ""}</dd></div>;
          })}</dl></div>
        </details>}
        {readOnly ? <p className={ui.draftNote}>{he ? "ההגשה עדיין בטיוטה. ניתן לעיין בתשובה." : "This submission is still a draft. Its answer is available for review."}</p> : <>
        <div className={ui.formHeader}><h4>{fullCredit && !hasInstructorNote ? (he ? "ציון" : "Grade") : (he ? "ציון ומשוב" : "Grade and feedback")}</h4>
          {suggested && <span>{he ? "הצעת מיכאל" : "Michael’s suggestion"}</span>}
        </div>
        <div className={ui.fields}>
          <label className={ui.scoreLabel}>{t("builder.grade.score.label")}
            <span className={ui.scoreField} dir="ltr"><input type="number" min={0} max={max} step="any" value={score} onChange={e => onChange({ score: Number(e.target.value) })}/><span>/ {formatNumber(max)}</span></span>
          </label>
          {fullCredit ? hasInstructorNote && <details className={ui.disclosure}>
            <summary>{he ? "הערה ידנית של המרצה" : "Instructor-authored note"}</summary>
            <div className={ui.disclosureBody}>{noteField}{bank}</div>
          </details> : noteField}
        </div>
        <div className={ui.editorActions}>{!fullCredit && bank}<div className={ui.saveActions}>
          <span role="status" className={ui.state} data-warning={changed || saveStatus === "error"}>{
            saveStatus === "error" ? (he ? "השמירה נכשלה" : "Save failed") :
            saveStatus === "saving" ? t("builder.grade.submission.saving") :
            changed ? (he ? "שינויים שטרם נשמרו" : "Unsaved changes") :
            saveStatus === "saved" ? t("builder.grade.submission.saved") : ""
          }</span>{actions}</div></div></>}
      </>}
    </article>
  );
}
