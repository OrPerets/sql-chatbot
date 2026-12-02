import type { FeedbackEntry, FeedbackScoreAdjustment, Question } from "@/app/homework/types";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { adjustedScore } from "@/lib/homework-one-adjustment";
import ui from "./grade-detail.module.css";

interface Props {
  question?: Question;
  awards?: FeedbackEntry[];
  adjustment?: FeedbackScoreAdjustment;
  currentScore: number;
}

export function GradeAwardBreakdown({ question, awards = [], adjustment, currentScore }: Props) {
  const { direction, formatNumber } = useHomeworkLocale();
  const he = direction === "rtl";
  if (!adjustment && awards.length === 0) return null;

  const criteria = question?.gradingRubric ?? [];
  const totalWeight = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  const rubricMax = adjustment?.originalMax ?? question?.points;
  const format = (value: number) => formatNumber(value, { maximumFractionDigits: 6 });
  const points = (earned: number, maximum?: number) =>
    maximum == null ? format(earned) : `${format(earned)} / ${format(maximum)}`;
  const policyScore = adjustment && adjustedScore(adjustment);
  const overridden = adjustment && currentScore !== policyScore;
  return (
    <details className={ui.disclosure} open={Boolean(adjustment && (adjustment.deduction > 0 || overridden))}>
      <summary>{adjustment
        ? (he ? "מחוון וחישוב הציון המשוקלל" : "Rubric and weighted score")
        : (he ? "ניקוד שמור לפי המחוון" : "Saved rubric awards")}</summary>
      <div className={ui.disclosureBody}><dl className={ui.rubric}>
        {adjustment && <div>
          <dt>{he ? "ציון המחוון המקורי" : "Original rubric score"}</dt>
          <dd dir="ltr">{points(adjustment.originalScore, adjustment.originalMax)}</dd>
        </div>}
        {awards.map(award => {
          const criterion = criteria.find(item => item.id === award.criterionId);
          const maximum = criterion && rubricMax != null && totalWeight > 0
            ? rubricMax * criterion.weight / totalWeight : undefined;
          return <div key={award.criterionId}>
            <dt dir="auto">{criterion?.description || criterion?.label || award.criterionId}</dt>
            <dd dir="ltr">{points(award.earned, maximum)}</dd>
          </div>;
        })}
        {adjustment && <>
          <div><dt>{he ? "ציון לאחר שקלול, לפני הפחתה" : "Weighted score before deduction"}</dt>
            <dd dir="ltr">{points(adjustment.weightedScore, adjustment.maxPoints)}</dd></div>
          {adjustment.deduction > 0 && <div><dt>{he ? "הפחתה על תשובה חלקית" : "Partial-credit deduction"}</dt>
            <dd dir="ltr">−{format(adjustment.deduction)}</dd></div>}
          <div><dt>{he ? "ציון לפי מדיניות השקלול" : "Award under the weighting policy"}</dt>
            <dd dir="ltr">{points(policyScore, adjustment.maxPoints)}</dd></div>
          {overridden && <div><dt>{he ? "ציון לאחר עריכת המרצה" : "Award after instructor edit"}</dt>
            <dd dir="ltr">{points(currentScore, question?.points ?? adjustment.maxPoints)}</dd></div>}
        </>}
      </dl></div>
    </details>
  );
}
