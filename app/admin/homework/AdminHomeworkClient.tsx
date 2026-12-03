"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { homeworkDateTimeInput, normalizeHomeworkDateTime } from "@/lib/homework-date-utils";
import { useSearchParams } from "next/navigation";
import { CalendarClock, CheckCircle2, Download, Eye, FileText, Filter, GraduationCap, Pencil, RefreshCw, RotateCcw, Search, ShieldAlert, Users, X } from "lucide-react";

import { useAdminShell } from "@/app/components/admin/AdminShell";
import BuilderDashboardPage from "@/app/homework/builder/page";
import type { Question, Submission } from "@/app/homework/types";
import type {
  AdminHomeworkManagementPayload,
  AdminHomeworkSubmissionPayload,
  AdminHomeworkUserRow,
} from "@/lib/admin-homework-management";

import styles from "./homework-admin.module.css";

type Mode = "builder" | "students";
type StatusFilter =
  | "attention"
  | "all"
  | "none"
  | "in_progress"
  | "submitted"
  | "graded"
  | "review_draft"
  | "awaiting_review"
  | "blocked_drafts"
  | "blocked"
  | "override"
  | "open"
  | "closing_soon";

const STATUS_FILTERS = new Set<StatusFilter>([
  "attention",
  "all",
  "none",
  "in_progress",
  "submitted",
  "graded",
  "blocked",
  "blocked_drafts",
  "review_draft",
  "awaiting_review",
  "override",
  "open",
  "closing_soon",
]);

function changeWorkspace(changes: Record<string, string>, push = false) {
  const url = new URL(window.location.href);
  url.searchParams.delete("focusRow");
  url.searchParams.delete("rowIndex");
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history[push ? "pushState" : "replaceState"](null, "", url.pathname + url.search);
}

interface AccessEditorState {
  row: AdminHomeworkUserRow;
  availableFrom: string;
  availableUntil: string;
}

interface SubmissionDialogState {
  row: AdminHomeworkUserRow;
  loading: boolean;
  error: string | null;
  payload: AdminHomeworkSubmissionPayload | null;
}

const STATUS_LABELS: Record<string, string> = {
  none: "אין הגשה",
  in_progress: "בתהליך",
  submitted: "הוגש",
  graded: "נבדק",
  upcoming: "טרם נפתח",
  open: "פתוח",
  closed: "סגור",
};

function isStatusFilter(value: string | null): value is StatusFilter {
  return Boolean(value && STATUS_FILTERS.has(value as StatusFilter));
}

function getRowKey(row: AdminHomeworkUserRow, index: number) {
  if (row.user.id) return `user:${row.user.id}`;
  if (row.submission.id) return `submission:${row.submission.id}`;
  if (row.user.studentIdNumber) return `student-id:${row.user.studentIdNumber}`;
  return `email:${row.user.email}:row:${index}`;
}

function getHoursUntil(value?: string | null) {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return null;
  return (timestamp - Date.now()) / (1000 * 60 * 60);
}

function isClosingSoon(row: AdminHomeworkUserRow) {
  if (!row.access.accessible || row.access.availabilityState !== "open") return false;
  const hoursUntilClose = getHoursUntil(row.access.effectiveAvailableUntil);
  return hoursUntilClose !== null && hoursUntilClose >= 0 && hoursUntilClose <= 48;
}

function getAttentionReason(row: AdminHomeworkUserRow) {
  if (!row.access.accessible && row.access.availabilityState === "closed" && row.submission.status !== "graded") {
    return "סגור לגישה";
  }
  if (row.submission.status === "submitted") return "ממתין לבדיקה";
  if (row.submission.status === "none" && row.access.accessible) return "אין הגשה";
  if (row.submission.status === "in_progress" && row.submission.progress > 0) return "טיוטה פעילה";
  if (isClosingSoon(row) && row.submission.status !== "graded") return "נסגר בקרוב";
  return "";
}

