"use client";

import { BookOpen, CalendarDays, Check, Database, ListChecks, Send } from "lucide-react";
import styles from "./Wizard.module.css";
import type { WizardStepId } from "./types";

interface StepperProps {
  steps: Array<{ id: WizardStepId; label: string }>;
  activeStep: WizardStepId;
  onStepClick: (id: WizardStepId) => void;
  disabledSteps?: WizardStepId[];
  autoSaveState?: "idle" | "saving" | "saved" | "error";
}

function resolveState(
  index: number,
  activeIndex: number,
  disabled: boolean,
): "active" | "completed" | "upcoming" | "disabled" {
  if (disabled) return "disabled";
  if (index === activeIndex) return "active";
  if (index < activeIndex) return "completed";
  return "upcoming";
}

export function Stepper({
  steps,
  activeStep,
  onStepClick,
  disabledSteps = [],
  autoSaveState,
}: StepperProps) {
  const icons = { metadata: CalendarDays, dataset: Database, questions: BookOpen, rubric: ListChecks, publish: Send };
  const activeIndex = steps.findIndex((s) => s.id === activeStep);

  return (
    <nav className={styles.stepper} aria-label="שלבי בניית המטלה">
      <ol className={styles.stepperTrack}>
        {steps.map((step, index) => {
          const Icon = icons[step.id];
          const disabled = disabledSteps.includes(step.id);
          const state = resolveState(index, activeIndex, disabled);

          return (
            <li key={step.id} className={styles.stepperItem}>
              {index > 0 && (
                <span
                  className={styles.stepperConnector}
                  data-filled={state === "completed" || state === "active" ? "" : undefined}
                />
              )}
              <button
                aria-label={step.label}
                type="button"
                className={styles.stepperTrigger}
                data-state={state}
                onClick={() => onStepClick(step.id)}
                disabled={disabled}
                aria-current={state === "active" ? "step" : undefined}
              >
                <span className={styles.stepperCircle} data-state={state}>
                  {state === "completed" ? (
                    <Check size={14} strokeWidth={3} />
                  ) : (
                    <Icon size={16} aria-hidden="true" />
                  )}
                </span>
                <span className={styles.stepperLabel}>{step.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {autoSaveState && autoSaveState !== "idle" && (
        <span className={styles.autoSaveIndicator} data-state={autoSaveState}>
          {autoSaveState === "saving" && "שומר..."}
          {autoSaveState === "saved" && "נשמר \u2713"}
          {autoSaveState === "error" && "שגיאת שמירה"}
        </span>
      )}
    </nav>
  );
}
