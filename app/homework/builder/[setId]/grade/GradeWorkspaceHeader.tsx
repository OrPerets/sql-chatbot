"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpenCheck, CalendarDays, ChartColumn, CheckCheck, ClipboardCheck, Clock3, Download, FilePenLine, FileQuestion, FolderOpen, GraduationCap, Keyboard, ListChecks, LoaderCircle, MoreHorizontal, Send, Sparkles, UsersRound } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { formatAcademicPeriodLabel, type AcademicPeriod } from "@/lib/academic-period";
import type { HomeworkSet } from "@/app/homework/types";
import css from "./grade-workspace.module.css";

type Mode = "student" | "question" | "insights";

interface Props {
  period?: AcademicPeriod;
  homework: HomeworkSet;
  returnTo?: string;
  hasUnsavedEdits: boolean;
  activeMode: Mode;
  onMode: (mode: Mode) => void;
  graded: number;
  pending: number;
  aiEligible: number;
  drafts: number;
  average?: number;
  maxPoints: number;
  questions: number;
  previewEnabled: boolean;
  gradingBusy: boolean;
  progress: { current: number; total: number } | null;
  exporting: boolean;
  publishing: boolean;
  onExport: () => void;
  onPreview: () => void;
  onGrade: () => void;
  onPublish: () => void;
  onShortcuts: () => void;
}

const copy = {
  he: { brand: "מייקל", studio: "סביבת המרצה", admin: "לוח הניהול", assignments: "מטלות", workspace: "בדיקת הגשות", course: "קורס", due: "מועד הגשה", questions: "שאלות", preview: "תצוגה מקדימה עם מיכאל", grade: "הכנת הצעות עם מיכאל", export: "ייצוא לאקסל", exporting: "מייצא…", more: "פעולות נוספות", publish: "בדיקת סטטוס הציונים", keys: "קיצורי מקלדת", progress: "התקדמות הבדיקה", reviewed: "הגשות שנבדקו", pending: "ממתינות לבדיקה", drafts: "טיוטות סטודנטים", average: "ציון ממוצע", student: "לפי סטודנט", question: "לפי שאלה", insights: "ניתוח ציונים", navigation: "תצוגת הבדיקה", grading: "מכין הצעות", nonePending: "כל ההגשות נבדקו", noSubmissions: "טרם הוגשו תשובות" },
  en: { brand: "Michael", studio: "Instructor workspace", admin: "Admin dashboard", assignments: "Assignments", workspace: "Grading", course: "Course", due: "Due", questions: "questions", preview: "Preview with Michael", grade: "Prepare suggestions", export: "Export to Excel", exporting: "Exporting…", more: "More actions", publish: "Check finalized grades", keys: "Keyboard shortcuts", progress: "Grading progress", reviewed: "submissions graded", pending: "Awaiting review", drafts: "Student drafts", average: "Average grade", student: "By student", question: "By question", insights: "Grade insights", navigation: "Grading view", grading: "Preparing suggestions", nonePending: "All submissions graded", noSubmissions: "No submissions yet" },
};