function getNextAction(row: AdminHomeworkUserRow) {
  if (row.submission.status === "submitted") return { label: "בדיקת הגשה", tone: "info" };
  if (!row.access.accessible && row.access.availabilityState === "closed" && row.submission.status !== "graded") {
    return { label: "פתיחת חלון", tone: "danger" };
  }
  if (row.submission.status === "graded") return { label: "נבדק", tone: "success" };
  if (row.submission.status === "in_progress") return { label: "בדוק טיוטה", tone: "warning" };
  if (row.submission.status === "none" && row.access.accessible) return { label: "מעקב", tone: "neutral" };
  if (row.access.hasOverride) return { label: "בדוק פתיחה", tone: "override" };
  return { label: "פתח הגשה", tone: "neutral" };
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("he-IL", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed (${response.status})`);
  }
  return payload as T;
}

function getCsvValue(value: unknown) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(rows: AdminHomeworkUserRow[], homeworkTitle: string) {
  const headers = [
    "name",
    "email",
    "student_id",
    "submission_status",
    "progress",
    "score",
    "accessible",
    "availability_state",
    "effective_from",
    "effective_until",
    "submitted_at",
    "graded_at",
  ];
  const body = rows.map((row) => [
    row.user.name,
    row.user.email,
    row.user.studentIdNumber ?? "",
    row.submission.status,
    `${Math.round(row.submission.progress * 100)}%`,
    row.submission.overallScore ?? "",
    row.access.accessible ? "yes" : "no",
    row.access.availabilityState,
    row.access.effectiveAvailableFrom ?? "",
    row.access.effectiveAvailableUntil ?? "",
    row.submission.submittedAt ?? "",
    row.submission.gradedAt ?? "",
  ]);
  const csv = [headers, ...body].map((line) => line.map(getCsvValue).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${homeworkTitle || "homework"}-student-management.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function answerSummary(answer: Submission["answers"][string] | undefined) {
  if (!answer) return { attempts: 0, score: "-", lastExecutedAt: undefined };
  return {
    attempts: answer.executionCount ?? 0,
    score: typeof answer.feedback?.score === "number" ? answer.feedback.score : "-",
    lastExecutedAt: answer.lastExecutedAt,
  };
}

function StudentManagementPanel({ statusFilter }: { statusFilter: StatusFilter }) {
  const query = useSearchParams();
  const requestedSet = query.get("setId") || "";
  const searchTerm = query.get("q") || "";
  const requestVersion = useRef(0);
  const tableRef = useRef<HTMLTableElement>(null);
  const restoredFocus = useRef("");
  const focusRow = query.get("focusRow") || "";
  const fallbackIndex = Number(query.get("rowIndex")) || 0;
  const [editingWindow, setEditingWindow] = useState(false);
  const [deadlineFrom, setDeadlineFrom] = useState("");
  const [deadlineUntil, setDeadlineUntil] = useState("");
  const { academicPeriodQuery } = useAdminShell();
  const [payload, setPayload] = useState<AdminHomeworkManagementPayload | null>(null);
  const [selectedSetId, setSelectedSetId] = useState<string>("");
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [bulkFrom, setBulkFrom] = useState("");
  const [bulkUntil, setBulkUntil] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [accessEditor, setAccessEditor] = useState<AccessEditorState | null>(null);
  const [submissionDialog, setSubmissionDialog] = useState<SubmissionDialogState | null>(null);

  const loadManagementData = useCallback(async (setId: string) => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams(academicPeriodQuery);
      if (setId) {
        params.set("setId", setId);
      }
      const query = `?${params.toString()}`;
      const data = await fetchJson<AdminHomeworkManagementPayload>(`/api/admin/homework-management${query}`);
      if (version !== requestVersion.current) return;
      setPayload(data);
      setSelectedSetId(data.selectedSet?.id ?? "");
      setSelectedRowKeys([]);
    } catch (loadError) {
      if (version !== requestVersion.current) return;
      setPayload(null);
      console.error("Failed to load homework management:", loadError);
      setError(loadError instanceof Error ? loadError.message : "טעינת נתוני המטלות נכשלה.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [academicPeriodQuery]);

  useEffect(() => {
    setPayload(null);
    setEditingWindow(false);
    setAccessEditor(null);
    setSubmissionDialog(null);
    setSuccess(null);
    void loadManagementData(requestedSet);
    return () => { requestVersion.current += 1; };
  }, [loadManagementData, requestedSet]);

  const rows = useMemo(() => payload?.rows ?? [], [payload?.rows]);
  const selectedSet = payload?.selectedSet ?? null;

  const rowItems = useMemo(
    () =>
      rows.map((row, index) => ({
        row,
        rowKey: getRowKey(row, index),
        attentionReason: getAttentionReason(row),
        closingSoon: isClosingSoon(row),
      })),
    [rows],
  );

  const filteredRows = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return rowItems.filter(({ row, attentionReason, closingSoon }) => {
      const matchesFilter =
        statusFilter === "all" ||
        (statusFilter === "attention" && Boolean(attentionReason)) ||
        (statusFilter === "review_draft" && row.submission.hasGradingDraft) ||
        (statusFilter === "awaiting_review" && row.submission.status === "submitted" && !row.submission.hasGradingDraft) ||
        (statusFilter === "blocked_drafts" && row.submission.status === "in_progress" && row.access.availabilityState === "closed") ||
        (statusFilter === "blocked" && !row.access.accessible && row.access.availabilityState === "closed") ||
        (statusFilter === "override" && row.access.hasOverride) ||
        (statusFilter === "open" && row.access.accessible && row.access.availabilityState === "open") ||
        (statusFilter === "closing_soon" && closingSoon) ||
        row.submission.status === statusFilter;

      if (!matchesFilter) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        row.user.name.toLowerCase().includes(normalizedSearch) ||
        row.user.email.toLowerCase().includes(normalizedSearch) ||
        String(row.user.studentIdNumber || "").includes(normalizedSearch)
      );
    });
  }, [rowItems, searchTerm, statusFilter]);

  useEffect(() => {
    if (!focusRow) {
      restoredFocus.current = "";
      return;
    }
    if (loading || !payload || restoredFocus.current === focusRow) return;
    const rows = Array.from(
      tableRef.current?.querySelectorAll<HTMLTableRowElement>("tr[data-roster-key]") ?? [],
    );
    const target =
      rows.find((row) => row.dataset.rosterKey === focusRow) ??
      rows[Math.max(0, Math.min(fallbackIndex, rows.length - 1))];
    const action =
      target?.querySelector<HTMLElement>("[data-roster-action]") ??
      document.querySelector<HTMLElement>("#assignment-picker");
    if (action) {
      restoredFocus.current = focusRow;
      action.focus({ preventScroll: true });
      if (target) target.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [focusRow, fallbackIndex, loading, payload, filteredRows]);

  const selectedRowKeySet = useMemo(() => new Set(selectedRowKeys), [selectedRowKeys]);
  const selectedRows = useMemo(
    () => rowItems.filter((item) => selectedRowKeySet.has(item.rowKey)).map((item) => item.row),
    [rowItems, selectedRowKeySet],
  );

  const triage = useMemo(() => {
    return rowItems.reduce(
      (acc, item) => {
        acc.attention += item.attentionReason ? 1 : 0;
        acc.open += item.row.access.accessible && item.row.access.availabilityState === "open" ? 1 : 0;
        acc.closingSoon += item.closingSoon ? 1 : 0;
        return acc;
      },
      { attention: 0, open: 0, closingSoon: 0 },
    );
  }, [rowItems]);

  const openAccessEditor = (row: AdminHomeworkUserRow) => {
    setAccessEditor({
      row,
      availableFrom: homeworkDateTimeInput(row.access.effectiveAvailableFrom || row.access.globalAvailableFrom),
      availableUntil: homeworkDateTimeInput(row.access.effectiveAvailableUntil || row.access.globalAvailableUntil),
    });
    setError(null);
    setSuccess(null);
  };

  const saveAccessOverride = async () => {
    if (!accessEditor || !selectedSet) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await fetchJson("/api/admin/homework-management/access", {
        method: "PUT",
        body: JSON.stringify({
          homeworkSetId: selectedSet.id,
          userEmail: accessEditor.row.user.email,
          availableFrom: normalizeHomeworkDateTime(accessEditor.availableFrom),
          availableUntil: normalizeHomeworkDateTime(accessEditor.availableUntil),
        }),
      });
      setSuccess("חלון הזמנים האישי נשמר.");
      setAccessEditor(null);
      await loadManagementData(selectedSet.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "שמירת חלון הזמנים נכשלה.");
    } finally {
      setSaving(false);
    }
  };

  const clearAccessOverride = async (row: AdminHomeworkUserRow) => {
    if (!selectedSet) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await fetchJson(
        `/api/admin/homework-management/access?homeworkSetId=${encodeURIComponent(selectedSet.id)}&userEmail=${encodeURIComponent(row.user.email)}`,
        { method: "DELETE" },
      );
      setSuccess("הפתיחה האישית נמחקה.");
      await loadManagementData(selectedSet.id);
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : "מחיקת הפתיחה האישית נכשלה.");
    } finally {
      setSaving(false);
    }
  };

  const applyBulkWindow = async () => {
    if (!selectedSet || selectedRows.length === 0 || !bulkFrom || !bulkUntil) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await Promise.all(selectedRows.map((row) => fetchJson("/api/admin/homework-management/access", {
        method: "PUT",
        body: JSON.stringify({
          homeworkSetId: selectedSet.id,
          userEmail: row.user.email,
          availableFrom: normalizeHomeworkDateTime(bulkFrom),
          availableUntil: normalizeHomeworkDateTime(bulkUntil),
        }),
      })));
      setSuccess(`עודכנו ${selectedRows.length} סטודנטים.`);
      setBulkFrom("");
      setBulkUntil("");
      await loadManagementData(selectedSet.id);
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : "עדכון מרובה נכשל.");
    } finally {
      setSaving(false);
    }
  };

  const openSubmission = async (row: AdminHomeworkUserRow) => {
    if (!selectedSet) return;
    setSubmissionDialog({ row, loading: true, error: null, payload: null });
    try {
      const data = await fetchJson<AdminHomeworkSubmissionPayload>(
        `/api/admin/homework-management/submission?setId=${encodeURIComponent(selectedSet.id)}&studentId=${encodeURIComponent(row.user.email)}`,
      );
      setSubmissionDialog({ row, loading: false, error: null, payload: data });
    } catch (dialogError) {
      setSubmissionDialog({
        row,
        loading: false,
        error: dialogError instanceof Error ? dialogError.message : "טעינת ההגשה נכשלה.",
        payload: null,
      });
    }
  };

  const reopenSubmission = async () => {
    if (!submissionDialog || !selectedSet) return;
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/admin/homework-management/submission-actions", {
        method: "POST",
        body: JSON.stringify({
          action: "reopen",
          homeworkSetId: selectedSet.id,
          studentId: submissionDialog.row.user.email,
        }),
      });
      setSuccess("ההגשה נפתחה מחדש ונשמר עותק ארכיון.");
      setSubmissionDialog(null);
      await loadManagementData(selectedSet.id);
    } catch (reopenError) {
      setError(reopenError instanceof Error ? reopenError.message : "פתיחה מחדש נכשלה.");
    } finally {
      setSaving(false);
    }
  };

  const returnParams = new URLSearchParams(query.toString());
  returnParams.set("mode", "students");
  returnParams.set("view", statusFilter);
  if (selectedSetId) returnParams.set("setId", selectedSetId);
  const returnTo = "/admin/homework?" + returnParams.toString();
  const builderLink = (section: string, submissionId?: string, rowKey?: string, rowIndex = 0) => {
    const destination = new URL(returnTo, "https://michael.local");
    if (rowKey) {
      destination.searchParams.set("focusRow", rowKey);
      destination.searchParams.set("rowIndex", String(rowIndex));
    }
    const params = new URLSearchParams(section === "grade" ? academicPeriodQuery : "");
    params.set("returnTo", destination.pathname + destination.search);
    if (submissionId) params.set("submissionId", submissionId);
    return `/homework/builder/${encodeURIComponent(selectedSetId)}/${section}?${params}`;
  };
  const filters: Array<[StatusFilter, string, number]> = [
    ["all", "כולם", rows.length],
    ["submitted", "לבדיקה", payload?.summary.submitted || 0],
    ["in_progress", "טיוטות", payload?.summary.inProgress || 0],
    ["none", "ללא הגשה", payload?.summary.noSubmission || 0],
    ["graded", "נבדקו", payload?.summary.graded || 0],
  ];
  const additional: Array<[StatusFilter, string, number]> = [
    [
      "awaiting_review",
      "ממתינות לבדיקה",
      rows.filter((row) => row.submission.status === "submitted" && !row.submission.hasGradingDraft).length,
    ],
    ["review_draft", "טיוטות בדיקה", rows.filter((row) => row.submission.hasGradingDraft).length],
    ["attention", "דורשים טיפול", triage.attention],
    ["blocked", "סגור לגישה", payload?.summary.blockedByClosedWindow || 0],
    [
      "blocked_drafts",
      "טיוטות שנסגרו להגשה",
      rows.filter(
        (row) => row.submission.status === "in_progress" && row.access.availabilityState === "closed",
      ).length,
    ],
    ["override", "חלון אישי", payload?.summary.overrides || 0],
    ["open", "פתוח להגשה", triage.open],
    ["closing_soon", "נסגר בקרוב", triage.closingSoon],
  ];
  const activeAdditional = additional.find(([value]) => value === statusFilter);
  const saveDeadline = async () => {
    if (!selectedSet || !deadlineFrom || !deadlineUntil) return;
    if (new Date(deadlineFrom) >= new Date(deadlineUntil)) {
      setError("מועד הסגירה חייב להיות אחרי מועד הפתיחה.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/homework/" + encodeURIComponent(selectedSet.id), {
        method: "PUT",
        body: JSON.stringify({
          availableFrom: normalizeHomeworkDateTime(deadlineFrom),
          availableUntil: normalizeHomeworkDateTime(deadlineUntil),
        }),
      });
      setEditingWindow(false);
      setSuccess("חלון ההגשה עודכן.");
      await loadManagementData(selectedSet.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "עדכון החלון נכשל.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.management} dir="rtl" aria-label="הגשות למטלה">
      <header className={styles.assignmentHead}>
        <div>
          <label htmlFor="assignment-picker">מטלה</label>
          <select
            id="assignment-picker"
            value={selectedSetId}
            onChange={(event) => changeWorkspace({ setId: event.target.value }, true)}
          >
            {!payload?.homeworkSets.length && <option value="">בחירת מטלה</option>}
            {payload?.homeworkSets.map((set) => (
              <option key={set.id} value={set.id}>
                {set.title}
              </option>
            ))}
          </select>
        </div>
        {selectedSet && (
          <div className={styles.lifecycle}>
            <span className={styles.stateLabel} data-published={selectedSet.published}>{selectedSet.published ? "פורסמה" : "טיוטה"}</span>
            <Link
              href={builderLink(selectedSet.published ? "grade" : "publish")}
              className={styles.primaryButton}
            >
              {selectedSet.published ? <GraduationCap size={16} /> : <CheckCircle2 size={16} />}{" "}
              {selectedSet.published ? "בדיקת הגשות" : "סקירה ופרסום"}
            </Link>
            <details
              className={styles.actionMenu}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("button,a")) event.currentTarget.open = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }}
              onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
                  event.currentTarget.open = false;
              }}
            >
              <summary aria-label="פעולות למטלה">פעולות נוספות</summary>
              <div>
                <Link href={builderLink("edit")}>
                  <Pencil size={16} />
                  עריכת מטלה
                </Link>
                <Link href={builderLink("preview")}>
                  <Eye size={16} />
                  תצוגת סטודנט
                </Link>
                <Link href={builderLink("publish")}>
                  <CheckCircle2 size={16} />
                  ניהול פרסום
                </Link>
                <button
                  onClick={() => {
                    setDeadlineFrom(homeworkDateTimeInput(selectedSet.availableFrom));
                    setDeadlineUntil(homeworkDateTimeInput(selectedSet.availableUntil || selectedSet.dueAt));
                    setEditingWindow(true);
                  }}
                >
                  <CalendarClock size={16} />
                  עריכת מועד הגשה
                </button>
                <button onClick={() => void loadManagementData(selectedSetId)} disabled={loading}>
                  <RefreshCw size={16} />
                  רענון
                </button>
                <button
                  onClick={() =>
                    downloadCsv(
                      filteredRows.map((item) => item.row),
                      selectedSet.title,
                    )
                  }
                  disabled={!filteredRows.length}
                >
                  <Download size={16} />
                  ייצוא CSV
                </button>
              </div>
            </details>
          </div>
        )}
      </header>
      {editingWindow && (
        <form
          className={styles.deadlineEditor}
          onSubmit={(event) => {
            event.preventDefault();
            void saveDeadline();
          }}
        >
          <label>
            פתיחת המטלה
            <input
              type="datetime-local"
              required
              value={deadlineFrom}
              onChange={(e) => setDeadlineFrom(e.target.value)}
            />
          </label>
          <label>
            סגירת המטלה
            <input
              type="datetime-local"
              required
              value={deadlineUntil}
              onChange={(e) => setDeadlineUntil(e.target.value)}
            />
          </label>
          <button className={styles.primaryButton} disabled={saving}>
            שמירת מועדים
          </button>
          <button type="button" className={styles.secondaryButton} onClick={() => setEditingWindow(false)}>
            ביטול
          </button>
        </form>
      )}
      <div className={styles.filterLine}>
        <div className={styles.filterChips} aria-label="מצב ההגשה">
          {filters.map(([value, label, count]) => (
            <button
              type="button"
              key={value}
              aria-pressed={statusFilter === value}
              onClick={() => changeWorkspace({ view: value })}
            >
              {label}
              <b>{count}</b>
            </button>
          ))}
        </div>
        <label className={styles.compactSearch}>
          <Search size={16} />
          <input
            value={searchTerm}
            onChange={(event) => changeWorkspace({ q: event.target.value })}
            aria-label="חיפוש סטודנט"
            placeholder="חיפוש סטודנט"
          />
        </label>
        <label className={styles.advanced}>
          <Filter size={16} />
          <select
            aria-label="מסננים נוספים"
            value={activeAdditional ? statusFilter : ""}
            onChange={(e) => changeWorkspace({ view: e.target.value || "all" })}
          >
            <option value="">עוד מסננים</option>
            {additional.map(([value, label, count]) => (
              <option key={value} value={value}>
                {label} ({count})
              </option>
            ))}
          </select>
        </label>
      </div>
      {searchTerm && <span role="status">{filteredRows.length} תוצאות</span>}
      {selectedRows.length > 0 ? (
        <div className={styles.bulkBar}>
          <div className={styles.bulkMeta}>
            <strong>{selectedRows.length} נבחרו</strong>
            <span>החלת חלון אישי רק על הסטודנטים המסומנים</span>
          </div>
          <input
            type="datetime-local"
            value={bulkFrom}
            onChange={(event) => setBulkFrom(event.target.value)}
            aria-label="תחילת חלון אישי"
          />
          <input
            type="datetime-local"
            value={bulkUntil}
            onChange={(event) => setBulkUntil(event.target.value)}
            aria-label="סיום חלון אישי"
          />
          <button
            type="button"
            className={styles.primaryButton}
            disabled={saving || selectedRows.length === 0 || !bulkFrom || !bulkUntil}
            onClick={applyBulkWindow}
          >
            החל חלון אישי
          </button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className={styles.errorBanner}>
          {error}
        </div>
      ) : null}
      {success ? (
        <div role="status" className={styles.successBanner}>
          {success}
        </div>
      ) : null}
      {loading ? <div className={styles.loadingState}>טוען נתוני מטלות...</div> : null}

      {!loading && !error && !selectedSet && (
        <p role="status">
          בחרו מטלה קיימת או <Link href="/homework/builder/create">צרו מטלה חדשה</Link>.
        </p>
      )}
      {!loading && !error && selectedSet ? (
        <div className={styles.tableWrap}>
          <table ref={tableRef} className={styles.table}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={
                      filteredRows.length > 0 &&
                      filteredRows.every((item) => selectedRowKeySet.has(item.rowKey))
                    }
                    onChange={(event) => {
                      if (event.target.checked) {
                        setSelectedRowKeys((current) =>
                          Array.from(new Set([...current, ...filteredRows.map((item) => item.rowKey)])),
                        );
                      } else {
                        const visible = new Set(filteredRows.map((item) => item.rowKey));
                        setSelectedRowKeys((current) => current.filter((rowKey) => !visible.has(rowKey)));
                      }
                    }}
                    aria-label="בחר את כל השורות המסוננות"
                  />
                </th>
                <th>סטודנט</th>
                <th>מצב</th>
                <th>ציון</th>
                <th>פעולה</th>
                <th>פרטים</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map(({ row, rowKey, attentionReason, closingSoon }, rowIndex) => {
                const nextAction = getNextAction(row);
                return (
                  <tr
                    key={rowKey}
                    data-roster-key={rowKey}
                    data-attention={attentionReason ? "true" : "false"}
                  >
                    <td className={styles.selectionCell} data-label="בחירה">
                      <input
                        type="checkbox"
                        checked={selectedRowKeySet.has(rowKey)}
                        onChange={(event) => {
                          setSelectedRowKeys((current) =>
                            event.target.checked
                              ? Array.from(new Set([...current, rowKey]))
                              : current.filter((currentKey) => currentKey !== rowKey),
                          );
                        }}
                        aria-label={`בחר ${row.user.name}`}
                      />
                    </td>
                    <td className={styles.studentCell} data-label="סטודנט">
                      <strong>{row.user.name}</strong>
                      <span dir="ltr">{row.user.email}</span>
                      {row.user.studentIdNumber ? <small>ת.ז {row.user.studentIdNumber}</small> : null}
                    </td>
                    <td className={styles.stateCell} data-label="מצב">
                      <span className={styles.statusBadge} data-status={row.submission.status}>
                        {STATUS_LABELS[row.submission.status] || row.submission.status}
                      </span>
                      {attentionReason ? (
                        <small className={styles.attentionReason}>{attentionReason}</small>
                      ) : null}
                    </td>
                    <td className={styles.scoreCell} data-label="ציון">
                      {typeof row.submission.overallScore === "number" ? row.submission.overallScore : "—"}
                    </td>
                    <td className={styles.nextCell} data-label="פעולה">
                      {row.submission.id && ["submitted", "graded"].includes(row.submission.status) ? (
                        <Link
                          data-roster-action
                          href={builderLink("grade", row.submission.id, rowKey, rowIndex)}
                          className={styles.actionLink}
                        >
                          {row.submission.status === "graded" ? "הצגת בדיקה" : "בדיקת הגשה"}
                        </Link>
                      ) : (
                        <button
                          data-roster-action
                          type="button"
                          className={styles.actionLink}
                          onClick={() =>
                            nextAction.tone === "danger" || row.submission.status === "none"
                              ? openAccessEditor(row)
                              : openSubmission(row)
                          }
                        >
                          {row.submission.status === "none" ? "חלון הגשה" : nextAction.label}
                        </button>
                      )}
                    </td>
                    <td className={styles.detailsCell} data-label="פרטים">
                      <details>
                        <summary>פרטים</summary>
                        <div className={styles.rowDetails}>
                          <span>
                            {STATUS_LABELS[row.access.availabilityState]} ·{" "}
                            {row.access.hasOverride ? "חלון אישי" : "חלון המטלה"}
                          </span>
                          <span>
                            {formatDateTime(row.access.effectiveAvailableFrom)} –{" "}
                            {formatDateTime(row.access.effectiveAvailableUntil)}
                          </span>
                          <span>
                            התקדמות {row.submission.answeredCount}/{row.submission.totalQuestions}
                          </span>
                          {row.submission.submittedAt && (
                            <span>הוגש {formatDateTime(row.submission.submittedAt)}</span>
                          )}
                          {closingSoon && <span>נסגר בקרוב</span>}
                          <button type="button" onClick={() => openAccessEditor(row)}>
                            עריכת חלון אישי
                          </button>
                          <button type="button" onClick={() => openSubmission(row)}>
                            פרטי ההגשה ופתיחה מחדש
                          </button>
                          {row.access.hasOverride && (
                            <button type="button" onClick={() => clearAccessOverride(row)} disabled={saving}>
                              מחיקת חלון אישי
                            </button>
                          )}
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className={styles.emptyTable}>
                    אין משתמשים שתואמים לסינון.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {accessEditor ? (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true">
          <div className={styles.modal}>
            <div className={styles.modalHeader}>
              <h3>חלון אישי עבור {accessEditor.row.user.name}</h3>
              <button type="button" onClick={() => setAccessEditor(null)} aria-label="סגור">
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.windowCompare}>
                <div>
                  <span>חלון גלובלי</span>
                  <strong>
                    {formatDateTime(accessEditor.row.access.globalAvailableFrom)} -{" "}
                    {formatDateTime(accessEditor.row.access.globalAvailableUntil)}
                  </strong>
                </div>
                <div>
                  <span>מצב נוכחי</span>
                  <strong>{accessEditor.row.access.hasOverride ? "חלון אישי פעיל" : "חלון גלובלי"}</strong>
                </div>
              </div>
              <label className={styles.field}>
                <span>פתיחה</span>
                <input
                  type="datetime-local"
                  value={accessEditor.availableFrom}
                  onChange={(event) =>
                    setAccessEditor({ ...accessEditor, availableFrom: event.target.value })
                  }
                />
              </label>
              <label className={styles.field}>
                <span>סגירה</span>
                <input
                  type="datetime-local"
                  value={accessEditor.availableUntil}
                  onChange={(event) =>
                    setAccessEditor({ ...accessEditor, availableUntil: event.target.value })
                  }
                />
              </label>
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setAccessEditor(null)}>
                ביטול
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={saveAccessOverride}
                disabled={saving || !accessEditor.availableFrom || !accessEditor.availableUntil}
              >
                שמור
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {submissionDialog ? (
        <SubmissionDialog
          state={submissionDialog}
          saving={saving}
          onClose={() => setSubmissionDialog(null)}
          onReopen={reopenSubmission}
        />
      ) : null}
    </section>
  );
}

function SubmissionDialog({
  state,
  saving,
  onClose,
  onReopen,
}: {
  state: SubmissionDialogState;
  saving: boolean;
  onClose: () => void;
  onReopen: () => void;
}) {
  const submission = state.payload?.submission ?? null;
  const questions = state.payload?.questions ?? [];
  const [confirmReopen, setConfirmReopen] = useState(false);

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <div className={`${styles.modal} ${styles.submissionModal}`}>
        <div className={styles.modalHeader}>
          <div>
            <h3>הגשה של {state.row.user.name}</h3>
            <p>{state.row.user.email}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="סגור">
            <X size={18} />
          </button>
        </div>

        {state.loading ? <div className={styles.loadingState}>טוען הגשה...</div> : null}
        {state.error ? <div className={styles.errorBanner}>{state.error}</div> : null}

        {!state.loading && !state.error ? (
          <div className={styles.modalBody}>
            {!submission ? (
              <div className={styles.emptySubmission}>
                <FileText size={26} />
                <h4>אין עדיין הגשה לסטודנט הזה.</h4>
                <p>לא נוצרה טיוטה ולא נשמרו תשובות עבור המטלה הנבחרת.</p>
              </div>
            ) : (
              <>
                <div className={styles.submissionMeta}>
                  <span>{STATUS_LABELS[submission.status] || submission.status}</span>
                  <span>ניסיון {submission.attemptNumber}</span>
                  <span>ציון {typeof submission.overallScore === "number" ? submission.overallScore : "-"}</span>
                  {submission.submittedAt ? <span>הוגש {formatDateTime(submission.submittedAt)}</span> : null}
                  {submission.gradedAt ? <span>נבדק {formatDateTime(submission.gradedAt)}</span> : null}
                </div>

                {confirmReopen ? (
                  <div className={styles.reopenWarning}>
                    <ShieldAlert size={18} />
                    <div>
                      <strong>פתיחה מחדש תשמור ארכיון ותעביר את ההגשה לסטטוס בתהליך.</strong>
                      <span>{state.row.user.name} · {state.row.user.email}</span>
                    </div>
                  </div>
                ) : null}

                <div className={styles.answerList}>
                  {questions.map((question, index) => {
                    const answer = submission.answers?.[question.id];
                    const summary = answerSummary(answer);
                    return (
                      <article key={question.id} className={styles.answerCard}>
                        <header>
                          <h4>שאלה {index + 1}</h4>
                          <span>ניסיונות {summary.attempts} · ציון {summary.score}</span>
                        </header>
                        <p>{question.prompt}</p>
                        <pre>{answer?.sql || answer?.expression || "לא נשמרה תשובה."}</pre>
                        {answer?.resultPreview ? (
                          <div className={styles.previewBox}>
                            <strong>תצוגת תוצאה</strong>
                            <span>{answer.resultPreview.rows.length} שורות · {answer.resultPreview.executionMs}ms</span>
                          </div>
                        ) : null}
                        {answer?.feedback ? (
                          <div className={styles.feedbackBox}>
                            {answer.feedback.autoNotes ? <p>{answer.feedback.autoNotes}</p> : null}
                            {answer.feedback.instructorNotes ? <p>{answer.feedback.instructorNotes}</p> : null}
                          </div>
                        ) : null}
                        {summary.lastExecutedAt ? <small>הרצה אחרונה: {formatDateTime(summary.lastExecutedAt)}</small> : null}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : null}

        <div className={styles.modalActions}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>סגור</button>
          {submission && (submission.status === "submitted" || submission.status === "graded") ? (
            confirmReopen ? (
              <>
                <button type="button" className={styles.secondaryButton} onClick={() => setConfirmReopen(false)} disabled={saving}>
                  ביטול
                </button>
                <button type="button" className={styles.dangerButton} onClick={onReopen} disabled={saving}>
                  <RotateCcw size={16} />
                  אשר פתיחה מחדש
                </button>
              </>
            ) : (
              <button type="button" className={styles.dangerButton} onClick={() => setConfirmReopen(true)} disabled={saving}>
                <RotateCcw size={16} />
                פתח מחדש
              </button>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function AdminHomeworkClient() {
  const searchParams = useSearchParams();
  const requestedMode = searchParams.get("mode");
  const requestedView = searchParams.get("view");
  const mode: Mode = requestedMode === "builder" ? "builder" : "students";
  const initialFilter = requestedView === "closed" ? "blocked" : isStatusFilter(requestedView) ? requestedView : "all";

  return (
    <div className={styles.shell}>
      <div className={styles.modeTabs} role="group" aria-label="תצוגת מטלות">
        <button
          type="button"
          className={mode === "students" ? styles.activeTab : ""}
          onClick={() => changeWorkspace({mode:"students"}, true)}
          aria-pressed={mode === "students"}
        >
          <Users size={16} />
          הגשות
        </button>
        <button
          type="button"
          className={mode === "builder" ? styles.activeTab : ""}
          onClick={() => changeWorkspace({mode:"builder"}, true)}
          aria-pressed={mode === "builder"}
        >
          <FileText size={16} />
          ספריית המטלות
        </button>
        <Link href="/homework/builder/create" className={styles.createLink}>+ מטלה חדשה</Link>
      </div>

      {mode === "builder" ? <BuilderDashboardPage /> : <StudentManagementPanel statusFilter={initialFilter} />}
    </div>
  );
}
