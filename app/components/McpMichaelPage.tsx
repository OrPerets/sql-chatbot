"use client";

import Link from "next/link";
import { CalendarDays, ChevronRight, Eye, Save, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./admin/LecturerPages.module.css";

type Week = { week: number; content: string; updatedAt?: string };
type Context = {
  weekNumber: number | null;
  content?: string;
  sqlRestrictions?: { allowedConcepts: string[] };
};
const weekNumbers = Array.from({ length: 14 }, (_, i) => i + 1);

function weekDates(startDate: string, week: number) {
  if (!startDate) return "";
  const from = new Date(startDate.slice(0, 10) + "T12:00:00");
  from.setDate(from.getDate() + (week - 1) * 7);
  const until = new Date(from);
  until.setDate(from.getDate() + 6);
  return `${from.toLocaleDateString("he-IL")} – ${until.toLocaleDateString("he-IL")}`;
}

export default function McpMichaelPage() {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [start, setStart] = useState("");
  const [dateInput, setDateInput] = useState("");
  const [current, setCurrent] = useState<number | null>(null);
  const [selection, setSelection] = useState(1);
  const [context, setContext] = useState<Context | null>(null);
  const [busy, setBusy] = useState<
    "loading" | "date" | "preview" | "save" | null
  >("loading");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const week = weeks.find((w) => w.week === selection);
  async function readCurrent(signal?: AbortSignal) {
    const result = await fetch("/api/assistants/functions/course-context", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        functionName: "get_course_week_context",
        parameters: {},
      }),
      signal,
    });
    if (!result.ok) throw new Error();
    const data: Context = await result.json();
    return data;
  }

  useEffect(() => {
    const ac = new AbortController();
    setBusy("loading");
    setError("");
    Promise.all([
      fetch("/api/mcp-michael/semester-start", { signal: ac.signal }).then(
        (r) => {
          if (!r.ok) throw Error();
          return r.json();
        },
      ),
      fetch("/api/mcp-michael", { signal: ac.signal }).then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      }),
      readCurrent(ac.signal),
    ])
      .then(([semester, content, active]) => {
        if (ac.signal.aborted) return;
        const n = active.weekNumber;
        setCurrent(n);
        setSelection(n && weekNumbers.includes(n) ? n : 1);
        setWeeks(content);
        setStart(semester.startDate?.slice(0, 10) || "");
        setDateInput(semester.startDate?.slice(0, 10) || "");
      })
      .catch(() => {
        if (!ac.signal.aborted) setError("טעינת תוכן הקורס נכשלה.");
      })
      .finally(() => {
        if (!ac.signal.aborted) setBusy(null);
      });
    return () => ac.abort();
  }, [retry]);

  async function saveWeek() {
    const content = edits[selection];
    if (content === undefined) return;
    setBusy("save");
    setMessage("");
    setError("");
    try {
      const res = await fetch("/api/mcp-michael", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          week: selection,
          content,
          dateRange: weekDates(start, selection),
          updatedBy: "admin",
        }),
      });
      if (!res.ok) throw Error();
      setWeeks((prev) => [
        ...prev.filter((w) => w.week !== selection),
        { week: selection, content, updatedAt: new Date().toISOString() },
      ]);
      setEdits((prev) => {
        const next = { ...prev };
        delete next[selection];
        return next;
      });
      setContext(null);
      setMessage(`החומר לשבוע ${selection} נשמר.`);
    } catch {
      setError("שמירת התוכן נכשלה.");
    } finally {
      setBusy(null);
    }
  }
  async function saveStart() {
    if (!dateInput) return;
    setBusy("date");
    setMessage("");
    setError("");
    try {
      const r = await fetch("/api/mcp-michael/semester-start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate: dateInput }),
      });
      if (!r.ok) throw Error();
      setStart(dateInput);
      setContext(null);
      setMessage("תאריך פתיחת הסמסטר נשמר.");
      const active = await readCurrent();
      setCurrent(active.weekNumber);
      if (active.weekNumber && weekNumbers.includes(active.weekNumber))
        setSelection(active.weekNumber);
    } catch {
      setError("עדכון שבוע ההוראה נכשל.");
    } finally {
      setBusy(null);
    }
  }
  async function preview() {
    setBusy("preview");
    setError("");
    try {
      setContext(await readCurrent());
    } catch {
      setError("טעינת התצוגה של מייקל נכשלה.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className={styles.page}>
      <Link href="/admin/library" className={styles.compactNav}>
        <ChevronRight size={15} />
        ספריית הקורס
      </Link>
      <header className={styles.heading}>
        <h1>מה מייקל מלמד השבוע</h1>
      </header>
      {error && (
        <p role="alert" className={styles.error}>
          {error}{" "}
          <button
            className={styles.action}
            onClick={() => setRetry((r) => r + 1)}
          >
            טעינה מחדש
          </button>
        </p>
      )}
      {message && <div role="status">{message}</div>}
      {busy === "loading" ? (
        <p role="status">טוען את שבוע ההוראה…</p>
      ) : (
        <>
          <section className={styles.panel}>
            <div className={styles.sectionHead}>
              <h2>
                <CalendarDays size={19} /> חומר הלימוד
              </h2>
              <label>
                שבוע{" "}
                <select
                  className={styles.picker}
                  value={selection}
                  onChange={(e) => {
                    setSelection(Number(e.target.value));
                    setMessage("");
                  }}
                >
                  {weekNumbers.map((n) => (
                    <option value={n} key={n}>
                      {n}
                      {n === current ? " · נוכחי" : ""}
                      {edits[n] !== undefined ? " · שינויים" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>{weekDates(start, selection) || "טרם הוגדר תאריך פתיחה"}</p>
            <label className={styles.block}>
              החומר שמייקל רשאי לתרגל בשבוע {selection}
              <textarea
                className={styles.text}
                value={edits[selection] ?? week?.content ?? ""}
                disabled={busy === "save"}
                onChange={(e) => {
                  setEdits({ ...edits, [selection]: e.target.value });
                  setMessage("");
                }}
              />
            </label>
            <div className={styles.toolbar}>
              <button
                className={`${styles.action} ${styles.primaryAction}`}
                onClick={saveWeek}
                disabled={!!busy || edits[selection] === undefined}
              >
                <Save size={16} />
                שמירת החומר
              </button>
              <button
                className={styles.action}
                disabled={!!busy}
                onClick={preview}
              >
                <Eye size={16} />
                מה מייקל רואה עכשיו
              </button>
            </div>
          </section>
          {context && (
            <section className={styles.panel} aria-live="polite">
              <h2>
                תצוגת מייקל
                {context.weekNumber && ` · שבוע ${context.weekNumber}`}
              </h2>
              <p>{context.content || "עדיין אין תוכן שמור לשבוע הפעיל."}</p>
              {!!context.sqlRestrictions?.allowedConcepts?.length && (
                <details>
                  <summary>נושאי SQL זמינים</summary>
                  <p dir="auto">
                    {context.sqlRestrictions.allowedConcepts.join(" · ")}
                  </p>
                </details>
              )}
            </section>
          )}
          <details className={styles.panel}>
            <summary className={styles.summary}>
              <Settings size={16} />
              מועדי הסמסטר
            </summary>
            <div className={styles.toolbar}>
              <label>
                תאריך פתיחה{" "}
                <input
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                />
              </label>
              <button
                className={styles.action}
                onClick={saveStart}
                disabled={!!busy || !dateInput || dateInput === start}
              >
                שמירת תאריך
              </button>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
