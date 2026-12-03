"use client";

import styles from "./Wizard.module.css";
import type { DatasetDraft, MetadataDraft, QuestionDraft, WizardStepId } from "./types";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { DraftValidationSummary } from "./validation";

interface PublishStepProps {
  metadata: MetadataDraft;
  dataset: DatasetDraft;
  questions: QuestionDraft[];
  validationSummary: DraftValidationSummary;
  onBack: (step: WizardStepId) => void;
  onPublish: () => void;
  publishDisabled: boolean;
  setId?: string;
  autoSaveState: "idle" | "saving" | "saved" | "error";
  onRefresh?: () => void;
}

const PREV_STEP: WizardStepId = "rubric";

export function PublishStep({
  metadata,
  dataset,
  questions,
  validationSummary,
  onBack,
  onPublish,
  publishDisabled,
  setId,
  autoSaveState,
  onRefresh,
}: PublishStepProps) {
  const { formatDateTime } = useHomeworkLocale();
  return (
    <div className={styles.stepContainer}>
      <section className={styles.section}>
        <h3>{metadata.title}</h3>
        <div className={styles.fieldRow}>
          <div className={styles.field}>
            <strong>{metadata.courseId}</strong>
            <span>
              {questions.length} שאלות · {questions.reduce((sum, q) => sum + (q.points || 0), 0)} נקודות
            </span>
          </div>
          <div className={styles.field}>
            <strong>חלון הגשה</strong>
            <span>
              {formatDateTime(metadata.availableFrom)} – {formatDateTime(metadata.availableUntil)}
            </span>
          </div>
        </div>
        {validationSummary.blockers.length > 0 && (
          <ul>
            {validationSummary.blockers.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
        <details>
          <summary>פרטי השאלות והמאגר</summary>
          <p>{dataset.selectedDatasetId || dataset.newDatasetName || "אין מאגר נבחר"}</p>
          <ol>
            {questions.map((q) => (
              <li key={q.id}>
                {q.prompt || "שאלה מתבנית"} · {q.points} נקודות
              </li>
            ))}
          </ol>
          {validationSummary.warnings.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
        </details>
        {autoSaveState === "error" && (
          <p role="alert">
            השמירה נכשלה.{" "}
            <button type="button" onClick={onRefresh}>
              ניסיון נוסף
            </button>
          </p>
        )}
      </section>
      <footer className={styles.actions}>
        <button type="button" className={styles.secondaryButton} onClick={() => onBack(PREV_STEP)}>
          חזרה לעריכת המחוון
        </button>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={publishDisabled || !setId}
          onClick={onPublish}
        >
          שמירה והמשך לאישור פרסום
        </button>
      </footer>
    </div>
  );
}