export function GradeWorkspaceHeader(props: Props) {
  const { locale, direction, formatDateTime, formatNumber } = useHomeworkLocale();
  const text = copy[locale];
  const [moreOpen, setMoreOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    function outside(e: PointerEvent) {
      if (e.target instanceof Node && !menu.current?.contains(e.target)) setMoreOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") { setMoreOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [moreOpen]);

  const submitted = props.graded + props.pending;
  const percentage = submitted ? Math.round(100 * props.graded / submitted) : 0;
  const Back = direction === "rtl" ? ArrowRight : ArrowLeft;
  const modes = [
    { value: "student", label: text.student, Icon: UsersRound },
    { value: "question", label: text.question, Icon: ListChecks },
    { value: "insights", label: text.insights, Icon: ChartColumn },
  ] as const;
  const confirmNavigation = (event: { preventDefault: () => void }) => {
    if (props.hasUnsavedEdits && !window.confirm(locale === "he" ? "יש שינויים שעדיין לא נשמרו. לצאת ממסך הבדיקה?" : "Leave the grading workspace with unsaved changes?")) event.preventDefault();
  };
  const openFromMenu = (action: () => void) => {
    trigger.current?.focus();
    setMoreOpen(false);
    action();
  };

  return <>
    <nav className={css.masthead} aria-label={text.studio}>
      <div className={css.mastInner}>
        <div className={css.identity}><span className={css.mark}><BookOpenCheck size={22} aria-hidden="true" /></span><strong>{text.brand}</strong><span className={css.identityDivider} /><span>{text.studio}</span></div>
        <Link onNavigate={confirmNavigation} href={props.returnTo ?? "/admin"} className={css.adminLink}><GraduationCap size={17} aria-hidden="true" />{props.returnTo ? (locale === "he" ? "חזרה לרשימה" : "Back to list") : text.admin}</Link>
      </div>
    </nav>
    <header className={css.pageHeader}>
      <div className={css.headerInner}>
        <div className={css.breadcrumb}><Link onNavigate={confirmNavigation} href="/admin/homework?mode=builder"><Back aria-hidden="true" size={15} />{text.assignments}</Link><span aria-hidden="true">/</span><span>{text.workspace}</span></div>
        <div className={css.titleRow}>
          <div className={css.titleBlock}>
            <h1>{props.homework.title.trim()}</h1>
            <div className={css.metadata}>
              {props.period && <span><GraduationCap size={15} aria-hidden="true" />{locale === "he" ? "סמסטר" : "Semester"} <bdi>{formatAcademicPeriodLabel(props.period)}</bdi></span>}
              {props.homework.courseId && <span><FolderOpen size={15} />{text.course} <bdi>{props.homework.courseId}</bdi></span>}
              {props.homework.dueAt && Number.isFinite(Date.parse(props.homework.dueAt)) && <span><CalendarDays size={15} />{text.due} {formatDateTime(props.homework.dueAt, { day: "numeric", month: "short", year: "numeric" })}</span>}
              <span><FileQuestion size={15} />{props.questions === 1 ? (locale === "he" ? "שאלה אחת" : "1 question") : `${formatNumber(props.questions)} ${text.questions}`}</span>
            </div>
          </div>
          <div className={css.actions}>
            {props.aiEligible > 0 && <button type="button" className={css.primary} disabled={props.gradingBusy} onClick={e => { e.currentTarget.focus(); props.onGrade(); }}><ListChecks size={17}/>{text.grade} · {formatNumber(props.aiEligible)}</button>}
            <button ref={previewTrigger} type="button" className={props.aiEligible ? css.secondary : css.primary} onClick={() => { previewTrigger.current?.focus(); props.onPreview(); }} disabled={!props.previewEnabled || props.gradingBusy}><Sparkles size={17} />{text.preview}</button>
            <button type="button" className={css.secondary} onClick={props.onExport} disabled={props.exporting || submitted + props.drafts === 0}><Download size={17} />{props.exporting ? text.exporting : text.export}</button>
            <div className={css.actionMenu} ref={menu} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMoreOpen(false); }}>
              <button type="button" className={css.more} ref={trigger} aria-label={text.more} title={text.more} aria-expanded={moreOpen} aria-controls="grading-more-actions" onClick={() => setMoreOpen(!moreOpen)}><MoreHorizontal size={20} /></button>
              {moreOpen && <div id="grading-more-actions" className={css.menuPanel}>
                {!props.pending && <button type="button" disabled><Sparkles size={16} /><span>{text.grade}{!props.pending && <small>{submitted ? text.nonePending : text.noSubmissions}</small>}</span></button>}
                <button type="button" onClick={() => openFromMenu(props.onPublish)} disabled={props.publishing}><Send size={16} />{text.publish}</button>
                <button type="button" onClick={() => openFromMenu(props.onShortcuts)}><Keyboard size={16} />{text.keys}</button>
              </div>}
            </div>
          </div>
        </div>
        {props.gradingBusy && <div role="status" className={css.batchStatus}><LoaderCircle size={16} />{text.grading}{props.progress && <> · <bdi>{props.progress.current} / {props.progress.total}</bdi></>}</div>}
        <div className={css.summary}>
          <div className={css.progressMetric}>
            <div className={css.metricName}><CheckCheck size={16}/>{text.progress}</div>
            <div className={css.progressValue}><bdi>{formatNumber(props.graded)} <small>/ {formatNumber(submitted)}</small></bdi><span>{formatNumber(percentage)}%</span></div>
            <progress max={100} value={percentage} aria-label={text.reviewed} />
          </div>
          <div className={css.metric}><div className={css.metricName}><Clock3 size={16} />{text.pending}</div><strong>{formatNumber(props.pending)}</strong></div>
          <div className={css.metric}><div className={css.metricName}><FilePenLine size={16} />{text.drafts}</div><strong>{formatNumber(props.drafts)}</strong></div>
          <div className={css.metric}><div className={css.metricName}><ClipboardCheck size={16} />{text.average}</div><strong dir="ltr">{props.average === undefined ? "—" : formatNumber(props.average,{maximumFractionDigits:2})} {props.average !== undefined && props.maxPoints>0 && <small>/ {formatNumber(props.maxPoints)}</small>}</strong></div>
        </div>
        <nav className={css.views} aria-label={text.navigation}>
          {modes.map(({value,label,Icon}) => <button key={value} type="button" aria-pressed={props.activeMode===value} onClick={() => props.onMode(value)}><Icon size={17} />{label}</button>)}
        </nav>
      </div>
    </header>
  </>;
}
