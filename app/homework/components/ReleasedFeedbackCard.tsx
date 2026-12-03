"use client";

import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { ReleasedFeedback } from "@/app/homework/types";
import styles from "./ReleasedFeedbackCard.module.css";

export function ReleasedFeedbackCard({ report }: { report: ReleasedFeedback }) {
  const { direction, formatNumber } = useHomeworkLocale();
  const he = direction === "rtl";
  const hasMaximum = report.questions.length > 0 && report.questions.every(row => typeof row.maxPoints === "number");
  const maximum = report.questions.reduce((total, row) => total + (row.maxPoints ?? 0), 0);
  return <section className={styles.card} dir={direction} aria-label={he ? "ציון ומשוב" : "Grade and feedback"}>
    <div className={styles.total}><strong>{he ? "ציון המטלה" : "Assignment grade"}</strong>
      <bdi>{formatNumber(report.score)}{hasMaximum && ` / ${formatNumber(maximum)}`}</bdi>
    </div>
    <ol>{report.questions.map((row, index) => <li key={row.id}>
      <div><strong dir="auto">{row.prompt || (he ? `תשובה ${index + 1}` : `Answer ${index + 1}`)}</strong>
        <bdi>{formatNumber(row.score)}{typeof row.maxPoints === "number" && ` / ${formatNumber(row.maxPoints)}`}</bdi></div>
      {row.note && <p dir="auto">{row.note}</p>}
    </li>)}</ol>
  </section>;
}
