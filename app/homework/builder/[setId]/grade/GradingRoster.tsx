"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, ContactRound, ListFilter, Search } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { Question, SubmissionSummary } from "@/app/homework/types";
import css from "./roster.module.css";

type Status = "all" | SubmissionSummary["status"];
type SortField = "name" | "score" | "status" | "date";
type SortDirection = "asc" | "desc";

interface Props {
  view: "student" | "question";
  submissions: SubmissionSummary[];
  totalSubmissions: number;
  totalPoints: number;
  questions: Question[];
  totalQuestions: number;
  questionSearch: string;
  setQuestionSearch: (query: string) => void;
  questionStats: Map<string, { answeredCount: number; gradedCount: number; averageScore: number }>;
  statsReady: boolean;
  studentSearch: string;
  setStudentSearch: (search: string) => void;
  filter: Status;
  setFilter: (filter: Status) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  setSort: (field: SortField, direction: SortDirection) => void;
  activeSubmissionId: string | null;
  selectedStudentName?: string;
  activeQuestionId: string | null;
  nextSubmittedId: string | null;
  selectStudent: (id: string) => void;
  selectQuestion: (id: string) => void;
}

const copy = {
  he: {
    students: "הגשות", questions: "שאלות", searchStudents: "שם, דוא״ל או מספר מזהה", searchQuestions: "חיפוש שאלה",
    filter: "סינון לפי מצב ההגשה", all: "כל המצבים", graded: "נבדקה", submitted: "ממתינה לבדיקה", in_progress: "טיוטה",
    allGraded: "נבדקו", allSubmitted: "ממתינות לבדיקה", allDrafts: "טיוטות",
    sort: "מיון הגשות", nameAsc: "שם א–ת", nameDesc: "שם ת–א", scoreDesc: "ציון גבוה תחילה", scoreAsc: "ציון נמוך תחילה",
    statusAsc: "מצב עולה", statusDesc: "מצב יורד", dateDesc: "חדשות תחילה", dateAsc: "ישנות תחילה",
    ids: "פרטי זיהוי", idNumber: "ת״ז", systemId: "מזהה מערכת", next: "הבאה לבדיקה", empty: "אין הגשות למטלה זו",
    noQuestions: "טרם נוספו שאלות למטלה", noMatches: "לא נמצאו תוצאות", reset: "ניקוי הסינון", answered: "נענו",
    marked: "נבדקו", average: "ממוצע", grade: "ציון", points: "נקודות", question: "שאלה", nav: "בחירה",
  },
  en: {
    students: "Submissions", questions: "Questions", searchStudents: "Name, email or ID", searchQuestions: "Search questions",
    filter: "Filter by submission status", all: "All statuses", graded: "Graded", submitted: "Awaiting review", in_progress: "Draft",
    allGraded: "Graded", allSubmitted: "Awaiting review", allDrafts: "Drafts",
    sort: "Sort submissions", nameAsc: "Name A–Z", nameDesc: "Name Z–A", scoreDesc: "Highest score first", scoreAsc: "Lowest score first",
    statusAsc: "Status ascending", statusDesc: "Status descending", dateDesc: "Newest first", dateAsc: "Oldest first",
    ids: "Student identifiers", idNumber: "Student ID", systemId: "System ID", next: "Next awaiting review", empty: "No submissions for this assignment",
    noQuestions: "No questions in this assignment", noMatches: "No matching results", reset: "Clear filters", answered: "answered",
    marked: "graded", average: "Avg.", grade: "Score", points: "points", question: "Question", nav: "Choose",
  },
};

