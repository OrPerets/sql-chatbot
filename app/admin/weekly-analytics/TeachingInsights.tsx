"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BookOpenCheck,
  ChevronLeft,
  FileSpreadsheet,
  MessageCircle,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAdminShell } from "@/app/components/admin/AdminShell";
import type { TeachingReport } from "@/lib/teaching-insights";
import styles from "@/app/components/admin/LecturerPages.module.css";
import WeeklyReport from "./WeeklyReport";

function gradeLink(
  period: string,
  setId: string,
  submissionId: string,
  answerId: string,
  groupId: string,
) {
  const back = new URLSearchParams(period);
  back.set("setId", setId);
  back.set("questionId", groupId);
  const params = new URLSearchParams(period);
  params.set("submissionId", submissionId);
  params.set("questionId", answerId);
  params.set("returnTo", `/admin/weekly-analytics?${back}`);
  return `/homework/builder/${encodeURIComponent(setId)}/grade?${params}`;
}

export default function TeachingInsights() {
  const { academicPeriodQuery } = useAdminShell();
  const router = useRouter();
  const query = useSearchParams();
  const setId = query.get("setId") || "";
  const open = query.get("questionId");
  function select(set: string, question?: string) {
    const next = new URLSearchParams(academicPeriodQuery);
    next.set("setId", set);
    if (question) next.set("questionId", question);
    router.replace(`/admin/weekly-analytics?${next}`, { scroll: false });
  }
  const [tab, setTab] = useState<"homework" | "chat">("homework");
  const [report, setReport] = useState<TeachingReport | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const loaded = useRef<{
    cohort: string;
    set: string | null;
    retry: number;
  } | null>(null);
  useEffect(() => {
    if (tab === "chat") {
      loaded.current = null;
      return;
    }
    if (
      loaded.current?.cohort === academicPeriodQuery &&
      loaded.current.set === setId &&
      loaded.current.retry === retry
    )
      return;
    loaded.current = null;
    const ac = new AbortController();
    setReport(null);
    setError(false);
    const q = new URLSearchParams(academicPeriodQuery);
    if (setId) q.set("setId", setId);
    fetch(`/api/admin/teaching-insights?${q}`, {
      signal: ac.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data: TeachingReport = await r.json();
        if (ac.signal.aborted) return;
        loaded.current = {
          cohort: academicPeriodQuery,
          set: data.selectedSetId,
          retry,
        };
        setReport(data);
      })
      .catch(() => {
        if (!ac.signal.aborted) setError(true);
      });
    return () => ac.abort();
  }, [setId, academicPeriodQuery, retry, tab]);
  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <h1>תובנות הוראה</h1>
      </header>
      <div className={styles.tabs} aria-label="מקור הנתונים">
        <button
          aria-pressed={tab === "homework"}
          onClick={() => setTab("homework")}
        >
          <BookOpenCheck size={17} />
          הגשות וציונים
        </button>
        <button aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>
          <MessageCircle size={17} />
          שיחות עם מייקל
        </button>
      </div>
      {tab === "chat" ? (
        <WeeklyReport key={academicPeriodQuery} />
      ) : error ? (
        <div role="alert">
          טעינת ההגשות נכשלה.{" "}
          <button
            className={styles.action}
            onClick={() => setRetry((r) => r + 1)}
          >
            ניסיון נוסף
          </button>
        </div>
      ) : !report ? (
        <p role="status">טוען הגשות מהמחזור שנבחר…</p>
      ) : (
        <>
          <section className={styles.panel}>
            <h2>כמה סטודנטים הגישו?</h2>
            <div className={styles.toolbar}>
              <Users size={18} />
              <strong>
                {report.participants} מתוך {report.students} סטודנטים
              </strong>
              <span>· {report.submitted} הגשות</span>
              <span>· {report.graded} הגשות עם ציון</span>
            </div>
          </section>
          <section className={styles.panel}>
            <div className={styles.sectionHead}>
              <h2>באילו שאלות ירדו נקודות?</h2>
              {report.selectedSetId && (
                <label>
                  מטלה{" "}
                  <select
                    className={styles.picker}
                    value={report.selectedSetId}
                    onChange={(e) => select(e.target.value)}
                  >
                    {report.sets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.submitted})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!report.selectedSetId ? (
              <p>אין עדיין הגשות במחזור שנבחר.</p>
            ) : !report.questions.length ? (
              <p>לא נמצאו שאלות למטלה.</p>
            ) : (
              report.questions.map((q, i) => (
                <div key={q.id}>
                  <div className={styles.row}>
                    <div className={styles.stack}>
                      <strong>שאלה {i + 1}</strong>
                      <span>{q.prompt}</span>
                      <small>
                        {q.assessed
                          ? `ירדו נקודות ב־${q.deductions} מתוך ${q.assessed} תשובות עם ציון`
                          : "עדיין אין ציונים לשאלה"}
                      </small>
                    </div>
                    <button
                      className={styles.action}
                      aria-expanded={open === q.id}
                      onClick={() =>
                        select(
                          report.selectedSetId!,
                          open === q.id ? undefined : q.id,
                        )
                      }
                    >
                      <FileSpreadsheet size={16} />
                      תשובות ({q.rows.length})
                    </button>
                  </div>
                  {open === q.id && (
                    <div className={styles.body}>
                      {q.rows.map((r) => (
                        <div className={styles.row} key={r.submissionId}>
                          <strong>{r.student}</strong>
                          <span>
                            {r.earned !== null
                              ? `${r.earned} מתוך ${r.points}`
                              : r.answered
                                ? "הוגשה תשובה"
                                : "ללא תשובה"}
                          </span>
                          {r.questionId && (
                            <Link
                              className={styles.action}
                              href={gradeLink(
                                academicPeriodQuery,
                                report.selectedSetId!,
                                r.submissionId,
                                r.questionId,
                                q.id,
                              )}
                            >
                              פתיחת תשובה
                              <ChevronLeft size={15} />
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
