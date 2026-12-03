"use client";

import { useState, type ReactNode } from "react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { ReleasedFeedbackCard } from "@/app/homework/components/ReleasedFeedbackCard";
import type { Question, Submission, SubmissionSummary } from "@/app/homework/types";
import { hasAnswerText } from "@/app/homework/utils/answers";
import GradeAnswerEditor from "./GradeAnswerEditor";
import type { AnswerEdit } from "./grade-detail-edits";
import ui from "./grade-detail.module.css";

type Draft = Partial<AnswerEdit>;
interface Props {
  algebra: boolean;
  getQuestion: (questionId: string, studentId?: string) => Question | undefined;
  draft: Record<string, Draft>;
  onChange: (id: string, update: Draft) => void;
  bank: (questionId: string, submissionId?: string) => ReactNode;
  onSave: () => void;
  saving: boolean;
  saveStatus: "idle" | "unsaved" | "saving" | "saved" | "error";
}

function StudentIdentity({ summary, fallback }: { summary?: SubmissionSummary; fallback: string }) {
  const { direction } = useHomeworkLocale();
  const name = summary?.studentName || summary?.studentEmail || fallback;
  return <div className={ui.identity}>
    <h2 dir="auto">{name}</h2>
    <div className={ui.meta}>
      {summary?.studentEmail && summary.studentEmail !== name && <span dir="ltr">{summary.studentEmail}</span>}
      {summary?.studentIdNumber && <span>{direction === "rtl" ? "ת״ז" : "Student ID"} <bdi>{summary.studentIdNumber}</bdi></span>}
      {summary?.studentId && summary.studentId !== summary.studentEmail && summary.studentId !== name && summary.studentId !== summary.studentIdNumber && <span>{direction === "rtl" ? "מזהה מערכת" : "System ID"} <bdi>{summary.studentId}</bdi></span>}
    </div>
  </div>;
}

