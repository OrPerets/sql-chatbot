"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { ReleasedFeedbackCard } from "@/app/homework/components/ReleasedFeedbackCard";
import { Info, X } from "lucide-react";
import { answerKeysByStudent, catalogAnswers, buildQuestionLookup, resolveQuestionFromLookup, reviewAnswerId } from "./grading-questions";
import { GradeWorkspaceHeader } from "./GradeWorkspaceHeader";
import shell from "./grade-workspace.module.css";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  getHomeworkQuestions,
  getHomeworkQuestionsForStudents,
  getHomeworkSet,
  publishHomeworkGrades,
} from "@/app/homework/services/homeworkService";
import {
  getSubmissionById,
  gradeSubmission,
  gradeSubmissions,
  type GradingScope,
  listSubmissions,
  listSubmissionSummaries,
} from "@/app/homework/services/submissionService";
import { GradingInsights } from "./GradingInsights";
import { GradingDialog, MichaelApplyDialog, MichaelPreviewDialog, GradingShortcuts, type MichaelPreviewResponse } from "./MichaelGradingDialogs";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import type { AcademicPeriod } from "@/lib/academic-period";
import type { Question, ReleasedFeedback, Submission, SubmissionSummary, SqlAnswer } from "@/app/homework/types";
import detailUi from "./grade-detail.module.css";
import dialogUi from "./grade-insights.module.css";
import { QuestionDetail, StudentDetail } from "./GradeDetailWorkspace";
import { editAnswers, editableReviewNote, prepareGradeRequest, removeSavedEdits, type GradeRequest, type AnswerEdit, type ReviewEdits } from "./grade-detail-edits";
import { remainingGradeAnswers } from "@/lib/grading-review";
import { GradingRoster } from "./GradingRoster";
import { exportHomeworkGradesToExcel } from "@/lib/excel-export";
import { getAnswerText, hasAnswerText } from "@/app/homework/utils/answers";

// Comment Bank types
interface CommentBankEntry {
  id: string;
  homeworkSetId: string;
  questionId: string;
  comment: string;
  score: number;
  maxScore: number;
  category?: string;
  usageCount: number;
}

interface GradeHomeworkClientProps {
  period?: AcademicPeriod;
  setId: string;
  initialQuestion?: string;
  initialSubmission?: string;
  returnTo?: string;
}

type ViewMode = "student" | "question";
type FilterStatus = "all" | SubmissionSummary["status"];
type SortField = "name" | "score" | "status" | "date";
type SortDirection = "asc" | "desc";

function getStudentDisplayName(summary: SubmissionSummary | undefined, fallbackStudentId: string) {
  return summary?.studentName || summary?.studentEmail || fallbackStudentId;
}

function CommentBankDropdown({
  questionId,
  comments,
  onApply,
  onSave,
  onDelete,
  isOpen,
  onToggle,
  direction,
}: {
  questionId: string;
  comments: CommentBankEntry[];
  onApply: (comment: CommentBankEntry) => void;
  onSave: () => void;
  onDelete: (commentId: string) => void;
  isOpen: boolean;
  onToggle: () => void;
  direction: "rtl" | "ltr";
}) {
  const he = direction === "rtl";
  const questionComments = comments.filter(c => c.questionId === questionId);
  return <div className={detailUi.bank}>
    <div className={detailUi.bankButtons}>
      <button type="button" className={detailUi.secondary} aria-expanded={isOpen} onClick={onToggle}>
        {he ? "בנק הערות" : "Comment bank"}{questionComments.length ? ` (${questionComments.length})` : ""}
      </button>
      <button type="button" className={detailUi.textButton} onClick={onSave}>{he ? "הוספה לבנק" : "Add to bank"}</button>
    </div>
    {isOpen && <div className={detailUi.bankMenu} dir={direction} onKeyDown={e => { if (e.key === "Escape") onToggle(); }}>
      <div className={detailUi.bankHeading}><strong>{he ? "הערות שמורות" : "Saved comments"}</strong>
        <button className={detailUi.textButton} type="button" onClick={onToggle}>{he ? "סגירה" : "Close"}</button></div>
      {questionComments.length === 0 ? <p>{he ? "אין הערות שמורות לשאלה זו." : "No saved comments for this question."}</p> :
        <ul>{questionComments.map(comment => <li key={comment.id}>
          <div className={detailUi.bankHeading}><strong dir="ltr">{comment.score}/{comment.maxScore}</strong>
            {comment.usageCount > 0 && <small>{he ? `${comment.usageCount} שימושים` : `${comment.usageCount} uses`}</small>}</div>
          <p dir="auto">{comment.comment}</p>
          <div className={detailUi.bankButtons}><button className={detailUi.secondary} type="button" onClick={() => onApply(comment)}>{he ? "החלה" : "Apply"}</button>
            <button type="button" className={detailUi.textButton} onClick={() => onDelete(comment.id)}>{he ? "מחיקה" : "Delete"}</button></div>
        </li>)}</ul>}
    </div>}
  </div>;
}

function syncGradedSubmissionsCache(
  queryClient: QueryClient,
  setId: string,
  updatedSubmissions: Submission[],
  scopeArgs: [] | [GradingScope],
) {
  if (updatedSubmissions.length === 0) return;

  const byId = new Map(updatedSubmissions.map((submission) => [submission.id, submission]));

  updatedSubmissions.forEach((submission) => {
    queryClient.setQueryData<Submission>(["grading-submission", submission.id, ...scopeArgs], submission);
  });

  queryClient.setQueryData<Submission[]>(["submissions", setId, "review", ...scopeArgs], (current) => {
    if (!current) return current;
    return current.map((submission) => byId.get(submission.id) ?? submission);
  });

  queryClient.setQueryData<SubmissionSummary[]>(["submissions", setId, "summaries", ...scopeArgs], (current) => {
    if (!current) return current;
    return current.map((summary) => {
      const updated = byId.get(summary.id);
      if (!updated) return summary;

      return {
        ...summary,
        status: updated.status,
        hasGradingDraft: Boolean(updated.gradingDraft),
        overallScore: updated.overallScore,
        gradedAt: updated.gradedAt,
        releasedAt: updated.releasedAt,
      };
    });
  });
}

