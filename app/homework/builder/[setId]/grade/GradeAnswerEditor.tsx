"use client";

import type { ReactNode } from "react";
import { CircleCheck, CircleAlert, LoaderCircle } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { Feedback, Question, SqlAnswer } from "@/app/homework/types";
import { getAnswerText } from "@/app/homework/utils/answers";
import { hasPointDeduction, isFullCredit } from "@/lib/grading-feedback";
import { editableReviewNote } from "./grade-detail-edits";
import { GradeOutputEvidence } from "./GradeOutputEvidence";
import { GradeAwardBreakdown } from "./GradeAwardBreakdown";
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
  const officialMax = question?.points ?? saved?.scoreAdjustment?.maxPoints;
  const rubricMax = saved?.scoreAdjustment?.originalMax ?? officialMax;
  const max = officialMax ?? 100;
  const source = notesSource ?? saved?.instructorNotesSource;
  const changed = !!answer && (score !== (saved?.score ?? 0) || notes !== (saved?.instructorNotes ?? "") || source !== saved?.instructorNotesSource);
  const fullCredit = isFullCredit(score, officialMax);
  const deduction = hasPointDeduction(score, officialMax);
  const editableNote = editableReviewNote(saved, { score, instructorNotes: notes, instructorNotesSource: source }, officialMax);
  const hasInstructorNote = Boolean(editableNote.trim() || (fullCredit && editableReviewNote(saved, { score }, officialMax).trim()));
  const michaelComment = deduction && !isFullCredit(michael?.score, rubricMax) ? michael?.comment?.trim() : "";
  const executionNote = fullCredit ? undefined : saved?.autoNotes;
  const hasModelScore = typeof michael?.score === "number";
  const modelScoreText = hasModelScore
    ? formatNumber(michael.score) + (rubricMax == null ? "" : ` / ${formatNumber(rubricMax)}`) : "";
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
        {michael?.deductions?.length ? <ul>{michael.deductions.map((item, i) =>
          <li key={i}><strong>{item.criterion}</strong> {item.excerpt && <code dir="ltr">{item.excerpt}</code>} {item.reason}</li>
        )}</ul> : null}
        {michael?.fixtureEvidence && <details className={ui.disclosure}>
          <summary>{he ? "בדיקת הפלט על נתוני הדוגמה" : "Preview fixture comparison"}</summary>
          <p dir="auto">{michael.fixtureEvidence}</p>
        </details>}
        <GradeOutputEvidence question={question} answer={answer}/>
        {(executionNote || answer?.executionCount || answer?.lastExecutedAt) ? (
          <details className={ui.disclosure}>
            <summary>{he ? "פרטי ההרצה" : "Execution details"}</summary>
            <div className={ui.disclosureBody}>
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
            {hasModelScore && <small dir="ltr">{modelScoreText}</small>}</summary>
          <div className={ui.disclosureBody}><p dir="auto">{michaelComment}</p></div>
        </details> : hasModelScore && <div className={ui.modelScore}>
          {he ? "הציון המקורי של מיכאל" : "Michael’s original score"} <bdi dir="ltr">{modelScoreText}</bdi>
        </div>)}
        <GradeAwardBreakdown question={question} awards={saved?.rubricBreakdown} adjustment={saved?.scoreAdjustment} currentScore={score} />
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
          <span role="status" className={ui.state} data-warning={changed || saveStatus === "error"}>
            {saveStatus === "saving" && <LoaderCircle size={15} className={ui.savingIcon} aria-hidden="true" />}
            {saveStatus === "saved" && !changed && <CircleCheck size={15} className={ui.savedIcon} aria-hidden="true" />}
            {saveStatus === "error" && <CircleAlert size={15} aria-hidden="true" />}
            {
            saveStatus === "error" ? (he ? "השמירה נכשלה" : "Save failed") :
            saveStatus === "saving" ? t("builder.grade.submission.saving") :
            changed ? (he ? "שינויים שטרם נשמרו" : "Unsaved changes") :
            saveStatus === "saved" ? t("builder.grade.submission.saved") : ""
          }</span>{actions}</div></div></>}
      </>}
    </article>
  );
}