export function StudentDetail({ submission, summary, order, total, remaining, onFinalize, onNavigate, onReviewAnswer, ...props }: Props & {
  submission: Submission; summary?: SubmissionSummary; order: string[]; total: number;
  initialQuestion?: string; remaining: number; onFinalize: () => void; onNavigate: (change: () => void) => void; onReviewAnswer: (id: string) => void;
}) {
  const { direction, t, formatNumber, formatDateTime } = useHomeworkLocale();
  const he = direction === "rtl";
  const [chosen, setChosen] = useState<string | undefined>(props.initialQuestion);
  const ids = [...new Set([...order, ...Object.keys(submission.answers)])];
  const id = chosen && ids.includes(chosen) ? chosen : ids[0];
  const question = id ? props.getQuestion(id, submission.studentId) : undefined;
  const answer = submission.answers[id];
  const draft = props.draft[id];
  const hasEdits = Object.keys(props.draft).length > 0;
  const hasReview = hasEdits || Boolean(submission.gradingDraft);
  const totalScore = hasReview
    ? Object.entries(submission.answers).reduce((sum, [key, ans]) => sum + ((props.draft[key]?.scoreEdited ? props.draft[key].score : ans.feedback?.score) ?? 0), 0)
    : submission.status === "graded" ? submission.overallScore : undefined;
  const submittedCount = ids.filter(key => hasAnswerText(submission.answers[key])).length;
  return <div className={ui.work}>
    <header className={ui.top}>
      <div className={ui.headMeta}>{t("builder.grade.submission.attempt", { number: submission.attemptNumber })}<span>·</span>{t(submission.status === "in_progress" ? "builder.grade.status.inProgress" : `builder.grade.status.${submission.status}`)}</div>
      <div className={ui.meta}>{submission.status === "graded"
        ? submission.releasedAt ? (he ? "פורסם · " : "Released · ") + formatDateTime(submission.releasedAt)
          : (he ? "ציון קודם · מועד הפרסום לא תועד" : "Historical grade · release date unrecorded")
        : hasReview ? (he ? "טיוטת בדיקה פרטית" : "Private review draft") : ""}</div>
      <div className={ui.headMain}><StudentIdentity summary={summary} fallback={submission.studentId}/>
        <div className={ui.total}><span>{hasReview ? (he ? "סכום בטיוטת הבדיקה" : "Draft score") : (he ? "ציון להגשה" : "Submission score")}</span><strong dir="ltr">{totalScore == null ? "—" : formatNumber(totalScore)}{totalScore != null && <small> / {formatNumber(total)}</small>}</strong></div>
      </div>
      {submission.status !== "in_progress" && <div className={ui.editorActions}>
        <span role="status">{he ? (remaining === 1 ? "נותרה תשובה אחת לבדיקה" : `נותרו ${remaining} תשובות לבדיקה`) : `${remaining} ${remaining === 1 ? "answer" : "answers"} left to review`}</span>
        <button type="button" className={ui.primary} disabled={props.saving || remaining > 0 || (!hasReview && submission.status === "graded")} onClick={onFinalize}>
          {he ? "תצוגת משוב לפני פרסום" : "Preview feedback"}
        </button>
      </div>}
    </header>
    {submission.releasedFeedback && submission.releasedAt && <details className={ui.disclosure}>
      <summary>{he ? "המשוב שפורסם לסטודנט" : "Released student feedback"}</summary><ReleasedFeedbackCard report={submission.releasedFeedback} />
    </details>}
    <div className={ui.answerNavigation}>
      <div className={ui.navHead}><h3>{he ? "שאלות בהגשה" : "Submission questions"}</h3><span>{he ? `נענו ${submittedCount} מתוך ${ids.length}` : `${submittedCount} of ${ids.length} answered`}</span></div>
      <nav className={ui.questionNumbers} aria-label={he ? "בחירת שאלה לבדיקה" : "Choose a question to review"}>
        {ids.map((qid, i) => {
          const label = props.getQuestion(qid, submission.studentId)?.prompt || (he ? `שאלה ${i + 1}` : `Question ${i + 1}`);
          const empty = !hasAnswerText(submission.answers[qid]);
          const name = empty ? `${label} · ${t("builder.grade.noResponse")}` : label;
          return <button key={qid} type="button" aria-pressed={id === qid} title={name} aria-label={name} data-empty={empty} onClick={() => onNavigate(() => setChosen(qid))}>{i + 1}</button>;
        })}
      </nav>
    </div>
    {id && <GradeAnswerEditor key={id} question={question} title={question?.prompt || (he ? `שאלה ${ids.indexOf(id)+1}` : `Question ${ids.indexOf(id)+1}`)}
      answer={answer} algebra={props.algebra} score={(draft?.scoreEdited ? draft.score : answer?.feedback?.score) ?? 0} notes={(draft?.notesEdited ? draft.instructorNotes : answer?.feedback?.instructorNotes) ?? ""}
      notesSource={draft?.notesEdited ? draft.instructorNotesSource : answer?.feedback?.instructorNotesSource}
      readOnly={submission.status === "in_progress"} saveStatus={props.saveStatus} suggested={draft?.aiSuggested} onChange={update => props.onChange(id, update)} bank={props.bank(id)}
      actions={<>
        <button type="button" className={ui.secondary} onClick={props.onSave} disabled={props.saving || !hasEdits}>
          {he ? "שמירת טיוטה" : "Save draft"}
        </button>
        {hasAnswerText(answer) && submission.status === "submitted" && <button type="button" className={ui.primary} disabled={props.saving} onClick={() => onReviewAnswer(id)}>
          {he ? "אישור בדיקת התשובה" : "Mark answer reviewed"}
        </button>}
      </>} />}
  </div>;
}

