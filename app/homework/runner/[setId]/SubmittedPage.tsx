"use client";

import Link from "next/link";
import { CheckCircle } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { ReleasedFeedbackCard } from "@/app/homework/components/ReleasedFeedbackCard";
import type { ReleasedFeedback } from "@/app/homework/types";
import styles from "./submitted.module.css";

interface SubmittedPageProps {
  homeworkTitle?: string;
  submittedAt?: string;
  releasedAt?: string;
  report?: ReleasedFeedback;
  legacyScore?: number;
}

export function SubmittedPage({ homeworkTitle, submittedAt, releasedAt, report, legacyScore }: SubmittedPageProps) {
  const { direction, formatDateTime, formatNumber } = useHomeworkLocale();
  const he = direction === "rtl";
  return <main className={styles.container} dir={direction}>
    <div className={styles.content}>
      <div className={styles.iconContainer}><CheckCircle className={styles.successIcon} size={40} aria-hidden="true" /></div>
      <h1 className={styles.title}>{homeworkTitle || (he ? "המטלה שלי" : "My assignment")}</h1>
      {submittedAt && <p>{he ? "הוגש" : "Submitted"} · {formatDateTime(submittedAt)}</p>}
      {releasedAt && report ? <>
        <p>{he ? "המשוב פורסם" : "Feedback released"} · {formatDateTime(releasedAt)}</p>
        <ReleasedFeedbackCard report={report} />
      </> : legacyScore != null ? <p>{he ? "ציון קודם" : "Historical grade"} · <bdi>{formatNumber(legacyScore)}</bdi><br/>
        {he ? "מועד הפרסום לא תועד." : "The release date was not recorded."}</p>
        : <p role="status">{he ? "ההגשה התקבלה. המשוב יופיע כאן לאחר הפרסום." : "Submission received. Feedback will appear here after release."}</p>}
      <Link className={styles.backButton} href="/homework/start">{he ? "חזרה למטלות" : "Back to assignments"}</Link>
    </div>
  </main>;
}
