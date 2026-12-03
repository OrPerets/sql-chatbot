"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useOptionalAdminShell } from "@/app/components/admin/AdminShell";
import { assignmentRosterHref } from "./components/roster-navigation";
import { Plus, Edit3, Eye, GraduationCap, CheckCircle, Clock, AlertCircle, Archive, Send, Copy, ExternalLink, CalendarRange, Users } from "lucide-react";
import { useHomeworkSets } from "@/app/homework/hooks/useHomeworkSets";
import type { HomeworkAvailabilityInfo, HomeworkSummary } from "@/app/homework/types";
import styles from "./dashboard.module.css";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { resolveBuilderDashboardStatus, type BuilderDashboardStatus } from "./components/wizard/validation";

type BuilderHomeworkSummary = HomeworkSummary & Partial<HomeworkAvailabilityInfo>;

const statusFilters: BuilderDashboardStatus[] = ["draft", "upcoming", "open", "closed", "archived"];

const statusIcons = {
  draft: AlertCircle,
  upcoming: Clock,
  open: CheckCircle,
  closed: Clock,
  archived: Archive,
};

const cardActions = [
  { key: "edit", icon: Edit3, isPrimary: true },
  { key: "solution", icon: Eye, isPrimary: false },
  { key: "publish", icon: Send, isPrimary: false },
  { key: "grade", icon: GraduationCap, isPrimary: false },
];

function getHomeworkTypeLabel(type: BuilderHomeworkSummary["homeworkType"]) {
  return type === "relational_algebra" ? "אלגברה יחסית" : "SQL";
}

function groupByStatus(items: BuilderHomeworkSummary[]) {
  return items.reduce<Record<BuilderDashboardStatus, BuilderHomeworkSummary[]>>(
    (acc, item) => {
      const status = resolveBuilderDashboardStatus(item);
      if (!acc[status]) {
        acc[status] = [];
      }
      acc[status]!.push(item);
      return acc;
    },
    {
      draft: [],
      upcoming: [],
      open: [],
      closed: [],
      archived: [],
    },
  );
}

