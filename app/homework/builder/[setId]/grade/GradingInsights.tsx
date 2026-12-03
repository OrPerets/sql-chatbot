"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { listSubmissions, type GradingScope } from "@/app/homework/services/submissionService";
import { getQuestionAnalyticsStats } from "@/app/homework/services/analyticsService";
import type { Question, Submission, SubmissionSummary } from "@/app/homework/types";
import { hasAnswerText } from "@/app/homework/utils/answers";
import s from "./grade-insights.module.css";

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

function questionStats(question: Question, submissions: Submission[], answerId?: (item: Submission, id: string) => string) {
  const scores: number[] = [];
  const runs: number[] = [];
  let answered = 0;
  for (const submission of submissions) {
    if (submission.status === "in_progress") continue;
    const answer =
      submission.answers[answerId?.(submission, question.id) ?? question.id] ??
      (question.templateId ? submission.answers[question.templateId] : undefined);
    if (!answer || !hasAnswerText(answer)) continue;
    answered++;
    runs.push(answer.executionCount ?? 0);
    if (
      submission.status === "graded" &&
      typeof answer.feedback?.score === "number" &&
      Number.isFinite(answer.feedback.score)
    ) {
      scores.push(answer.feedback.score);
    }
  }
  return { scores, answered, averageRuns: average(runs) };
}

const bands = [
  { label: "<60%", end: 60 },
  { label: "60–<70%", end: 70 },
  { label: "70–<80%", end: 80 },
  { label: "80–<90%", end: 90 },
  { label: "90–<100%", end: 100 },
  { label: "100%", end: Infinity },
];

