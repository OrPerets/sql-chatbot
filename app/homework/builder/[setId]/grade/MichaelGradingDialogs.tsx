"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { FeedbackEntry, Question } from "@/app/homework/types";
import { hasPointDeduction } from "@/lib/grading-feedback";
import s from "./grade-insights.module.css";

export interface MichaelPreviewResponse {
  success: boolean;
  questionId: string;
  questionPrompt: string;
  results: Array<{
    submissionId: string;
    studentId: string;
    studentName?: string;
    studentIdNumber?: string;
    studentEmail?: string;
    sql: string;
    questionPrompt: string;
    questionInstructions: string;
    result: {
      score: number;
      comment: string;
      confidence: number;
      breakdown: { queryCorrectness: number; outputCorrectness: number };
      rubricBreakdown?: FeedbackEntry[];
    };
  }>;
  errors?: string[];
}

function GradingDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { direction } = useHomeworkLocale();
  const headingId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      dir={direction}
      aria-labelledby={headingId}
      className={s.dialog}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <header className={s.dialogHead}>
        <h2 id={headingId}>{title}</h2>
        <button
          type="button"
          className={s.iconButton}
          aria-label={direction === "ltr" ? "Close" : "סגירה"}
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function Instructions({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { direction } = useHomeworkLocale();
  return (
    <label className={s.instructions}>
      {direction === "ltr" ? "Additional grading instructions (optional)" : "הנחיות נוספות להערכה (רשות)"}
      <textarea
        rows={3}
        dir="auto"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}

export function MichaelApplyDialog({
  count,
  instructions,
  onInstructions,
  onApply,
  onClose,
  busy,
}: {
  count: number;
  instructions: string;
  onInstructions: (value: string) => void;
  onApply: () => void;
  onClose: () => void;
  busy: boolean;
}) {
  const en = useHomeworkLocale().direction === "ltr";
  return (
    <GradingDialog title={en ? "Apply Michael’s grades" : "החלת הציונים של מיכאל"} onClose={onClose}>
      <div className={s.dialogBody}>
        <div className={s.applyCount}>
          <strong>{count}</strong>
          <span>{en ? "submitted assignments awaiting a grade" : "הגשות שממתינות לציון"}</span>
        </div>
        <p>
          {en
            ? "Each grade and its feedback are saved when Michael finishes that submission. Keep this page open until grading is complete."
            : "הציון והמשוב נשמרים בסיום הבדיקה של כל הגשה. יש להשאיר את הדף פתוח עד לסיום הבדיקה."}
        </p>
        <Instructions value={instructions} onChange={onInstructions} />
      </div>
      <footer className={s.dialogFoot}>
        <button type="button" className={s.secondary} onClick={onClose}>
          {en ? "Cancel" : "ביטול"}
        </button>
        <button type="button" className={s.primary} disabled={busy || count === 0} onClick={onApply}>
          {en ? "Grade and save" : "בדיקה ושמירת ציונים"}
        </button>
      </footer>
    </GradingDialog>
  );
}

export function MichaelPreviewDialog({
  questions,
  instructions,
  onInstructions,
  selectedId,
  onSelect,
  onRun,
  busy,
  results,
  error,
  onBack,
  onClose,
}: {
  questions: Question[];
  instructions: string;
  onInstructions: (value: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRun: (id: string) => void;
  busy: boolean;
  results: MichaelPreviewResponse | null;
  error?: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const { direction, formatNumber } = useHomeworkLocale();
  const en = direction === "ltr";
  const questionId = results?.questionId ?? selectedId;
  const question = questionId ? questions.find((q) => q.id === questionId) : questions[0];
  const format = (n: number) => formatNumber(n, { maximumFractionDigits: 2 });
  return (
    <GradingDialog
      title={en ? "Preview Michael’s grading" : "תצוגה מקדימה לבדיקה של מיכאל"}
      onClose={onClose}
    >
      <div className={s.dialogBody} aria-busy={busy}>
        {!results ? (
          <>
            <p>
              {en
                ? "Preview scores and feedback for up to three submitted answers to one question. Previewing leaves saved grades untouched."
                : "אפשר לבדוק את הציון והמשוב של עד שלוש תשובות שהוגשו לשאלה אחת. התוצאות מוצגות כאן בלבד."}
            </p>
            <label className={s.scope}>
              {en ? "Question to preview" : "שאלה לתצוגה מקדימה"}
              <select
                aria-label={en ? "Question to preview" : "שאלה לתצוגה מקדימה"}
                value={question?.id ?? ""}
                disabled={busy || !question}
                onChange={(e) => onSelect(e.target.value)}
              >
                {questions.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.prompt}
                  </option>
                ))}
              </select>
            </label>
            <Instructions value={instructions} onChange={onInstructions} disabled={busy} />
            {busy && (
              <p role="status" className={s.notice}>
                {en ? "Michael is grading the sample…" : "מיכאל בודק את התשובות שבמדגם…"}
              </p>
            )}
            {error && (
              <p role="alert" className={s.problem}>
                {error}
              </p>
            )}
          </>
        ) : (
          <>
            <div className={s.resultsTitle} role="status">
              <strong>{results.questionPrompt || question?.prompt}</strong>
              <span>
                {en
                  ? `${results.results.length} previewed answers`
                  : `${results.results.length} תשובות בתצוגה המקדימה`}
              </span>
            </div>
            {results.results.length === 0 && (
              <p>
                {en ? "No submitted answers are available for this question." : "אין תשובות שהוגשו לשאלה זו."}
              </p>
            )}
            {results.results.map((item) => (
              <article className={s.answerCard} key={item.submissionId}>
                <header>
                  <div>
                    <strong dir="auto">{item.studentName || item.studentEmail || item.studentId}</strong>
                    {item.studentIdNumber && (
                      <small>
                        {en ? "Student ID" : "מספר סטודנט"} <bdi>{item.studentIdNumber}</bdi>
                      </small>
                    )}
                    {item.studentName && item.studentEmail && (
                      <small>
                        <bdi>{item.studentEmail}</bdi>
                      </small>
                    )}
                  </div>
                  <span className={s.scorePill}>
                    <bdi>
                      {format(item.result.score)}{question && ` / ${format(question.points)}`}
                    </bdi>
                  </span>
                </header>
                {hasPointDeduction(item.result.score, question?.points) && item.result.comment?.trim() && <p dir="auto">{item.result.comment}</p>}
                <details className={s.evidence}>
                  <summary>
                    {en ? "Question, answer and scoring details" : "נוסח השאלה, התשובה ופרטי הניקוד"}
                    <ChevronDown aria-hidden="true" size={15} />
                  </summary>
                  <h4>{en ? "Assigned question" : "השאלה שהוקצתה"}</h4>
                  <p dir="auto">{item.questionInstructions || item.questionPrompt}</p>
                  <h4>{en ? "Submitted answer" : "התשובה שהוגשה"}</h4>
                  <pre dir="ltr">{item.sql}</pre>
                  <dl className={s.activityList}>
                    {item.result.rubricBreakdown?.map((award) => {
                      const c = question?.gradingRubric?.find((c) => c.id === award.criterionId);
                      const label = c?.description || c?.label || award.criterionId;
                      return (
                        <div key={award.criterionId}>
                          <dt dir="auto">{label}</dt>
                          <dd>
                            {format(award.earned)} {en ? "pts" : "נק׳"}
                          </dd>
                        </div>
                      );
                    })}
                    <div>
                      <dt>{en ? "Query correctness" : "נכונות השאילתה"}</dt>
                      <dd>{format(item.result.breakdown.queryCorrectness)}%</dd>
                    </div>
                    <div>
                      <dt>{en ? "Output correctness" : "נכונות הפלט"}</dt>
                      <dd>{format(item.result.breakdown.outputCorrectness)}%</dd>
                    </div>
                    <div>
                      <dt>{en ? "Michael’s confidence" : "רמת הביטחון של מיכאל"}</dt>
                      <dd>{format(item.result.confidence)}%</dd>
                    </div>
                  </dl>
                </details>
              </article>
            ))}
            {results.errors?.length ? (
              <ul role="alert">
                {results.errors.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>
      <footer className={s.dialogFoot}>
        <button type="button" className={s.secondary} onClick={onClose}>
          {en ? "Close" : "סגירה"}
        </button>
        {results ? (
          <button type="button" className={s.primary} onClick={onBack}>
            {en ? "Choose another question" : "בחירת שאלה נוספת"}
          </button>
        ) : (
          <button
            type="button"
            className={s.primary}
            disabled={busy || !question}
            onClick={() => question && onRun(question.id)}
          >
            {en ? "Run preview" : "הפעלת תצוגה מקדימה"}
          </button>
        )}
      </footer>
    </GradingDialog>
  );
}

export function GradingShortcuts({ onClose }: { onClose: () => void }) {
  const en = useHomeworkLocale().direction === "ltr";
  return (
    <GradingDialog title={en ? "Keyboard shortcuts" : "קיצורי מקלדת"} onClose={onClose}>
      <div className={s.dialogBody}>
        <dl className={s.activityList}>
          <div>
            <dt>{en ? "Save changes" : "שמירת שינויים"}</dt>
            <dd>
              <kbd>Ctrl / ⌘ + S</kbd>
            </dd>
          </div>
          <div>
            <dt>{en ? "Navigate between items" : "מעבר בין פריטים"}</dt>
            <dd>
              <kbd>← / →</kbd>
            </dd>
          </div>
          <div>
            <dt>{en ? "Show shortcuts" : "הצגת קיצורים"}</dt>
            <dd>
              <kbd>?</kbd>
            </dd>
          </div>
          <div>
            <dt>{en ? "Close dialog" : "סגירת חלון"}</dt>
            <dd>
              <kbd>Esc</kbd>
            </dd>
          </div>
        </dl>
      </div>
    </GradingDialog>
  );
}