export function GradeHomeworkClient({ setId, initialQuestion, initialSubmission, returnTo, period }: GradeHomeworkClientProps) {
  const scope = useMemo(() => period ? { ...period, setId } : undefined, [setId, period]);
  const scopeArgs = useMemo<[] | [GradingScope]>(() => scope ? [scope] : [], [scope]);
  const scopeQuery = scope ? new URLSearchParams({ setId, year: String(scope.year), semester: String(scope.semester) }).toString() : "";
  const queryClient = useQueryClient();
  const { t, direction } = useHomeworkLocale();
  const [gradeWorkspace, setGradeWorkspace] = useState<"review" | "insights">("review");
  const [viewMode, setViewMode] = useState<ViewMode>(initialQuestion && !initialSubmission ? "question" : "student");
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(null);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const initialSelection = useRef({ submission: initialSubmission, question: initialQuestion });
  const [releasePreview, setReleasePreview] = useState<{ report: ReleasedFeedback; recipient: string; request: GradeRequest } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [edits, setEdits] = useState<ReviewEdits>({});
  const [autoTarget, setAutoTarget] = useState<{ submissionId: string; questionId: string } | null>(null);
  const [questionAnswerId, setQuestionAnswerId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [isExporting, setIsExporting] = useState(false);
  
  // Filtering & Sorting State
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [questionSearch, setQuestionSearch] = useState("");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [showKeyboardShortcuts, setShowKeyboardShortcuts] = useState(false);
  
  // Auto-save state
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "unsaved">("idle");
  const saveLock = useRef(false);
  const pendingGradeRequests = useRef<GradeRequest[]>([]);

  // Comment Bank state
  const [showCommentBank, setShowCommentBank] = useState<string | null>(null); // questionId when showing
  const [savingComment, setSavingComment] = useState<string | null>(null); // questionId when saving

  // AI Grading state
  const [aiGradingProgress, setAIGradingProgress] = useState<{ current: number; total: number } | null>(null);
  const [showAIGradingDialog, setShowAIGradingDialog] = useState(false);
  const [aiGradingInstructions, setAIGradingInstructions] = useState("");
  
  // Test AI state
  const previewController = useRef<AbortController | null>(null);
  const [showTestAIDialog, setShowTestAIDialog] = useState(false);
  const [isTestingAI, setIsTestingAI] = useState(false);
  const [testAIResults, setTestAIResults] = useState<MichaelPreviewResponse | null>(null);
  const [selectedTestQuestionId, setSelectedTestQuestionId] = useState<string | null>(null);
  
  // Track completed submissions per question (marked as done in question view)
  const [completedSubmissions, setCompletedSubmissions] = useState<Map<string, Set<string>>>(new Map());
  const [savingSubmissionId, setSavingSubmissionId] = useState<string | null>(null);

  const homeworkQuery = useQuery({
    queryKey: ["homework", setId],
    queryFn: () => getHomeworkSet(setId, "builder"),
  });

  const questionsQuery = useQuery({
    queryKey: ["homework", setId, "grading-questions"],
    queryFn: () => getHomeworkQuestions(setId, undefined, true),
  });

  const summariesQuery = useQuery({
    queryKey: ["submissions", setId, "summaries", ...scopeArgs],
    queryFn: () => listSubmissionSummaries(setId, ...scopeArgs),
  });

  const submissionQuery = useQuery({
    queryKey: ["grading-submission", activeSubmissionId, ...scopeArgs],
    queryFn: () => (activeSubmissionId ? getSubmissionById(activeSubmissionId, true, ...scopeArgs) : Promise.resolve(undefined)),
    enabled: Boolean(activeSubmissionId),
  });

  // Fetch all submissions for per-question view
  const allSubmissionsQuery = useQuery({
    queryKey: ["submissions", setId, "review", ...scopeArgs],
    queryFn: () => listSubmissions(setId, true, ...scopeArgs),
    enabled: viewMode === "question" && summariesQuery.isSuccess,
  });

  const hasPendingGradeCorrections = allSubmissionsQuery.data?.some(item => item.status === "graded" && item.gradingDraft);
  const finalizedDetails = useQuery({
    queryKey: ["submissions", setId, "all", ...scopeArgs],
    queryFn: () => listSubmissions(setId, false, ...scopeArgs),
    enabled: gradeWorkspace === "insights" || (viewMode === "question" && Boolean(hasPendingGradeCorrections)),
  });
  const statisticsSubmissions = hasPendingGradeCorrections ? finalizedDetails.data : allSubmissionsQuery.data;

  // Comment Bank query
  const commentBankQuery = useQuery({
    queryKey: ["comment-bank", setId],
    queryFn: async () => {
      const response = await fetch(`/api/comment-bank?homeworkSetId=${setId}`);
      if (!response.ok) throw new Error("Failed to fetch comment bank");
      return response.json() as Promise<CommentBankEntry[]>;
    },
  });

  // Group comments by questionId
  const commentsByQuestion = useMemo(() => {
    const map = new Map<string, CommentBankEntry[]>();
    (commentBankQuery.data ?? []).forEach((comment) => {
      const existing = map.get(comment.questionId) ?? [];
      existing.push(comment);
      map.set(comment.questionId, existing);
    });
    return map;
  }, [commentBankQuery.data]);

  // Save comment to bank mutation
  const saveCommentMutation = useMutation({
    mutationFn: async (params: { questionId: string; comment: string; score: number; maxScore: number }) => {
      const response = await fetch("/api/comment-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeworkSetId: setId,
          questionId: params.questionId,
          comment: params.comment,
          score: params.score,
          maxScore: params.maxScore,
          createdBy: "instructor", // TODO: Get from auth context
        }),
      });
      if (!response.ok) throw new Error("Failed to save comment");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["comment-bank", setId] });
      setSavingComment(null);
      setStatusMessage("ההערה נשמרה בציון ובבנק ההערות");
    },
    onError: () => {
      setSavingComment(null);
      setStatusMessage("ההערה נשמרה בציון, אך לא נשמרה בבנק ההערות");
    },
  });

  // Use comment (increment usage count) mutation
  const useCommentMutation = useMutation({
    mutationFn: async (commentId: string) => {
      const response = await fetch("/api/comment-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "use", commentId }),
      });
      if (!response.ok) throw new Error("Failed to update usage count");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["comment-bank", setId] });
    },
  });

  // Delete comment from bank mutation
  const deleteCommentMutation = useMutation({
    mutationFn: async (commentId: string) => {
      const response = await fetch(`/api/comment-bank?commentId=${commentId}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Failed to delete comment");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["comment-bank", setId] });
      setStatusMessage("ההערה נמחקה מבנק ההערות");
    },
  });

  // Clear selected students when switching view modes
  useEffect(() => {
    setSelectedStudentIds(new Set());
  }, [viewMode, activeQuestionId]);

  const questionsById = useMemo(() => {
    const map = new Map<string, Question>();
    (questionsQuery.data ?? []).forEach((question) => map.set(question.id, question));
    return map;
  }, [questionsQuery.data]);

  // Memoize summaries to avoid dependency issues
  const summaries = useMemo(() => summariesQuery.data ?? [], [summariesQuery.data]);

  const activeSubmissionSummary = useMemo(
    () => summaries.find((summary) => summary.id === activeSubmissionId),
    [activeSubmissionId, summaries],
  );
  const activeStudentId = submissionQuery.data?.studentId ?? activeSubmissionSummary?.studentId ?? null;

  const activeAnswerIds = Object.keys(submissionQuery.data?.answers ?? {});
  const activeStudentQuestionsQuery = useQuery({
    queryKey: ["homework", setId, "grading-questions", activeStudentId, activeAnswerIds],
    queryFn: () => getHomeworkQuestions(setId, activeStudentId!, false, activeAnswerIds),
    enabled: gradeWorkspace === "review" && viewMode === "student" && Boolean(submissionQuery.data && activeStudentId),
    staleTime: 5 * 60 * 1000,
  });

  const questionRows = gradeWorkspace === "insights" ? finalizedDetails.data : allSubmissionsQuery.data;
  const savedQuestionKeys = useMemo(() => answerKeysByStudent(questionRows ?? []), [questionRows]);
  const questionViewStudentQuestionsQuery = useQuery({
    queryKey: ["homework", setId, "grading-question-map", savedQuestionKeys],
    queryFn: () => getHomeworkQuestionsForStudents(setId, Object.keys(savedQuestionKeys), savedQuestionKeys),
    enabled: (viewMode === "question" || gradeWorkspace === "insights") && Object.keys(savedQuestionKeys).length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const activeStudentQuestionLookup = useMemo(
    () => buildQuestionLookup(activeStudentQuestionsQuery.data),
    [activeStudentQuestionsQuery.data],
  );

  const questionViewStudentQuestionLookups = useMemo(() => {
    const lookups = new Map<string, Map<string, Question>>();

    Object.entries(questionViewStudentQuestionsQuery.data ?? {}).forEach(([studentId, questions]) => {
      lookups.set(studentId, buildQuestionLookup(questions));
    });

    return lookups;
  }, [questionViewStudentQuestionsQuery.data]);

  const getDisplayQuestion = useCallback((questionId: string, studentId?: string | null) => {
    const fallback = questionsById.get(questionId);

    if (studentId) {
      if (gradeWorkspace === "review" && viewMode === "student" && studentId === activeStudentId) {
        return resolveQuestionFromLookup(questionId, fallback, activeStudentQuestionLookup);
      }

      return resolveQuestionFromLookup(
        questionId,
        fallback,
        questionViewStudentQuestionLookups.get(studentId),
      );
    }

    if (viewMode === "student" && activeStudentId) {
      return resolveQuestionFromLookup(questionId, fallback, activeStudentQuestionLookup);
    }

    return fallback;
  }, [activeStudentId, activeStudentQuestionLookup, questionViewStudentQuestionLookups, questionsById, viewMode, gradeWorkspace]);

  const storedAnswerId = useCallback((item: Submission, canonicalId: string) => {
    const base = questionsById.get(canonicalId);
    return base ? reviewAnswerId(item, base, getDisplayQuestion(canonicalId, item.studentId)) ?? canonicalId : canonicalId;
  }, [questionsById, getDisplayQuestion]);

  // Filter and sort summaries
  const filteredSummaries = useMemo(() => {
    let filtered = [...summaries];
    
    if (filterStatus !== "all") {
      filtered = filtered.filter(summary => summary.status === filterStatus);
    }

    // Apply search filter - search by system ID, email, name, and ID number
    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      filtered = filtered.filter(summary => 
        summary.studentId.toLowerCase().includes(query) ||
        (summary.studentEmail && summary.studentEmail.toLowerCase().includes(query)) ||
        (summary.studentName && summary.studentName.toLowerCase().includes(query)) ||
        (summary.studentIdNumber && summary.studentIdNumber.includes(query))
      );
    }
    
    // Apply sorting
    filtered.sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case "name":
          comparison = getStudentDisplayName(a, a.studentId).localeCompare(getStudentDisplayName(b, b.studentId));
          break;
        case "score":
          if ((a.status === "graded") !== (b.status === "graded")) return a.status === "graded" ? -1 : 1;
          comparison = (a.overallScore ?? 0) - (b.overallScore ?? 0);
          break;
        case "status":
          comparison = a.status.localeCompare(b.status);
          break;
        case "date":
          comparison = new Date(a.submittedAt ?? 0).getTime() - new Date(b.submittedAt ?? 0).getTime();
          break;
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });
    
    return filtered;
  }, [summaries, filterStatus, searchQuery, sortField, sortDirection]);

  const filteredQuestions = useMemo(() => {
    const needle = questionSearch.trim().toLocaleLowerCase();
    return (questionsQuery.data ?? []).filter((question, index) =>
      [question.prompt, question.instructions, String(index + 1)].some(value => value?.toLocaleLowerCase().includes(needle)),
    );
  }, [questionsQuery.data, questionSearch]);

  const missingLinkedSubmission = Boolean(initialSubmission && summariesQuery.isSuccess && !summaries.some(item => item.id === initialSubmission));
  useEffect(() => {
    if (missingLinkedSubmission) return;
    if (viewMode === "student" && !filteredSummaries.some(item => item.id === activeSubmissionId)) {
      const linked = filteredSummaries.find(item => item.id === initialSelection.current.submission);
      if (filteredSummaries.length) initialSelection.current.submission = undefined;
      const next = linked ?? filteredSummaries.find(item => item.status === "submitted")
        ?? filteredSummaries.find(item => item.status === "graded")
        ?? filteredSummaries[0];
      setActiveSubmissionId(next?.id ?? null);
    }
    if (viewMode === "question" && !filteredQuestions.some(item => item.id === activeQuestionId)) {
      const linked = filteredQuestions.find(item => item.id === initialSelection.current.question);
      if (filteredQuestions.length) initialSelection.current.question = undefined;
      setActiveQuestionId(linked?.id ?? filteredQuestions[0]?.id ?? null);
    }
  }, [missingLinkedSubmission, viewMode, activeSubmissionId, activeQuestionId, filteredSummaries, filteredQuestions]);

  const editableQueue = useMemo(() => (allSubmissionsQuery.data ?? []).filter(item =>
    item.status !== "in_progress" && activeQuestionId && hasAnswerText(item.answers[storedAnswerId(item, activeQuestionId)]) && !completedSubmissions.get(activeQuestionId)?.has(item.id)
  ), [allSubmissionsQuery.data, activeQuestionId, completedSubmissions, storedAnswerId]);
  const focusedAnswer = editableQueue.find(item => item.id === questionAnswerId) ?? editableQueue[0];
  const selectedQueue = editableQueue.filter(item => selectedStudentIds.has(item.id));
  const bulkRequests = selectedQueue.flatMap(item => prepareGradeRequest(item, edits[item.id], storedAnswerId(item, activeQuestionId!)) ?? []);
  const gradeMutation = useMutation({
    mutationFn: async (requests: GradeRequest[]) => {
      if (requests.length === 1) return [await gradeSubmission(requests[0].submissionId, requests[0].updates, ...scopeArgs)];
      return gradeSubmissions(requests.map(({ submissionId, updates }) => ({ submissionId, updates })), ...scopeArgs);
    },
    onMutate: () => { saveLock.current = true; setAutoSaveStatus("saving"); },
    onSuccess: async (updated, requests) => {
      if (requests.some(request => request.updates.action === "finalize")) setReleasePreview(null);
      syncGradedSubmissionsCache(queryClient, setId, updated, scopeArgs);
      const savedIds = new Set(updated.map(item => item.id));
      const saved = requests.filter(request => savedIds.has(request.submissionId));
      setEdits(current => removeSavedEdits(current, saved));
      setAutoSaveStatus("saved");
      setStatusMessage(saved.length < requests.length
        ? (direction === "rtl" ? `נשמרו ${saved.length} מתוך ${requests.length} טיוטות. שאר העריכות ממתינות לבדיקה.` : `Saved ${saved.length} of ${requests.length} drafts. Review the remaining edits and retry.`)
        : requests.some(request => request.updates.action === "finalize")
          ? (direction === "rtl" ? "המשוב פורסם לסטודנט." : "Feedback released to the student.")
          : (direction === "rtl" ? "טיוטת הבדיקה נשמרה." : "Review draft saved."));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["submissions", setId, "summaries", ...scopeArgs] }),
        queryClient.invalidateQueries({ queryKey: ["submissions", setId, "review", ...scopeArgs] }),
        queryClient.invalidateQueries({ queryKey: ["submissions", setId, "all", ...scopeArgs] }),
        queryClient.invalidateQueries({ queryKey: ["analytics", setId] }),
      ]);
    },
    onError: async (error: Error & { status?: number }) => {
      if (error.status === 409) {
        setReleasePreview(null);
        setStatusMessage(direction === "rtl" ? "ההגשה השתנתה. יש לבדוק את השינויים מול הגרסה המעודכנת לפני שמירה חוזרת." : "This submission changed. Compare your edits with the refreshed review before saving again.");
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["grading-submission"] }),
          queryClient.invalidateQueries({ queryKey: ["submissions", setId, "review", ...scopeArgs] }),
        ]);
      } else {
        setStatusMessage(direction === "rtl" ? "השמירה נכשלה. השינויים עדיין זמינים לניסיון נוסף." : "The review could not be saved. Your edits are available to retry.");
      }
    },
    onSettled: () => { saveLock.current = false; pendingGradeRequests.current = []; },
  });
  const saveStateFor = (id: string | undefined, questionId?: string) => {
    const applies = gradeMutation.variables?.some(r => r.submissionId === id && (!questionId || !Object.keys(r.applied).length || r.applied[questionId]));
    if (!applies) return "idle" as const;
    if (gradeMutation.isError) return "error" as const;
    if (gradeMutation.isPending) return "saving" as const;
    return autoSaveStatus;
  };
  const persist = (requests: GradeRequest[]) => {
    if (!requests.length || saveLock.current) return;
    saveLock.current = true;
    pendingGradeRequests.current = requests;
    setAutoTarget(null);
    return gradeMutation.mutateAsync(requests);
  };
  const saveVisible = () => {
    if (viewMode === "student" && submissionQuery.data) {
      const request = prepareGradeRequest(submissionQuery.data, edits[submissionQuery.data.id]);
      if (request) void persist([request])?.catch(() => {});
    } else if (bulkRequests.length) {
      if (bulkRequests.length > 1 && !window.confirm(direction === "rtl" ? `לשמור את השינויים ב-${bulkRequests.length} ההגשות שנבחרו?` : `Save changes to the ${bulkRequests.length} selected submissions?`)) return;
      void persist(bulkRequests)?.catch(() => {});
    } else if (!selectedQueue.length && focusedAnswer) {
      const request = prepareGradeRequest(focusedAnswer, edits[focusedAnswer.id], storedAnswerId(focusedAnswer, activeQuestionId!));
      if (request) void persist([request])?.catch(() => {});
    }
  };
  const previewRelease = async () => {
    const current = submissionQuery.data;
    if (!current || saveLock.current || loadingPreview) return;
    setLoadingPreview(true);
    try {
      const pending = prepareGradeRequest(current, edits[current.id]);
      if (pending && !(await persist([pending]))?.length) return;
      const response = await fetch(`/api/submissions/by-id/${encodeURIComponent(current.id)}?releasePreview=1${scopeQuery ? "&" + scopeQuery : ""}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Preview failed");
      const preview = await response.json() as { report: ReleasedFeedback; digest: string; releaseId: string; updatedAt: string | null; attemptNumber: number; status: "submitted" | "graded" };
      setReleasePreview({ report: preview.report, recipient: getStudentDisplayName(activeSubmissionSummary, current.studentId), request: {
        submissionId: current.id, applied: {}, updates: {
          action: "finalize", feedback: {}, expectedUpdatedAt: preview.updatedAt, expectedStatus: preview.status,
          attemptNumber: preview.attemptNumber, previewDigest: preview.digest, releaseId: preview.releaseId,
        },
      } });
    } catch {
      setStatusMessage(direction === "rtl" ? "טעינת התצוגה נכשלה. יש לרענן ולנסות שוב." : "Could not load the preview. Refresh and try again.");
    } finally { setLoadingPreview(false); }
  };
  const navigate = async (change: () => void) => {
    if (saveLock.current) return;
    const drafts = Object.entries(edits).flatMap(([id, changes]) => {
      const current = queryClient.getQueryData<Submission>(["grading-submission", id, ...scopeArgs]) ?? allSubmissionsQuery.data?.find(item => item.id === id);
      return current ? prepareGradeRequest(current, changes) ?? [] : [];
    });
    if (drafts.length) {
      try {
        const saved = await persist(drafts);
        if (saved?.length !== drafts.length) return;
      } catch { return; }
    }
    change();
  };
  const navigationRef = useRef(navigate);
  navigationRef.current = navigate;
  const updateAnswers = (targets: Submission[], questionId: string, patch: Partial<AnswerEdit>, bulk = false) => {
    if (!targets.length || !questionId) return;
    setAutoTarget(!bulk && targets.length === 1 ? { submissionId: targets[0].id, questionId } : null);
    setAutoSaveStatus("unsaved");
    const pending = pendingGradeRequests.current;
    setEdits(current => targets.reduce((next, item) => {
      const id = storedAnswerId(item, questionId);
      const max = getDisplayQuestion(questionId, item.studentId)?.points ?? 100;
      return editAnswers(next, [item], id, patch, max, pending);
    }, current));
  };
  const autoSaveRef = useRef<() => void>(() => {});
  autoSaveRef.current = () => {
    if (!autoTarget || gradeWorkspace !== "review" || saveLock.current || selectedQueue.length) return;
    const target = viewMode === "student" ? submissionQuery.data : focusedAnswer;
    if (target?.id !== autoTarget.submissionId || (viewMode === "question" && activeQuestionId !== autoTarget.questionId)) return;
    const request = prepareGradeRequest(target, edits[target.id], viewMode === "student" ? undefined : storedAnswerId(target, autoTarget.questionId));
    if (request) void persist([request])?.catch(() => {});
  };
  useEffect(() => {
    if (!autoTarget) return;
    const timer = window.setTimeout(() => autoSaveRef.current(), 30000);
    return () => window.clearTimeout(timer);
  }, [autoTarget, gradeMutation.isPending]);
  const saveVisibleRef = useRef(saveVisible);
  saveVisibleRef.current = saveVisible;
  const hasUnsavedEdits = Object.keys(edits).length > 0;
  useEffect(() => {
    if (!hasUnsavedEdits) return;
    const protectEdits = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectEdits);
    return () => window.removeEventListener("beforeunload", protectEdits);
  }, [hasUnsavedEdits]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (gradeWorkspace !== "review" || showKeyboardShortcuts || showAIGradingDialog || showTestAIDialog || e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveVisibleRef.current();
        return;
      }
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input, textarea, select, dialog"))) return;

      // Arrow keys for navigation
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        if (viewMode === "student") {
          const currentIndex = filteredSummaries.findIndex(s => s.id === activeSubmissionId);
          if (currentIndex !== -1) {
            const nextIndex = e.key === "ArrowRight" 
              ? Math.min(currentIndex + 1, filteredSummaries.length - 1)
              : Math.max(currentIndex - 1, 0);
            void navigationRef.current(() => setActiveSubmissionId(filteredSummaries[nextIndex]?.id || null));
          }
        } else {
          const questions = filteredQuestions;
          const currentIndex = questions.findIndex(q => q.id === activeQuestionId);
          if (currentIndex !== -1) {
            const nextIndex = e.key === "ArrowRight"
              ? Math.min(currentIndex + 1, questions.length - 1)
              : Math.max(currentIndex - 1, 0);
            void navigationRef.current(() => setActiveQuestionId(questions[nextIndex]?.id || null));
          }
        }
        return;
      }

      // ? to show keyboard shortcuts
      if (e.key === "?") {
        setShowKeyboardShortcuts(prev => !prev);
        return;
      }

      // Escape to close shortcuts modal
      if (e.key === "Escape") {
        setShowKeyboardShortcuts(false);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [gradeWorkspace, showKeyboardShortcuts, showAIGradingDialog, showTestAIDialog, viewMode, activeSubmissionId, activeQuestionId, filteredQuestions, filteredSummaries]);

  // Compute question statistics for per-question view
  const questionStats = useMemo(() => {
    const allSubmissions = statisticsSubmissions ?? [];
    const stats = new Map<string, {
      answeredCount: number;
      averageScore: number;
      gradedCount: number;
      totalPoints: number;
    }>();

    questionsQuery.data?.forEach((question) => {
      let answeredCount = 0;
      let totalScore = 0;
      let gradedCount = 0;
      const totalPoints = question.points ?? 0;

      allSubmissions.forEach((submission) => {
        if (submission.status === "in_progress") return;
        const answer = submission.answers[storedAnswerId(submission, question.id)] as SqlAnswer | undefined;
        if (!hasAnswerText(answer)) return;
        answeredCount++;
        const score = answer?.feedback?.score;
        if (submission.status === "graded" && typeof score === "number" && Number.isFinite(score)) {
          gradedCount++;
          totalScore += score;
        }
      });

      stats.set(question.id, {
        answeredCount,
        averageScore: gradedCount > 0 ? totalScore / gradedCount : 0,
        gradedCount,
        totalPoints,
      });
    });

    return stats;
  }, [questionsQuery.data, statisticsSubmissions, storedAnswerId]);

  const publishMutation = useMutation({
    mutationFn: () => publishHomeworkGrades(setId, ...scopeArgs),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["submissions", setId, "summaries", ...scopeArgs] });
      queryClient.invalidateQueries({ queryKey: ["analytics", setId] });
      const count = result.finalizedCount ?? 0;
      setStatusMessage(direction === "rtl"
        ? `אושרו ציונים סופיים ל־${count} הגשות. ניתן לאשר בדיקות נוספות במסך ההגשה.`
        : `${count} submissions have finalized grades. Finalize other reviews from the submission view.`);
    },
    onError: () => setStatusMessage(direction === "rtl" ? "בדיקת סטטוס הציונים נכשלה." : "Could not check finalized grades."),
  });

  const submittedCount = summaries.filter(summary => summary.status === "submitted").length;
  const aiEligibleCount = summaries.filter(summary => summary.status === "submitted" && !summary.hasGradingDraft).length;
  const canPreviewGrades = summaries.some(summary => summary.status === "submitted" || summary.status === "graded");
  const aiGradingMutation = useMutation({
    mutationFn: async (additionalInstructions?: string) => {
      const current = await listSubmissionSummaries(setId, ...scopeArgs);
      const submitted = current.filter(summary => summary.status === "submitted" && !summary.hasGradingDraft);
      let saved = 0;
      let answers = 0;
      setAIGradingProgress({ current: 0, total: submitted.length });

      try {
        for (const submission of submitted) {
          const response = await fetch("/api/grading/ai-evaluate" + (scopeQuery ? "?" + scopeQuery : ""), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              homeworkSetId: setId,
              submissionIds: [submission.id],
              additionalGradingInstructions: additionalInstructions,
            }),
          });
          if (!response.ok) {
            const detail = await response.json().catch(() => ({}));
            throw new Error(detail.error || `HTTP ${response.status}`);
          }
          const data = await response.json();
          if (!data.success || data.totalSubmissions !== 1) throw new Error("לא התקבל אישור שמירה.");
          saved++;
          answers += data.totalQuestionsGraded;
          setAIGradingProgress({ current: saved, total: submitted.length });
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : "שגיאה בהערכת AI";
        throw new Error(`הבדיקה נעצרה. התקבל אישור שמירה ל־${saved} מתוך ${submitted.length} הגשות. ${detail}`);
      }
      return { saved, answers };
    },
    onSuccess: ({ saved, answers }) => {
      setStatusMessage(`נשמרו טיוטות פרטיות עבור ${saved} הגשות ו־${answers} תשובות.`);
    },
    onError: (error: Error) => setStatusMessage(error.message),
    onSettled: async () => {
      setAIGradingProgress(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["submissions", setId] }),
        queryClient.invalidateQueries({ queryKey: ["grading-submission"] }),
      ]);
    },
  });

  const testAIMutation = useMutation({
    mutationFn: async (questionId: string) => {
      const controller = new AbortController();
      previewController.current = controller;
      setIsTestingAI(true);
      setTestAIResults(null);
      const response = await fetch("/api/grading/test-ai" + (scopeQuery ? "?" + scopeQuery : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ homeworkSetId: setId, questionId, additionalGradingInstructions: aiGradingInstructions.trim() || undefined }),
      });
      if (!response.ok) throw new Error(direction === "rtl" ? "הצגת המדגם נכשלה. אפשר לנסות שוב." : "The preview failed. Please try again.");
      return response.json() as Promise<MichaelPreviewResponse>;
    },
    onSuccess: data => {
      if (!previewController.current?.signal.aborted) setTestAIResults(data);
    },
    onSettled: () => { setIsTestingAI(false); },
  });

  const closePreview = () => {
    previewController.current?.abort();
    setShowTestAIDialog(false);
    setTestAIResults(null);
    setSelectedTestQuestionId(null);
    testAIMutation.reset();
  };

  const handleExportGrades = useCallback(async () => {
    if (isExporting) return;

    try {
      setIsExporting(true);
      const questions = questionsQuery.data ?? [];
      const summaries = summariesQuery.data ?? [];

      if (questions.length === 0 || summaries.length === 0) {
        setStatusMessage("אין נתונים זמינים לייצוא");
        return;
      }

      const validSubmissions = await listSubmissions(setId, false, ...scopeArgs);
      const answerKeys = answerKeysByStudent(validSubmissions);
      const assigned = questions.some(question => question.templateId) && validSubmissions.length
        ? await getHomeworkQuestionsForStudents(setId, Object.keys(answerKeys), answerKeys) : {};
      const datePart = new Date().toISOString().split("T")[0];

      await exportHomeworkGradesToExcel({
        homeworkTitle: homeworkQuery.data?.title ?? setId,
        questions,
        submissions: validSubmissions.map(item => catalogAnswers(item, questions, assigned[item.studentId] ?? [])),
        summaries, // Include summaries with student names and ID numbers
        fileName: `${(homeworkQuery.data?.title || setId).replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")}-${datePart}.xlsx`,
      });

      setStatusMessage("קובץ הציונים נוצר בהצלחה");
    } catch (error) {
      console.error("Failed to export grades", error);
      setStatusMessage("אירעה שגיאה בעת ייצוא הציונים");
    } finally {
      setIsExporting(false);
    }
  }, [homeworkQuery.data?.title, isExporting, questionsQuery.data, setId, summariesQuery.data, scopeArgs]);

  const toggleStudentSelection = (id: string) => {
    if (!editableQueue.some(item => item.id === id)) return;
    setSelectedStudentIds(current => {
      const selected = new Set(current);
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      return selected;
    });
  };
  const toggleAllStudents = () => setSelectedStudentIds(
    selectedQueue.length === editableQueue.length ? new Set() : new Set(editableQueue.map(item => item.id))
  );
  const handleMarkAsDone = async (id: string) => {
    const item = editableQueue.find(submission => submission.id === id);
    if (!item || !activeQuestionId || saveLock.current) return;
    setSavingSubmissionId(id);
    try {
      const request = prepareGradeRequest(item, edits[id], storedAnswerId(item, activeQuestionId), true);
      if (request) await persist([request]);
      setCompletedSubmissions(current => {
        const next = new Map(current);
        next.set(activeQuestionId, new Set([...(current.get(activeQuestionId) ?? []), id]));
        return next;
      });
      setSelectedStudentIds(current => { const next = new Set(current); next.delete(id); return next; });
    } catch {
      // The mutation keeps the draft and displays the retry state.
    } finally { setSavingSubmissionId(null); }
  };
  const renderCommentBank = (questionId: string, submissionId?: string) => {
    const item = submissionId ? editableQueue.find(s => s.id === submissionId) : submissionQuery.data;
    if (!item || item.status === "in_progress") return null;
    const answerId = storedAnswerId(item, questionId);
    const key = `${questionId}-${item.id}`;
    const saveToBank = async () => {
      if (saveLock.current) return;
      const draft = edits[item.id]?.[answerId];
      const feedback = item.answers[answerId]?.feedback;
      const comment = editableReviewNote(feedback, draft, questionsById.get(questionId)?.points);
      if (!comment.trim()) { setStatusMessage(direction === "rtl" ? "אין הערה לשמירה" : "Enter a comment to save."); return; }
      try {
        const request = prepareGradeRequest(item, edits[item.id], answerId);
        if (request) await persist([request]);
        saveCommentMutation.mutate({ questionId, comment, score: draft?.score ?? feedback?.score ?? 0, maxScore: questionsById.get(questionId)?.points ?? 10 });
      } catch { /* Grade save errors are displayed by the mutation. */ }
    };
    return <CommentBankDropdown questionId={questionId} comments={commentBankQuery.data ?? []}
      onApply={entry => {
        updateAnswers([item], questionId, { score: entry.score, instructorNotes: entry.comment });
        useCommentMutation.mutate(entry.id); setShowCommentBank(null);
      }}
      onSave={() => { void saveToBank(); }} onDelete={id => deleteCommentMutation.mutate(id)}
      isOpen={showCommentBank === key} onToggle={() => setShowCommentBank(showCommentBank === key ? null : key)} direction={direction}/>;
  };
  const submission = submissionQuery.data;

  // Find next ungraded submission
  const nextUngradedId = useMemo(() => {
    const currentIndex = filteredSummaries.findIndex(s => s.id === activeSubmissionId);
    for (let i = currentIndex + 1; i < filteredSummaries.length; i++) {
      if (filteredSummaries[i].status === "submitted") {
        return filteredSummaries[i].id;
      }
    }
    // Wrap around to the beginning
    for (let i = 0; i < currentIndex; i++) {
      if (filteredSummaries[i].status === "submitted") {
        return filteredSummaries[i].id;
      }
    }
    return null;
  }, [filteredSummaries, activeSubmissionId]);

  const gradedRecords = summaries.filter(item => item.status === "graded");
  const finalScores = gradedRecords.flatMap(item => typeof item.overallScore === "number" && Number.isFinite(item.overallScore) ? [item.overallScore] : []);
  const averageScore = finalScores.length ? finalScores.reduce((sum, score) => sum + score, 0) / finalScores.length : undefined;
  const totalPoints = useMemo(
    () =>
      (questionsQuery.data ?? []).reduce((sum, question) => sum + (question.points ?? 0), 0),
    [questionsQuery.data],
  );

  if (homeworkQuery.isLoading || questionsQuery.isLoading || summariesQuery.isLoading) {
    return (
      <div className={shell.workspace} dir={direction}>
        <div className={shell.state} role="status">{t("builder.grade.loading")}</div>
      </div>
    );
  }

  const missingSet = (homeworkQuery.error as { status?: number } | null)?.status === 404;
  if (!missingSet && (homeworkQuery.isError || questionsQuery.isError || summariesQuery.isError)) {
    return <div className={shell.workspace} dir={direction}><section className={shell.state} role="alert">
      <h2>{direction === "rtl" ? "לא ניתן לטעון את מסך הבדיקה" : "The grading workspace could not load"}</h2>
      <button type="button" className={shell.retry} onClick={() => { void homeworkQuery.refetch(); void questionsQuery.refetch(); void summariesQuery.refetch(); }}>{direction === "rtl" ? "ניסיון נוסף" : "Try again"}</button>
    </section></div>;
  }
  if (missingLinkedSubmission) {
    return <div className={shell.workspace} dir={direction}><section className={shell.state} role="alert">
      <h2>{direction === "rtl" ? "ההגשה אינה ברשימה שנבחרה" : "This submission is outside the selected list"}</h2>
      <Link href={returnTo ?? "/admin"}>{direction === "rtl" ? "חזרה לרשימה" : "Back to list"}</Link>
    </section></div>;
  }
  if (!homeworkQuery.data || missingSet) {
    return (
      <div className={shell.workspace} dir={direction}>
        <div className={shell.state} role="alert">
          <h2>{t("builder.grade.notFound.title")}</h2>
          <Link href="/homework/builder">
            {t("builder.grade.notFound.back")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={shell.workspace} dir={direction}>
      <GradeWorkspaceHeader
        returnTo={returnTo}
        period={period}
        homework={homeworkQuery.data}
        hasUnsavedEdits={hasUnsavedEdits}
        activeMode={gradeWorkspace === "insights" ? "insights" : viewMode}
        onMode={mode => void navigate(() => {
          if (mode === "insights") { setGradeWorkspace("insights"); return; }
          setGradeWorkspace("review");
          setViewMode(mode);
        })}
        graded={gradedRecords.length} pending={submittedCount} aiEligible={aiEligibleCount}
        drafts={summaries.filter(item => item.status === "in_progress").length}
        average={averageScore} maxPoints={totalPoints} questions={questionsQuery.data?.length ?? 0}
        previewEnabled={!isTestingAI && canPreviewGrades && Boolean(questionsQuery.data?.length)}
        gradingBusy={aiGradingMutation.isPending} progress={aiGradingProgress}
        exporting={isExporting} publishing={publishMutation.isPending}
        onExport={handleExportGrades} onPreview={() => setShowTestAIDialog(true)}
        onGrade={() => void navigate(() => setShowAIGradingDialog(true))} onPublish={() => publishMutation.mutate()}
        onShortcuts={() => setShowKeyboardShortcuts(true)}
      />
      <div className={shell.body}>
      {statusMessage && <div className={shell.notice} role="status"><Info size={17} aria-hidden="true"/>{statusMessage}<button type="button" aria-label={direction === "rtl" ? "סגירת ההודעה" : "Dismiss message"} onClick={() => setStatusMessage(null)}><X size={16}/></button></div>}
      {gradeWorkspace === "review" && (<div className={shell.reviewLayout}>
        <GradingRoster
          view={viewMode}
          submissions={filteredSummaries}
          totalSubmissions={summaries.length}
          totalPoints={totalPoints}
          questions={filteredQuestions}
          totalQuestions={questionsQuery.data?.length ?? 0}
          questionSearch={questionSearch}
          setQuestionSearch={setQuestionSearch}
          questionStats={questionStats}
          statsReady={Boolean(statisticsSubmissions)}
          studentSearch={searchQuery}
          setStudentSearch={setSearchQuery}
          filter={filterStatus}
          setFilter={setFilterStatus}
          sortField={sortField}
          sortDirection={sortDirection}
          setSort={(field, dir) => { setSortField(field); setSortDirection(dir); }}
          activeSubmissionId={activeSubmissionId}
          selectedStudentName={activeSubmissionSummary && getStudentDisplayName(activeSubmissionSummary, activeSubmissionSummary.studentId)}
          activeQuestionId={activeQuestionId}
          nextSubmittedId={nextUngradedId}
          selectStudent={id => void navigate(() => setActiveSubmissionId(id))}
          selectQuestion={id => void navigate(() => setActiveQuestionId(id))}
        />

        <section className={detailUi.panel} aria-label={direction === "rtl" ? "בדיקת התשובות" : "Answer review"}>
          {viewMode === "student" ? (
            activeSubmissionId && submission ? <StudentDetail key={submission.id} submission={submission} summary={activeSubmissionSummary}
              order={(questionsQuery.data ?? []).map(q => reviewAnswerId(submission, q, getDisplayQuestion(q.id, submission.studentId)) ?? getDisplayQuestion(q.id, submission.studentId)?.id ?? q.id)}
              total={totalPoints} algebra={homeworkQuery.data.homeworkType === "relational_algebra"} getQuestion={getDisplayQuestion}
              draft={edits[submission.id] ?? {}} bank={renderCommentBank} saving={gradeMutation.isPending || loadingPreview} saveStatus={saveStateFor(submission.id)} onSave={saveVisible}
              initialQuestion={initialSubmission === submission.id ? initialQuestion : undefined} onFinalize={() => void previewRelease()} onNavigate={change => void navigate(change)}
              remaining={remainingGradeAnswers(submission, prepareGradeRequest(submission, edits[submission.id])?.updates.feedback)}
              onReviewAnswer={id => {
                const request = prepareGradeRequest(submission, edits[submission.id], id, true);
                if (request) void persist([request])?.catch(() => {});
              }}
              onChange={(id, patch) => updateAnswers([submission], id, patch)}/>
              : <p className={detailUi.empty}>{submissionQuery.isLoading ? t("builder.grade.loading") : t("builder.grade.empty.noSubmissions")}</p>
          ) : activeQuestionId && questionsById.has(activeQuestionId) ? (
            allSubmissionsQuery.isLoading || questionViewStudentQuestionsQuery.isLoading ? <p className={detailUi.empty}>{t("builder.grade.loading")}</p> :
            allSubmissionsQuery.isError || questionViewStudentQuestionsQuery.isError ? <button type="button" className={shell.retry} onClick={() => { void allSubmissionsQuery.refetch(); void questionViewStudentQuestionsQuery.refetch(); }}>{direction === "rtl" ? "טעינת התשובות מחדש" : "Reload answers"}</button> :
            <QuestionDetail answerId={item => storedAnswerId(item, activeQuestionId)} key={activeQuestionId} question={questionsById.get(activeQuestionId)!}
              openSubmission={id => void navigate(() => { setFilterStatus("all"); setSearchQuery(""); setActiveSubmissionId(id); setViewMode("student"); })}
              submissions={editableQueue} focusedId={focusedAnswer?.id} onFocusStudent={id => void navigate(() => setQuestionAnswerId(id))}
              summaries={new Map(summaries.map(item => [item.id, item]))} selected={new Set(selectedQueue.map(item => item.id))} toggle={toggleStudentSelection}
              toggleAll={toggleAllStudents} onBulkScore={score => updateAnswers(selectedQueue, activeQuestionId, { score }, true)}
              onBulkNotes={instructorNotes => updateAnswers(selectedQueue, activeQuestionId, { instructorNotes }, true)}
              onPreset={pct => updateAnswers(selectedQueue, activeQuestionId, { score: Math.round((questionsById.get(activeQuestionId)?.points ?? 0) * pct / 100) }, true)}
              bulkCount={bulkRequests.length} onDone={handleMarkAsDone} savingId={savingSubmissionId} algebra={homeworkQuery.data.homeworkType === "relational_algebra"}
              getQuestion={getDisplayQuestion} draft={Object.fromEntries(editableQueue.flatMap(item => {
                const edit = edits[item.id]?.[storedAnswerId(item, activeQuestionId)];
                return edit ? [[item.id, edit]] : [];
              }))}
              bank={renderCommentBank} saving={gradeMutation.isPending} saveStatus={saveStateFor(focusedAnswer?.id, focusedAnswer ? storedAnswerId(focusedAnswer, activeQuestionId) : undefined)} onSave={saveVisible}
              onChange={(id, patch) => { const item = editableQueue.find(s => s.id === id); if (item) updateAnswers([item], activeQuestionId, patch); }}/>
          ) : <p className={detailUi.empty}>{t("builder.grade.question.select")}</p>}
        </section>

      </div>)}
      {gradeWorkspace === "insights" && (
        <GradingInsights answerId={storedAnswerId} setId={setId} scope={scope} questions={questionsQuery.data ?? []} summaries={summaries} />
      )}
      {releasePreview && <GradingDialog title={direction === "rtl" ? "כך ייראה המשוב לסטודנט" : "Student feedback preview"} onClose={() => { if (!saveLock.current) setReleasePreview(null); }}>
        <div className={dialogUi.dialogBody}><p>{direction === "rtl" ? "המשוב יפורסם עבור " : "Releasing feedback to "}<bdi>{releasePreview.recipient}</bdi></p>
        <ReleasedFeedbackCard report={releasePreview.report} />
        {gradeMutation.isError && <p role="alert">{direction === "rtl" ? "הפרסום נכשל. אפשר לנסות שוב." : "Release failed. You can retry."}</p>}
        </div>
        <footer className={dialogUi.dialogFoot}>
          <button className={detailUi.secondary} disabled={gradeMutation.isPending} onClick={() => setReleasePreview(null)}>{direction === "rtl" ? "חזרה לבדיקה" : "Back to review"}</button>
          <button className={detailUi.primary} disabled={gradeMutation.isPending} onClick={() => void persist([releasePreview.request])?.catch(() => {})}>{direction === "rtl" ? "פרסום המשוב לסטודנט" : "Release feedback to student"}</button>
        </footer>
      </GradingDialog>}
      {showKeyboardShortcuts && <GradingShortcuts onClose={() => setShowKeyboardShortcuts(false)} />}
      {showAIGradingDialog && (
        <MichaelApplyDialog count={aiEligibleCount} instructions={aiGradingInstructions} onInstructions={setAIGradingInstructions}
          busy={aiGradingMutation.isPending} onClose={() => setShowAIGradingDialog(false)}
          onApply={() => {
            setShowAIGradingDialog(false);
            aiGradingMutation.mutate(aiGradingInstructions.trim() || undefined);
          }} />
      )}
      {showTestAIDialog && (
        <MichaelPreviewDialog questions={questionsQuery.data ?? []} instructions={aiGradingInstructions}
          onInstructions={setAIGradingInstructions} selectedId={selectedTestQuestionId} onSelect={setSelectedTestQuestionId}
          onRun={id => { setSelectedTestQuestionId(id); testAIMutation.mutate(id); }}
          busy={isTestingAI} results={testAIResults} error={testAIMutation.error?.message} onClose={closePreview}
          onBack={() => { setTestAIResults(null); testAIMutation.reset(); }} />
      )}
      </div>
    </div>
  );
}
