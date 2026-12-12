"use client";

import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  Database,
  ExternalLink,
  FileText,
  LibraryBig,
  Table2,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Dataset } from "@/app/homework/types";
import AdminShell from "@/app/components/admin/AdminShell";
import styles from "@/app/components/admin/LecturerPages.module.css";

const tools = [
  {
    icon: CalendarDays,
    label: "מה מייקל מלמד השבוע",
    href: "/admin/mcp-michael",
  },
  { icon: BookOpen, label: "בנק שאלות", href: "/homework/questions" },
  { icon: FileText, label: "תבניות שאלות", href: "/admin/templates" },
  { icon: Database, label: "יצירת מסד נתונים", href: "/admin/databases" },
  { icon: Table2, label: "יצירת נתוני תרגול", href: "/admin/datasets" },
];

function CourseLibrary() {
  const [items, setItems] = useState<Dataset[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    fetch(`/api/datasets?page=${page}&pageSize=12`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setItems(data.items);
        setTotal(data.totalItems);
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [page, refresh]);
  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <h1>ספריית הקורס</h1>
      </header>
      <div className={styles.grid}>
        {tools.map(({ icon: Icon, label, href }) => (
          <Link className={styles.tile} href={href} key={href}>
            <Icon size={20} />
            <strong>{label}</strong>
            <ChevronLeft size={16} />
          </Link>
        ))}
      </div>
      <section className={styles.panel}>
        <div className={styles.sectionHead}>
          <h2>מסדי נתונים לתרגול</h2>
          <LibraryBig size={18} />
        </div>
        {status === "loading" ? (
          <p role="status">טוען מסדי נתונים…</p>
        ) : status === "error" ? (
          <div role="alert">
            טעינת הספרייה נכשלה.{" "}
            <button
              className={styles.action}
              onClick={() => setRefresh((v) => v + 1)}
            >
              ניסיון נוסף
            </button>
          </div>
        ) : !items.length ? (
          <p>עדיין אין מסדי נתונים בספרייה.</p>
        ) : (
          items.map((ds) => (
            <details key={ds.id}>
              <summary className={styles.row}>
                <strong>{ds.name}</strong>
                <span className={styles.label}>
                  <BookOpen size={15} />
                  תצוגת נתונים
                </span>
              </summary>
              <div className={styles.body}>
                {ds.description && <p>{ds.description}</p>}
                {(ds.previewTables || []).map((table, i) => (
                  <div className={styles.sample} key={table.name + i}>
                    <bdi dir="ltr">{table.name}</bdi>
                    <table className={styles.compactTable} dir="ltr">
                      <thead>
                        <tr>
                          {table.columns.map((col, j) => (
                            <th key={j}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      {table.rows?.length ? (
                        <tbody>
                          {table.rows.slice(0, 5).map((r, k) => (
                            <tr key={k}>
                              {table.columns.map((col, j) => (
                                <td key={j}>{String(r[col] ?? "—")}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      ) : null}
                    </table>
                    {!table.rows?.length && (
                      <small>נשמר מבנה הטבלה בלבד.</small>
                    )}
                  </div>
                ))}
                <Link
                  className={styles.action}
                  href={`/admin/databases?datasetId=${encodeURIComponent(ds.id)}`}
                >
                  <ExternalLink size={15} />
                  עריכת מבנה
                </Link>
              </div>
            </details>
          ))
        )}
        {status === "ready" && total > 12 && (
          <div className={styles.toolbar}>
            <button
              className={styles.action}
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              הקודם
            </button>
            <span>
              {page} / {Math.ceil(total / 12)}
            </span>
            <button
              className={styles.action}
              disabled={page * 12 >= total}
              onClick={() => setPage(page + 1)}
            >
              הבא
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default function LibraryPage() {
  return (
    <AdminShell>
      <CourseLibrary />
    </AdminShell>
  );
}