export default function BuilderDashboardPage() {
  const shell = useOptionalAdminShell();
  const [activeFilter, setActiveFilter] = useState<BuilderDashboardStatus | "all">("all");
  const [copiedSetId, setCopiedSetId] = useState<string | null>(null);
  const { data, isLoading, error } = useHomeworkSets({ role: "builder", pageSize: 1000 });
  const { t, formatNumber, formatDateTime, direction } = useHomeworkLocale();

  const allItems = useMemo(() => (data?.items ?? []) as BuilderHomeworkSummary[], [data?.items]);
  const grouped = useMemo(() => groupByStatus(allItems), [allItems]);
  const filteredItems = useMemo(
    () => (activeFilter === "all" ? allItems : grouped[activeFilter] ?? []),
    [activeFilter, allItems, grouped],
  );
  const totalCount = allItems.length;
  const builderAction = (setId: string, action: string) => {
    const params = new URLSearchParams(action === "grade" ? shell?.academicPeriodQuery : undefined);
    params.set("returnTo", assignmentRosterHref(setId));
    return `/homework/builder/${encodeURIComponent(setId)}/${action}?${params}`;
  };
  const handleCopyLink = async (setId: string) => {
    const entryUrl = `${window.location.origin}/homework/start/${setId}`;
    await navigator.clipboard.writeText(entryUrl);
    setCopiedSetId(setId);
    window.setTimeout(() => {
      setCopiedSetId((current) => (current === setId ? null : current));
    }, 1800);
  };

  return (
    <div className={styles.container} dir={direction}>
      {/* Page header */}
      <header className={styles.header}>
        <div className={styles.headerText}>
          <h1>{t("builder.dashboard.title")}</h1>

        </div>
        <Link href="/homework/builder/create" className={styles.createButton}>
          <Plus size={18} />
          {t("builder.dashboard.newSet")}
        </Link>
      </header>

      <div className={styles.filterBar}>
        <button
          type="button"
          className={activeFilter === "all" ? `${styles.filterChip} ${styles.filterActive}` : styles.filterChip}
          onClick={() => setActiveFilter("all")}
          aria-pressed={activeFilter === "all"}
        >
          {t("builder.dashboard.filter.all")}
          <span className={styles.filterCount}>{formatNumber(totalCount)}</span>
        </button>
        {statusFilters.map((filter) => {
          const Icon = statusIcons[filter];
          const count = grouped[filter]?.length ?? 0;
          return (
            <button
              type="button"
              key={filter}
              className={activeFilter === filter ? `${styles.filterChip} ${styles.filterActive}` : styles.filterChip}
              onClick={() => setActiveFilter(filter)}
              aria-pressed={activeFilter === filter}
              disabled={count === 0 && !isLoading}
            >
              <Icon size={14} />
              {t(`builder.dashboard.filter.${filter}`, undefined, filter)}
              <span className={styles.filterCount}>{formatNumber(count)}</span>
            </button>
          );
        })}
      </div>

      {/* Loading / error states */}
      {isLoading && <p className={styles.loadingText}>{t("builder.dashboard.loading")}</p>}
      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} />
          {t("builder.dashboard.error")}
        </div>
      )}

      {/* Card grid */}
      <div className={styles.grid}>
        {filteredItems.map((set) => {
          const status = resolveBuilderDashboardStatus(set);
          const StatusIcon = statusIcons[status as keyof typeof statusIcons];
          return (
            <article key={set.id} className={styles.card} data-status={status}>
              {/* Card header: title + status */}
              <div className={styles.cardTop}>
                <div className={styles.cardTitleGroup}>
                  <h3 className={styles.cardTitle}>{set.title}</h3>
                  <span className={styles.cardCourse}>
                    {set.courseId} · {getHomeworkTypeLabel(set.homeworkType)}
                  </span>
                </div>
                <span className={styles.statusBadge} data-status={status}>
                  <StatusIcon size={12} />
                  {t(`builder.dashboard.filter.${status}`, undefined, status)}
                </span>
              </div>

              {/* Key metrics */}
              <div className={styles.cardMeta}>
                <div className={styles.metaCell}>
                  <dt>{t("builder.dashboard.card.questions")}</dt>
                  <dd>{formatNumber(set.draftQuestionCount)}</dd>
                </div>
                <div className={styles.metaCell}>
                  <dt>הגשות שנבדקו</dt>
                  <dd>{formatNumber(set.submissionCount)}</dd>
                </div>
                <div className={styles.metaCell}>
                  <dt>{t("builder.dashboard.card.average")}</dt>
                  <dd>{typeof set.averageScore === "number" ? `${formatNumber(set.averageScore)}%` : "—"}</dd>
                </div>
              </div>

              {/* Dates */}
              <div className={styles.cardDates}>
                <CalendarRange size={14} />
                <span>
                  {set.availableFrom
                    ? formatDateTime(set.availableFrom, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
                    : "—"}
                </span>
                <span className={styles.dateSeparator}>→</span>
                <span>
                  {set.availableUntil
                    ? formatDateTime(set.availableUntil, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
                    : "—"}
                </span>
              </div>

              <div className={styles.cardActions}>
                <Link href={set.published ? assignmentRosterHref(set.id) : `/homework/builder/${set.id}/edit`} className={`${styles.actionBtn} ${styles.actionPrimary}`}>
                  {set.published ? <Users size={16}/> : <Edit3 size={16}/>} {set.published ? "הגשות" : "המשך עריכה"}
                </Link>
                <details className={styles.otherActions}>
                  <summary>פעולות נוספות</summary>
                  <div>
                    {cardActions.map(({key, icon:Icon}) => <Link key={key} href={builderAction(set.id,key)}><Icon size={15}/>{t(`builder.dashboard.card.${key}`)}</Link>)}
                    <Link href={`/homework/builder/${set.id}/preview?returnTo=${encodeURIComponent(assignmentRosterHref(set.id))}`}><Eye size={15}/>תצוגת סטודנט</Link>
                    {set.published && <><Link href={`/homework/start/${set.id}`}><ExternalLink size={15}/>{t("builder.dashboard.card.studentLink")}</Link>
                    <button type="button" onClick={() => handleCopyLink(set.id)}><Copy size={15}/>{copiedSetId === set.id ? t("builder.dashboard.card.copied") : t("builder.dashboard.card.copy")}</button></>}
                  </div>
                </details>
              </div>
            </article>
          );
        })}
      </div>

      {/* Empty state */}
      {!isLoading && totalCount === 0 && (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>
            <Plus size={28} />
          </div>
          <h3>{t("builder.dashboard.empty.title")}</h3>
          <p>{t("builder.dashboard.empty.message")}</p>
          <Link href="/homework/builder/create" className={styles.emptyCta}>
            <Plus size={16} />
            {t("builder.dashboard.empty.cta")}
          </Link>
        </div>
      )}
    </div>
  );
}