export function GradingInsights({
  setId,
  questions,
  summaries,
  scope,
  answerId,
}: {
  setId: string;
  questions: Question[];
  summaries: SubmissionSummary[];
  scope?: GradingScope;
  answerId?: (item: Submission, id: string) => string;
}) {
  const { direction, formatNumber } = useHomeworkLocale();
  const en = direction === "ltr";
  const [selectedId, setSelectedId] = useState("");
  const selected = questions.find((q) => q.id === selectedId);
  const details = useQuery({
    queryKey: ["submissions", setId, "all", ...(scope ? [scope] : [])],
    queryFn: () => listSubmissions(setId, false, scope),
  });
  const activity = useQuery({
    queryKey: ["question-analytics-stats", setId, selectedId, ...(scope ? [scope] : [])],
    queryFn: () => getQuestionAnalyticsStats({ setId, questionId: selectedId, ...(selected?.templateId && { templateId: selected.templateId }), ...scope }),
    enabled: !!selected,
  });
  const stats = questions.map((question) => questionStats(question, details.data ?? [], answerId));
  const selectedStats = selected ? stats[questions.indexOf(selected)] : undefined;
  const graded = summaries.filter((row) => row.status === "graded");
  const maximum = selected?.points ?? questions.reduce((sum, q) => sum + (q.points ?? 0), 0);
  const scores = (selectedStats?.scores ?? graded.map((row) => row.overallScore).filter(Number.isFinite))
    .slice()
    .sort((a, b) => a - b);
  const mean = average(scores);
  const deviation =
    mean === undefined
      ? undefined
      : Math.sqrt(scores.reduce((sum, n) => sum + (n - mean) ** 2, 0) / scores.length);
  const median = scores.length
    ? (scores[Math.floor((scores.length - 1) / 2)] + scores[Math.floor(scores.length / 2)]) / 2
    : undefined;
  const counts = bands.map(() => 0);
  if (maximum > 0)
    for (const score of scores) counts[bands.findIndex((band) => (100 * score) / maximum < band.end)]++;
  const largest = Math.max(1, ...counts);
  const display = (n: number | undefined) =>
    n === undefined ? "—" : formatNumber(n, { maximumFractionDigits: 2 });
  const metrics = [
    [en ? "Mean" : "ממוצע", display(mean)],
    [en ? "Median" : "חציון", display(median)],
    [
      en ? "Range" : "טווח ציונים",
      scores.length ? display(scores[0]) + "–" + display(scores[scores.length - 1]) : "—",
    ],
    [en ? "Standard deviation" : "סטיית תקן", display(deviation)],
  ];
  const activityStats = activity.data?.find((row) => row.questionId === selectedId);
  const loadingQuestionScores = Boolean(selected && !details.data);
  const detailStatus = details.isError
    ? en
      ? "Could not load answer statistics."
      : "טעינת נתוני התשובות נכשלה."
    : en
      ? "Loading answer statistics…"
      : "נתוני התשובות בטעינה…";

  return (
    <section className={s.insights} aria-label={en ? "Grade insights" : "ניתוח ציונים"}>
      <header className={s.insightsHead}>
        <div>
          <h2>{en ? "Grade insights" : "ניתוח ציונים"}</h2>
          <p>{en ? "Saved grades for this assignment" : "ציונים שנשמרו במטלה זו"}</p>
        </div>
        <label className={s.scope}>
          {en ? "Scope" : "הצגת נתונים עבור"}
          <select aria-label={en ? "Scope" : "הצגת נתונים עבור"} value={selected?.id ?? ""} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">{en ? "Entire assignment" : "המטלה כולה"}</option>
            {questions.map((q) => (
              <option value={q.id} key={q.id}>
                {q.prompt}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className={s.metricStrip}>
        {metrics.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong dir="ltr">{loadingQuestionScores ? "—" : value}</strong>
          </div>
        ))}
      </div>
      <div className={s.insightsGrid}>
        <section className={s.panel}>
          <h3>{en ? "Score distribution" : "התפלגות הציונים"}</h3>
          {loadingQuestionScores ? (
            <p role="status">{detailStatus}</p>
          ) : scores.length && maximum > 0 ? (
            <>
              <p>
                {en
                  ? `Based on ${scores.length} ${selected ? "graded answers" : "graded submissions"}. Maximum ${display(maximum)} points.`
                  : `מבוסס על ${scores.length} ${selected ? "תשובות שקיבלו ציון" : "הגשות שקיבלו ציון"}. ציון מרבי ${display(maximum)} נק׳.`}
              </p>
              <ul
                className={s.histogram}
                aria-label={en ? "Counts by percentage score" : "מספר ציונים בכל טווח באחוזים"}
              >
                {bands.map(({ label }, i) => (
                  <li key={label}>
                    <bdi>{label}</bdi>
                    <div className={s.track} aria-hidden="true">
                      <i style={{ width: `${(100 * counts[i]) / largest}%` }} />
                    </div>
                    <strong>{display(counts[i])}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              {en
                ? "A distribution will appear once scores are available."
                : "ההתפלגות תוצג לאחר שיישמרו ציונים."}
            </p>
          )}
        </section>
        <section className={s.panel}>
          <h3>
            {selected ? (en ? "Question activity" : "פעילות בשאלה") : en ? "Submission status" : "מצב ההגשות"}
          </h3>
          {selected && loadingQuestionScores ? (
            <p role="status">{detailStatus}</p>
          ) : (
            <dl className={s.activityList}>
              {(selected
                ? [
                    [en ? "Submitted answers" : "תשובות שהוגשו", display(selectedStats?.answered)],
                    [en ? "Graded answers" : "תשובות שקיבלו ציון", display(scores.length)],
                    [
                      en ? "Average SQL runs per answer" : "ממוצע הרצות לתשובה",
                      display(selectedStats?.averageRuns),
                    ],
                  ]
                : [
                    [en ? "Graded" : "קיבלו ציון", display(graded.length)],
                    [
                      en ? "Awaiting grading" : "ממתינות לבדיקה",
                      display(summaries.filter((x) => x.status === "submitted").length),
                    ],
                    [
                      en ? "In progress" : "טיוטות",
                      display(summaries.filter((x) => x.status === "in_progress").length),
                    ],
                  ]
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {selected && (
            <details className={s.activityDetails}>
              <summary>{en ? "Solution views" : "צפיות בפתרון"}</summary>
              {activity.isPending || activity.isError || !activityStats ? (
                <p>
                  {activity.isPending
                    ? en
                      ? "Loading…"
                      : "בטעינה…"
                    : en
                      ? "No activity data available."
                      : "אין נתוני פעילות זמינים."}
                </p>
              ) : (
                <dl className={s.activityList}>
                  <div>
                    <dt>{en ? "Total clicks" : "סך לחיצות"}</dt>
                    <dd>{display(activityStats.totalShowAnswerClicks)}</dd>
                  </div>
                  <div>
                    <dt>{en ? "Average clicks per record" : "ממוצע לחיצות לרשומה"}</dt>
                    <dd>{display(activityStats.averageShowAnswerClicks)}</dd>
                  </div>
                  <div>
                    <dt>{en ? "Time to first view (seconds)" : "זמן ממוצע לצפייה ראשונה (שניות)"}</dt>
                    <dd>
                      {display(
                        activityStats.averageTimeToFirstShowAnswer == null
                          ? undefined
                          : activityStats.averageTimeToFirstShowAnswer / 1000,
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            </details>
          )}
        </section>
      </div>
      <section className={s.panel}>
        <h3>{en ? "Question summary" : "סיכום לפי שאלה"}</h3>
        {!details.data ? (
          <p role="status">
            {detailStatus}{" "}
            {details.isError && (
              <button type="button" className={s.textButton} onClick={() => details.refetch()}>
                {en ? "Retry" : "ניסיון נוסף"}
              </button>
            )}
          </p>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.questionTable}>
              <thead>
                <tr>
                  <th>{en ? "Question" : "שאלה"}</th>
                  <th>{en ? "Answered" : "הוגשו"}</th>
                  <th>{en ? "Graded" : "קיבלו ציון"}</th>
                  <th>{en ? "Mean / max" : "ממוצע / מרבי"}</th>
                </tr>
              </thead>
              <tbody>
                {questions.map((q, i) => (
                  <tr key={q.id} data-selected={q.id === selectedId || undefined}>
                    <th scope="row">
                      <button type="button" className={s.textButton} onClick={() => setSelectedId(q.id)}>
                        {q.prompt}
                      </button>
                    </th>
                    <td>{display(stats[i].answered)}</td>
                    <td>{display(stats[i].scores.length)}</td>
                    <td>
                      <bdi>
                        {display(average(stats[i].scores))} / {display(q.points)}
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