export function QuestionDetail({ question, answerId, submissions, summaries, selected, toggle, toggleAll, onBulkScore, onBulkNotes, onPreset, onDone, savingId, focusedId, onFocusStudent, openSubmission, bulkCount, ...props }: Props & {
  question: Question; answerId: (submission: Submission) => string; submissions: Submission[]; summaries: Map<string, SubmissionSummary>; selected: Set<string>;
  toggle: (id: string) => void; toggleAll: () => void;
  onBulkScore: (score: number) => void; onBulkNotes: (notes: string) => void; onPreset: (percent: number) => void;
  onDone: (id: string) => void; savingId: string | null;
  openSubmission: (id: string) => void;
  focusedId?: string; onFocusStudent: (id: string) => void; bulkCount: number;
}) {
  const { direction, t } = useHomeworkLocale();
  const he = direction === "rtl";
  const index = Math.max(0, submissions.findIndex(s => s.id === focusedId));
  const current = submissions[index];
  const answer = current?.answers[answerId(current)];
  const draft = current && props.draft[current.id];
  const personalQuestion = current && props.getQuestion(question.id, current.studentId);
  const name = (s: Submission) => {
    const summary = summaries.get(s.id);
    return summary?.studentName || summary?.studentEmail || s.studentId;
  };
  return <div className={ui.work}>
    <header className={ui.top}>
      <div className={ui.headMeta}>{he ? "בדיקה לפי שאלה" : "Review by question"}<span>·</span>{he ? `${question.points} נקודות` : `${question.points} points`}</div>
      <div className={ui.headMain}><h2>{question.prompt}</h2><span className={ui.count}>{he ? `${submissions.length} תשובות ברשימה` : `${submissions.length} answers in queue`}</span></div>
    </header>
    {!current ? <p className={ui.empty}>{he ? "אין תשובות נוספות ברשימה." : "No more answers in this queue."}</p> : <>
      <div className={ui.answerNavigation}>
        <div className={ui.navHead}><label htmlFor="grading-answer-picker">{he ? "בחירת תשובה" : "Choose an answer"}</label><span>{he ? `${index+1} מתוך ${submissions.length}` : `${index+1} of ${submissions.length}`}</span></div>
        <div className={ui.studentNav}>
          <select id="grading-answer-picker" value={current.id} onKeyDown={event => event.stopPropagation()} onChange={event => onFocusStudent(event.target.value)}>
            {submissions.map(s => <option value={s.id} key={s.id}>{name(s)}{summaries.get(s.id)?.studentIdNumber ? ` · ${summaries.get(s.id)?.studentIdNumber}` : ""}</option>)}
          </select>
          <button type="button" className={ui.secondary} disabled={index === 0} onClick={() => onFocusStudent(submissions[index-1].id)}>{he ? "הקודמת" : "Previous"}</button>
          <button type="button" className={ui.secondary} disabled={index === submissions.length-1} onClick={() => onFocusStudent(submissions[index+1].id)}>{he ? "הבאה" : "Next"}</button>
        </div>
        <details className={ui.bulk}>
          <summary>{he ? "בחירה ועריכה קבוצתית" : "Select and edit multiple answers"}{selected.size > 0 && <small>{he ? `${selected.size} נבחרו` : `${selected.size} selected`}</small>}</summary>
          <div className={ui.bulkBody}>
            <div className={ui.bulkActions}><button type="button" className={ui.secondary} onClick={toggleAll}>{t(selected.size === submissions.length ? "builder.grade.question.deselectAll" : "builder.grade.question.selectAll")}</button>
              <button type="button" className={ui.secondary} onClick={props.onSave} disabled={props.saving || bulkCount === 0}>{props.saving ? t("builder.grade.submission.saving") : he ? `שמירת טיוטות (${bulkCount})` : `Save drafts (${bulkCount})`}</button></div>
            <div className={ui.checkList}>{submissions.map(s => <label key={s.id}><input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)}/><bdi>{name(s)}</bdi></label>)}</div>
            {selected.size > 0 && <div className={ui.bulkFields}>
              <label>{t("builder.grade.question.bulkScore")}<input type="number" min={0} max={question.points} step="any" onChange={e => onBulkScore(Number(e.target.value))}/></label>
              <div className={ui.presets}>{[0,50,75,100].map(n => <button key={n} type="button" className={ui.secondary} onClick={() => onPreset(n)}>{n}%</button>)}</div>
              <label>{t("builder.grade.question.bulkNotes")}<textarea rows={2} dir="auto" placeholder={t("builder.grade.notes.placeholder")} onChange={e => onBulkNotes(e.target.value)}/></label>
            </div>}
          </div>
        </details>
      </div>
      <div className={ui.questionIdentity}><StudentIdentity summary={summaries.get(current.id)} fallback={current.studentId}/><button type="button" className={ui.secondary} onClick={() => openSubmission(current.id)}>{he ? "פתיחת בדיקת ההגשה" : "Open submission review"}</button></div>
      <GradeAnswerEditor key={current.id} title={he ? "נוסח השאלה להגשה זו" : "Question for this submission"} question={personalQuestion ?? question} answer={answer} algebra={props.algebra}
        score={(draft?.scoreEdited ? draft.score : answer?.feedback?.score) ?? 0} notes={(draft?.notesEdited ? draft.instructorNotes : answer?.feedback?.instructorNotes) ?? ""}
        notesSource={draft?.notesEdited ? draft.instructorNotesSource : answer?.feedback?.instructorNotesSource}
        saveStatus={props.saveStatus} suggested={draft?.aiSuggested} onChange={update => props.onChange(current.id, update)} bank={props.bank(question.id,current.id)}
        actions={<button type="button" className={ui.primary} disabled={props.saving || savingId === current.id} onClick={() => onDone(current.id)}>
          {savingId === current.id ? t("builder.grade.submission.saving") : he ? "אישור התשובה בטיוטה" : "Mark answer reviewed"}
        </button>}/>
    </>}
  </div>;
}