export function GradingRoster(props: Props) {
  const { locale, direction, formatNumber } = useHomeworkLocale();
  const words = copy[locale];
  const [showIds, setShowIds] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const studentView = props.view === "student";
  const title = studentView ? words.students : words.questions;
  const search = studentView ? props.studentSearch : props.questionSearch;
  const setSearch = studentView ? props.setStudentSearch : props.setQuestionSearch;
  const questions = props.questions;
  const selectedId = studentView ? props.activeSubmissionId : props.activeQuestionId;
  const selected = studentView ? props.selectedStudentName : props.questions.find(q => q.id === selectedId)?.prompt;
  const visible = studentView ? props.submissions.length : questions.length;
  const total = studentView ? props.totalSubmissions : props.totalQuestions;
  const count = visible === total ? formatNumber(total) : `${formatNumber(visible)} / ${formatNumber(total)}`;
  const searchLabel = studentView ? words.searchStudents : words.searchQuestions;
  useEffect(() => {
    const pane = list.current;
    const row = pane?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!pane || !row || !pane.clientHeight) return;
    const parent = pane.getBoundingClientRect();
    const child = row.getBoundingClientRect();
    if (child.top < parent.top) pane.scrollTop += child.top - parent.top;
    else if (child.bottom > parent.bottom) pane.scrollTop += child.bottom - parent.bottom;
  }, [props.view, selectedId, expanded]);

  function select(id: string) {
    if (studentView) props.selectStudent(id);
    else props.selectQuestion(id);
    if (expanded) {
      setExpanded(false);
      if (mobileToggle.current?.offsetWidth) mobileToggle.current.focus({ preventScroll: true });
    }
  }

  const controls = (
    <>
      <span className={css.title}>{title}</span>
      <bdi className={css.count} dir="ltr">{count}</bdi>
    </>
  );

  return (
    <aside className={css.roster} aria-label={title}>
      <div className={css.heading}>
        <h3>{controls}</h3>
        {studentView && (
          <button type="button" className={css.iconButton} aria-label={words.ids} title={words.ids}
            aria-pressed={showIds} onClick={() => setShowIds(value => !value)}>
            <ContactRound size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      <button ref={mobileToggle} type="button" className={css.mobileToggle} aria-controls={listId}
        aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {controls}
        <span className={css.mobileSelection} dir="auto">{selected || words.nav}</span>
        <ChevronDown size={17} className={expanded ? css.turned : undefined} aria-hidden="true" />
      </button>

      <div id={listId} className={css.body} data-expanded={expanded}>
        <div className={css.controls}>
          <label className={css.searchBox}>
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={search}
              onChange={event => setSearch(event.target.value)} />
          </label>
          {studentView && (
            <div className={css.selects} onKeyDown={event => {
              if (event.key.startsWith("Arrow")) event.stopPropagation();
            }}>
              <label className={css.selectBox}>
                <ListFilter size={15} aria-hidden="true" />
                <select aria-label={words.filter} value={props.filter}
                  onChange={event => props.setFilter(event.target.value as Status)}>
                  <option value="all">{words.all}</option>
                  <option value="submitted">{words.allSubmitted}</option>
                  <option value="graded">{words.allGraded}</option>
                  <option value="in_progress">{words.allDrafts}</option>
                </select>
              </label>
              <label className={css.selectBox}>
                <ArrowDownUp size={14} aria-hidden="true" />
                <select aria-label={words.sort} value={`${props.sortField}-${props.sortDirection}`}
                  onChange={event => {
                    const [field, sort] = event.target.value.split("-") as [SortField, SortDirection];
                    props.setSort(field, sort);
                  }}>
                  <option value="name-asc">{words.nameAsc}</option><option value="name-desc">{words.nameDesc}</option>
                  <option value="score-desc">{words.scoreDesc}</option><option value="score-asc">{words.scoreAsc}</option>
                  <option value="date-desc">{words.dateDesc}</option><option value="date-asc">{words.dateAsc}</option>
                  <option value="status-asc">{words.statusAsc}</option><option value="status-desc">{words.statusDesc}</option>
                </select>
              </label>
            </div>
          )}
        </div>

        <ul ref={list} className={css.list} aria-label={title}>
          {studentView ? props.submissions.map(summary => {
            const name = summary.studentName || summary.studentEmail || summary.studentId;
            const scored = summary.status === "graded" && Number.isFinite(summary.overallScore);
            const ids = [
              summary.studentIdNumber && `${words.idNumber} ${summary.studentIdNumber}`,
              summary.studentEmail !== name && summary.studentEmail,
              summary.studentId !== name && summary.studentId !== summary.studentEmail &&
                summary.studentId !== summary.studentIdNumber && `${words.systemId} ${summary.studentId}`,
            ].filter(Boolean) as string[];
            return (
              <li key={summary.id}>
                <button type="button" aria-current={summary.id === selectedId ? "true" : undefined}
                  className={css.row} onClick={() => select(summary.id)}>
                  <span className={css.rowBody}>
                    <bdi className={css.primary}>{name}</bdi>
                    <span className={css.secondary}>
                      <span className={css.dot} data-status={summary.status} aria-hidden="true" />
                      {summary.hasGradingDraft ? (locale === "he" ? "טיוטת בדיקה פרטית" : "Private review draft")
                        : summary.releasedAt ? (locale === "he" ? "המשוב פורסם" : "Feedback released")
                        : words[summary.status]}
                      {summary.status === "in_progress" && summary.progress > 0 &&
                        <span> · {formatNumber(summary.progress, { style: "percent" })} {words.answered}</span>}
                    </span>
                    {showIds && ids.map(value => <bdi key={value} className={css.identifier}>{value}</bdi>)}
                  </span>
                  <span className={css.score} aria-label={scored ? `${words.grade} ${summary.overallScore} / ${props.totalPoints}` : undefined}>
                    {scored ? <bdi dir="ltr">{formatNumber(summary.overallScore)}<small> / {formatNumber(props.totalPoints)}</small></bdi> : "—"}
                  </span>
                </button>
              </li>
            );
          }) : questions.map(q => {
            const stats = props.questionStats.get(q.id);
            const graded = stats?.gradedCount ?? 0;
            const answered = stats?.answeredCount ?? 0;
            const genericTitle = /^(?:(?:שאלה|question|q)\s*[-.#:]?\s*)?\d+[.():-]?$/i.test(q.prompt?.trim() || "");
            const excerpt = genericTitle ? q.instructions?.split("{{", 1)[0].trim() : "";
            return (
              <li key={q.id}>
                <button type="button" aria-current={q.id === selectedId ? "true" : undefined}
                  className={css.row} onClick={() => select(q.id)}>
                  <span className={css.rowBody}>
                    <bdi className={css.primary}>{q.prompt || `${words.question} ${props.questions.indexOf(q) + 1}`}</bdi>
                    {excerpt && <bdi className={css.excerpt}>{excerpt}</bdi>}
                    <span className={css.secondary}>
                      {props.statsReady
                        ? <><bdi dir="ltr">{formatNumber(graded)} / {formatNumber(answered)}</bdi> {words.marked}</>
                        : <>{formatNumber(q.points)} {words.points}</>}
                    </span>
                  </span>
                  {graded > 0 && <span className={css.questionScore}><bdi dir="ltr">{formatNumber(stats?.averageScore ?? 0, { maximumFractionDigits: 1 })} / {formatNumber(q.points)}</bdi><small>{words.average}</small></span>}
                </button>
              </li>
            );
          })}
        </ul>
        {!visible && (
          <div className={css.empty} role="status">
            <strong>{total ? words.noMatches : studentView ? words.empty : words.noQuestions}</strong>
            {!!total && <button type="button" onClick={() => { setSearch(""); if (studentView) props.setFilter("all"); }}>{words.reset}</button>}
          </div>
        )}
        {studentView && props.nextSubmittedId && (
          <button className={css.next} type="button" onClick={() => select(props.nextSubmittedId!)}>
            {words.next}{direction === "rtl" ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
          </button>
        )}
        {studentView && <button type="button" className={css.mobileIds} aria-pressed={showIds} onClick={() => setShowIds(value => !value)}>
          <ContactRound size={16} aria-hidden="true" />{words.ids}
        </button>}
      </div>
    </aside>
  );
}
