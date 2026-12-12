"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { assignmentRosterHref } from "../../components/roster-navigation";
import styles from "./preview.module.css";
import { use } from "react";
import { RunnerClient } from "@/app/homework/runner/[setId]/RunnerClient";

interface PreviewPageProps {
  params: Promise<{ setId: string }>;
}

export default function PreviewHomeworkPage({ params }: PreviewPageProps) {
  const { setId } = use(params);

  const query = useSearchParams();
  const back = assignmentRosterHref(setId, query.get("returnTo"));
  const fromPublish = query.get("from") === "publish";
  return (
    <>
      <div className={styles.previewBar} dir="rtl">
        <strong>תצוגת סטודנט</strong>
        <Link
          href={
            fromPublish ? `/homework/builder/${setId}/publish?returnTo=${encodeURIComponent(back)}` : back
          }
        >
          {fromPublish ? "חזרה לאישור פרסום" : "חזרה להגשות"}
        </Link>
      </div>
      <RunnerClient setId={setId} studentId="student-demo" />
    </>
  );
}
