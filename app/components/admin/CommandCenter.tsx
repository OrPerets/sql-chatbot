"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCheck,
  ChevronLeft,
  ClipboardList,
  Clock3,
  FilePenLine,
  Layers3,
  LockKeyhole,
  RefreshCw,
} from "lucide-react";
import type { LecturerQueue, QueueFilter, QueueGroup } from "@/lib/lecturer-queue";
import { useAdminShell } from "./AdminShell";
import styles from "./CommandCenter.module.css";

const queues = {
  awaiting_review: {
    icon: ClipboardList,
    label: "ממתינות לבדיקה",
    action: "לבדיקת ההגשה הבאה",
    empty: "כל ההגשות נבדקו",
    unit: "הגשות לבדיקה",
    single: "הגשה אחת לבדיקה",
  },
  review_draft: {
    icon: LockKeyhole,
    label: "טיוטות משוב",
    action: "להמשך בדיקת הטיוטה",
    empty: "אין טיוטות משוב פרטיות",
    unit: "טיוטות משוב",
    single: "טיוטת משוב אחת",
  },
  blocked_drafts: {
    icon: Clock3,
    label: "טיוטות שנסגרו להגשה",
    action: "לבדיקת מועדי הגשה",
    empty: "אין טיוטות שחלון ההגשה שלהן נסגר",
    unit: "טיוטות שנסגרו להגשה",
    single: "טיוטה אחת שנסגרה להגשה",
  },
} as const;

function queueCount(count: number, view: QueueFilter) {
  return count === 1 ? (
    queues[view].single
  ) : (
    <>
      <bdi>{count}</bdi> {queues[view].unit}
    </>
  );
}

function rosterLink(group: QueueGroup, view: QueueFilter) {
  return (
    "/admin/homework?" +
    new URLSearchParams({ mode: "students", setId: group.setId, view }).toString()
  );
}

function reviewLink(group: QueueGroup, view: QueueFilter, periodQuery: string) {
  if (view === "blocked_drafts") return rosterLink(group, view);
  const returnTo = "/admin?" + new URLSearchParams({ queue: view, focus: group.setId }).toString();
  const query = new URLSearchParams(periodQuery);
  query.set("submissionId", group.firstSubmissionId);
  query.set("returnTo", returnTo);
  return "/homework/builder/" + encodeURIComponent(group.setId) + "/grade?" + query.toString();
}

export default function CommandCenter() {
  const params = useSearchParams();
  const requested = params.get("queue");
  const { academicPeriodQuery } = useAdminShell();
  const [result, setResult] = useState<{ period: string; data?: LecturerQueue; error?: boolean }>();
  const [revision, setRevision] = useState(0);
  const lastFocus = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/admin/lecturer-queue?" + academicPeriodQuery, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data: LecturerQueue = await response.json();
        if (!controller.signal.aborted) setResult({ period: academicPeriodQuery, data });
      } catch {
        if (!controller.signal.aborted) setResult({ period: academicPeriodQuery, error: true });
      }
    }
    void load();
    const refresh = () => setRevision((current) => current + 1);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [academicPeriodQuery, revision]);

  const current = result?.period === academicPeriodQuery ? result : undefined;
  const data = current?.data;
  const fallback: QueueFilter = data?.awaiting_review.length
    ? "awaiting_review"
    : data?.review_draft.length
      ? "review_draft"
      : data?.blocked_drafts.length
        ? "blocked_drafts"
        : "awaiting_review";
  const view =
    requested && Object.prototype.hasOwnProperty.call(queues, requested)
      ? (requested as QueueFilter)
      : fallback;
  const groups = data?.[view] ?? [];
  const first = groups[0];
  const selected = queues[view];
  const focusSet = params.get("focus");

  useEffect(() => {
    if (!focusSet || !data) return;
    const key = academicPeriodQuery + view + focusSet;
    if (key === lastFocus.current) return;
    lastFocus.current = key;
    (document.getElementById("queue-" + focusSet) || heading.current)?.focus();
  }, [academicPeriodQuery, data, focusSet, view]);

  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <div>
          <h1>היום</h1>
          <p>
            {new Intl.DateTimeFormat("he-IL", {
              dateStyle: "full",
              timeZone: "Asia/Jerusalem",
            }).format(new Date())}
          </p>
        </div>
        <Link className={styles.library} href="/admin/mcp-michael">
          <BookOpen size={17} />
          מה מייקל מלמד השבוע
        </Link>
      </header>
      {current?.error ? (
        <div className={styles.empty} role="alert">
          <p>לא ניתן לטעון את ההגשות.</p>
          <button
            onClick={() => {
              setResult(undefined);
              setRevision((v) => v + 1);
            }}
          >
            <RefreshCw size={16} />
            נסה שוב
          </button>
        </div>
      ) : !data ? (
        <div className={styles.empty} role="status">
          טוען את תור הבדיקה…
        </div>
      ) : (
        <>
          {first && (
            <section className={styles.hero}>
              <div className={styles.heroCopy}>
                <span className={styles.eyeline}>
                  <ClipboardList size={16} />
                  {selected.label}
                </span>
                <h2>{first.title}</h2>
                <p>{queueCount(first.count, view)}</p>
                <Link
                  href={reviewLink(first, view, academicPeriodQuery)}
                  className={styles.primary}
                >
                  {selected.action}
                  <ArrowLeft size={17} />
                </Link>
              </div>
              <div className={styles.paperArt} aria-hidden="true">
                <div />
                <div />
                <div>
                  <FilePenLine strokeWidth={1.3} />
                </div>
              </div>
            </section>
          )}
          <nav className={styles.stats} aria-label="סינון תור המרצה">
            {(Object.keys(queues) as QueueFilter[]).map((key) => {
              const { icon: Icon, label } = queues[key];
              const count = data[key].reduce((total, group) => total + group.count, 0);
              return (
                <Link
                  scroll={false}
                  replace
                  key={key}
                  href={"/admin?queue=" + key}
                  className={styles.stat}
                  aria-current={view === key ? "true" : undefined}
                >
                  <span className={styles.badge} data-kind={key}>
                    <Icon size={20} />
                  </span>
                  <span>
                    <strong>{count}</strong>
                    <small>{label}</small>
                  </span>
                </Link>
              );
            })}
          </nav>
          <section aria-labelledby="queue-heading">
            <h2 ref={heading} tabIndex={-1} className={styles.sectionTitle} id="queue-heading">
              {selected.label} לפי מטלה
            </h2>
            {groups.length ? (
              <ul className={styles.list}>
                {groups.map((group) => (
                  <li key={group.setId}>
                    <Link id={"queue-" + group.setId} href={rosterLink(group, view)}>
                      <Layers3 size={19} />
                      <strong>{group.title}</strong>
                      <span className={styles.rowCount}>{queueCount(group.count, view)}</span>
                      <ChevronLeft size={18} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className={styles.empty} role="status">
                <CheckCheck size={26} />
                <strong>
                  {view === "awaiting_review" && !data.receivedCount
                    ? "עדיין אין הגשות בסמסטר הזה"
                    : selected.empty}
                </strong>
                <Link href="/admin/homework">
                  לכל המטלות <ArrowLeft size={15} />
                </Link>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
