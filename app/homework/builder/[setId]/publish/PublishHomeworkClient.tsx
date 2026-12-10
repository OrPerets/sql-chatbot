"use client";

import { useSearchParams } from "next/navigation";
import { assignmentRosterHref } from "../../components/roster-navigation";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Send, Eye, AlertCircle, CheckCircle, ArrowLeft } from "lucide-react";
import {
  getHomeworkSet,
  getHomeworkQuestions,
  publishHomework,
  updateHomeworkSet,
} from "@/app/homework/services/homeworkService";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { HomeworkSet } from "@/app/homework/types";
import styles from "./publish.module.css";
import { validateSavedHomework } from "@/app/homework/builder/components/wizard/validation";

interface PublishHomeworkClientProps {
  setId: string;
}

export function PublishHomeworkClient({ setId }: PublishHomeworkClientProps) {
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const back = assignmentRosterHref(setId, params.get("returnTo"));
  const [confirmed, setConfirmed] = useState(false);
  const [changing, setChanging] = useState(false);
  const { direction } = useHomeworkLocale();
  const [publishMessage, setPublishMessage] = useState<string | null>(null);

  const homeworkQuery = useQuery({
    queryKey: ["homework", setId, "builder"],
    queryFn: () => getHomeworkSet(setId, "builder"),
  });

  const questionsQuery = useQuery({
    queryKey: ["homework", setId, "questions", "builder"],
    queryFn: () => getHomeworkQuestions(setId),
  });

  const reportKey = ["assignmentPreflight", setId];
  const reportPath = `/api/homework/${encodeURIComponent(setId)}/preflight`;
  const report = useQuery({
    queryKey: reportKey,
    queryFn: async () => {
      const response = await fetch(reportPath, { cache: "no-store" });
      if (!response.ok) throw Error("טעינת הדוח נכשלה.");
      return await response.json() as { status: string; started: string; findings: string[] } | null;
    },
    refetchInterval: query => query.state.data?.status === "running" ? 1500 : false,
  });
  const preflight = useMutation({
    mutationFn: async () => {
      const response = await fetch(reportPath, { method: "POST" });
      if (!response.ok) throw Error("בדיקת המטלה נכשלה.");
      return response.json();
    },
    onSuccess: data => queryClient.setQueryData(reportKey, data),
  });

  const publishMutation = useMutation({
    mutationFn: (published: boolean) => publishHomework(setId, published),
    onSuccess: (data: HomeworkSet) => {
      setConfirmed(false);
      queryClient.setQueryData(["homework", setId, "builder"], data);
      queryClient.invalidateQueries({ queryKey: ["homework", setId] });
      queryClient.invalidateQueries({ queryKey: ["homework", setId, "builder"] });
      queryClient.invalidateQueries({ queryKey: ["homework"] });
      setPublishMessage(data.published ? "המטלה פורסמה. הגישה לפי חלון ההגשה." : "המטלה הוחזרה לטיוטה.");
      setTimeout(() => setPublishMessage(null), 5000);
    },
    onError: (error) => {
      console.error("Failed to publish homework", error);
      setPublishMessage(
        (error as { payload?: { error?: string } }).payload?.error || "הפרסום נכשל. נסו שוב.",
      );
      setTimeout(() => setPublishMessage(null), 5000);
    },
  });

  const handlePublish = () => {
    const currentPublished = homeworkQuery.data?.published ?? false;
    if (confirmed) publishMutation.mutate(!currentPublished);
  };

  if (homeworkQuery.isLoading || questionsQuery.isLoading) {
    return (
      <div className={styles.container} dir={direction}>
        <div className={styles.loadingContainer}>
          <div className={styles.loadingSpinner} />
          <p className={styles.loadingText}>טוען פרטי שיעור בית...</p>
        </div>
      </div>
    );
  }

  if (homeworkQuery.error || questionsQuery.error) {
    return (
      <div className={styles.container} dir={direction}>
        <div className={styles.errorContainer}>
          <AlertCircle size={32} />
          <h2 className={styles.errorTitle}>שגיאה בטעינת שיעור הבית</h2>
          <p className={styles.errorMessage}>לא ניתן לטעון את פרטי שיעור הבית. אנא נסה שוב מאוחר יותר.</p>
          <Link href={back} className={styles.backButton}>
            <ArrowLeft size={16} />
            חזרה לרשימה
          </Link>
        </div>
      </div>
    );
  }

  const homework = homeworkQuery.data;
  const questions = questionsQuery.data ?? [];

  if (!homework) {
    return (
      <div className={styles.container} dir={direction}>
        <div className={styles.notFoundContainer}>
          <AlertCircle size={32} />
          <h2 className={styles.notFoundTitle}>שיעור בית לא נמצא</h2>
          <p className={styles.notFoundMessage}>שיעור הבית המבוקש לא נמצא במערכת.</p>
          <Link href={back} className={styles.backButton}>
            <ArrowLeft size={16} />
            חזרה לרשימה
          </Link>
        </div>
      </div>
    );
  }

  const isPublished = homework.published;
  const validationSummary = validateSavedHomework(homework, questions);
  const hidden = homework.entryMode === "hidden";
  const canPublish = validationSummary.canPublish && !hidden;
  const blockers = hidden
    ? [...validationSummary.blockers, "המטלה מוסתרת מהסטודנטים."]
    : validationSummary.blockers;
  const editVisibility = async (operation: "archive" | "show") => {
    setChanging(true);
    try {
      const updated = await updateHomeworkSet(
        setId,
        operation === "archive" ? { visibility: "archived" } : { entryMode: "listed" },
      );
      queryClient.setQueryData(["homework", setId, "builder"], updated);
      await queryClient.invalidateQueries({ queryKey: ["homework"] });
      setPublishMessage(operation === "archive" ? "המטלה הועברה לארכיון." : "חשיפת המטלה עודכנה.");
    } catch {
      setPublishMessage("העדכון נכשל.");
    } finally {
      setChanging(false);
    }
  };

  return (
    <div className={styles.container} dir={direction}>
      <header className={styles.header}>
        <Link href={back} className={styles.backLink}>
          <ArrowLeft size={16} />
          חזרה להגשות
        </Link>
        <div className={styles.titleSection}>
          <div className={styles.titleIcon}>
            <Send size={32} />
          </div>
          <div>
            <h2 className={styles.title}>פרסום שיעור בית</h2>
            <p className={styles.subtitle}>{homework.title}</p>
          </div>
        </div>
      </header>

      {publishMessage && (
        <div
          className={`${styles.message} ${publishMutation.isSuccess ? styles.messageSuccess : styles.messageError}`}
        >
          {publishMutation.isSuccess ? <CheckCircle size={20} /> : <AlertCircle size={20} />}
          {publishMessage}
        </div>
      )}

      <div className={styles.content}>
        <section className={styles.infoSection}>
          <h3>בדיקת הפתרונות מול נתוני הדוגמה</h3>
          <button type="button" disabled={preflight.isPending || report.data?.status === "running"} onClick={() => preflight.mutate()}>
            {preflight.isPending || report.data?.status === "running" ? "בודק…" : "בדיקת המטלה"}
          </button>
          {preflight.isError && <p role="alert">{preflight.error.message}</p>}
          {report.data?.status === "failed" && <p role="alert">הבדיקה הופסקה. אפשר להריץ שוב.</p>}
          {report.isError && <p role="alert">{report.error.message}</p>}
          {report.data?.status === "complete" && <p>דוח מתאריך {new Date(report.data.started).toLocaleString("he-IL")}</p>}
          {report.data?.status === "complete" && <ul>{report.data.findings.map(item => <li key={item}>{item}</li>)}</ul>}
        </section>
        <section className={styles.infoSection}>
          <h3>מה יראו הסטודנטים?</h3>
          <div className={styles.fieldRow}>
            <div className={styles.field}>
              <label>קהל</label>
              <strong>{hidden ? "מוסתרת" : "כל הסטודנטים במערכת"}</strong>
            </div>
            <div className={styles.field}>
              <label>קורס</label>
              <span>{homework.courseId || "—"}</span>
            </div>
            <div className={styles.field}>
              <label>פתיחת ההגשה</label>
              <time>
                {new Date(homework.availableFrom || homework.createdAt).toLocaleString("he-IL", {
                  timeZone: "Asia/Jerusalem",
                })}
              </time>
            </div>
            <div className={styles.field}>
              <label>סגירת ההגשה</label>
              <time>
                {new Date(homework.availableUntil || homework.dueAt).toLocaleString("he-IL", {
                  timeZone: "Asia/Jerusalem",
                })}
              </time>
            </div>
          </div>
          {new Date(homework.availableUntil || homework.dueAt).getTime() <= Date.now() && (
            <p>מועד הסגירה עבר. כדי לאפשר הגשות חדשות, עדכנו את חלון ההגשה.</p>
          )}
          <p>השעות לפי ירושלים. חלונות אישיים שנקבעו לסטודנטים נשמרים.</p>
          <Link
            className={styles.previewButton}
            href={`/homework/builder/${setId}/preview?${new URLSearchParams({ returnTo: back, from: "publish" })}`}
          >
            <Eye size={16} />
            תצוגת סטודנט · {questions.length} שאלות
          </Link>
        </section>
        <section className={styles.infoSection}>
          <h3>{blockers.length ? "נדרשים תיקונים" : "בדיקות הפרסום הושלמו"}</h3>
          {blockers.length > 0 ? (
            <>
              <ul>
                {blockers.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
              <Link href={`/homework/builder/${setId}/edit?returnTo=${encodeURIComponent(back)}`}>
                עריכת המטלה
              </Link>
              {hidden && (
                <button disabled={changing} onClick={() => void editVisibility("show")}>
                  הצגה לסטודנטים בעת הפרסום
                </button>
              )}
            </>
          ) : (
            <p>
              <CheckCircle size={16} /> חלון הגשה, מאגר נתונים ו־{questions.length} שאלות נבדקו.
            </p>
          )}
          {validationSummary.warnings.length > 0 && (
            <details>
              <summary>הערות לבדיקה ({validationSummary.warnings.length})</summary>
              <ul>
                {validationSummary.warnings.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <section className={styles.publishSection}>
          <div className={styles.publishInfo}>
            <h3>
              {isPublished
                ? "המטלה פורסמה"
                : homework.visibility === "archived"
                  ? "המטלה בארכיון"
                  : "המטלה בטיוטה"}
            </h3>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />{" "}
              {isPublished ? "אישור הסרת הגישה למטלה" : "בדקתי את הקהל ואת חלון ההגשה"}
            </label>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.publishButton}
              onClick={handlePublish}
              disabled={!confirmed || publishMutation.isPending || changing || (!canPublish && !isPublished)}
            >
              <Send size={16} />
              {publishMutation.isPending ? "מעדכן…" : isPublished ? "החזרה לטיוטה" : "פרסום לסטודנטים"}
            </button>
            {!isPublished && homework.visibility !== "archived" && (
              <button
                className={styles.previewButton}
                disabled={changing || publishMutation.isPending}
                onClick={() => void editVisibility("archive")}
              >
                העברה לארכיון
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
