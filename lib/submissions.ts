import { Db, ObjectId } from 'mongodb';
import { connectToDatabase, COLLECTIONS } from './database';
import { generateId } from './models';
import { buildHomeworkSetIdQuery, buildHomeworkSetLookupQuery, isObjectIdString } from './homework-set-ids';
import type { 
  Submission, 
  SubmissionSummary,
  GradeReviewUpdate,
  Question,
  QuestionProgress,
  SqlExecutionRequest,
  SqlExecutionResponse,
  SaveSubmissionDraftPayload
} from '@/app/homework/types';
import type { SubmissionModel } from './models';
import { getAnswerText, hasAnswerText } from '@/app/homework/utils/answers';

import { buildReleasePreview } from './release-preview';
import { applyReviewFeedback, GradeReviewError, isGradeReviewUpdate, remainingGradeAnswers } from './grading-review';

interface SubmissionScope {
  studentIds?: string[];
  homeworkSetId?: string;
}

function buildSubmissionIdQuery(submissionId: string) {
  const conditions: any[] = [{ id: submissionId }];

  if (isObjectIdString(submissionId)) {
    conditions.unshift({ _id: new ObjectId(submissionId) });
  }

  return { $or: conditions };
}

function normalizeSubmission(submission: SubmissionModel, review = false): Submission {
  const attemptNumber = submission.attemptNumber ?? 1;
  const privateDraft = review && submission.gradingDraft?.attemptNumber === attemptNumber ? submission.gradingDraft : undefined;
  return {
    id: submission._id?.toString() || submission.id,
    homeworkSetId: submission.homeworkSetId,
    studentId: submission.studentId,
    attemptNumber,
    answers: privateDraft ? applyReviewFeedback(applyReviewFeedback(submission.answers, privateDraft.suggestions ?? {}), privateDraft.feedback) : submission.answers,
    ...(privateDraft && { gradingDraft: privateDraft }),
    overallScore: submission.overallScore,
    status: submission.status,
    submittedAt: submission.submittedAt,
    gradedAt: submission.gradedAt,
    releasedAt: submission.releasedAt,
    releasedFeedback: submission.releasedFeedback,
    createdAt: submission.createdAt,
    updatedAt: submission.updatedAt,
    studentTableData: submission.studentTableData,
    aiCommitment: submission.aiCommitment,
  };
}

function studentSubmission(record: SubmissionModel): Submission {
  const submission = normalizeSubmission(record);
  // Release contains the moderated feedback each learner can see. Keep the original
  // model evaluation and overridden score available on the instructor’s version.
  if (!submission.releasedFeedback || submission.status !== "graded") return submission;
  const published = new Map(submission.releasedFeedback.questions.map(row => [row.id, row]));
  const answers: Submission["answers"] = {};
  for (const [id, answer] of Object.entries(submission.answers)) {
    const { feedback: _gradingEvidence, ...studentAnswer } = answer;
    const row = published.get(id);
    answers[id] = row ? { ...studentAnswer, feedback: {
      questionId: id, score: row.score, instructorNotes: row.note, rubricBreakdown: [],
    } } : studentAnswer;
  }
  return { ...submission, answers };
}

function validateAnswerKey(id: string) {
  if (!id || id.startsWith("$") || id.includes(".") || ["__proto__", "prototype", "constructor"].includes(id)) {
    throw new GradeReviewError("Invalid question ID.", 400);
  }
}

function studentAnswerText(answers: Submission["answers"] = {}): Submission["answers"] {
  return Object.fromEntries(Object.entries(answers).map(([id, answer]) => {
    validateAnswerKey(id);
    if (!answer || (typeof answer.sql !== "string" && typeof answer.expression !== "string")) {
      throw new GradeReviewError("Each answer needs SQL or a relational algebra expression.", 400);
    }
    return [id, { sql: getAnswerText(answer), ...(typeof answer.expression === "string" && { expression: answer.expression }) }];
  }));
}

type ScalarSqlExecutor = (sql: string) => unknown;

function toSqlScalarLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function findMatchingParen(sql: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;

  for (let i = openIndex; i < sql.length; i += 1) {
    const char = sql[i];
    const nextChar = sql[i + 1];

    if (quote) {
      if (char === quote) {
        if (quote === "'" && nextChar === "'") {
          i += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }

    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

function splitTopLevelArgs(argsText: string): string[] {
  const args: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < argsText.length; i += 1) {
    const char = argsText[i];
    const nextChar = argsText[i + 1];

    if (quote) {
      if (char === quote) {
        if (quote === "'" && nextChar === "'") {
          i += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }

    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      args.push(argsText.slice(start, i).trim());
      start = i + 1;
    }
  }

  args.push(argsText.slice(start).trim());
  return args;
}

function unwrapScalarSubquery(arg: string): string | null {
  const trimmed = arg.trim().replace(/;\s*$/, '');
  if (!trimmed.startsWith('(')) return null;

  const closeIndex = findMatchingParen(trimmed, 0);
  if (closeIndex !== trimmed.length - 1) return null;

  const inner = trimmed.slice(1, -1).trim().replace(/;\s*$/, '');
  return /^select\b/i.test(inner) ? inner : null;
}

function firstScalarValue(result: unknown): unknown {
  if (!Array.isArray(result)) {
    return result;
  }

  if (result.length === 0) {
    return null;
  }

  const firstRow = result[0];
  if (firstRow && typeof firstRow === 'object' && !Array.isArray(firstRow)) {
    const [firstKey] = Object.keys(firstRow);
    return firstKey ? (firstRow as Record<string, unknown>)[firstKey] : null;
  }

  return firstRow;
}

export function rewriteStrcmpScalarSubqueries(sql: string, executeScalarSql: ScalarSqlExecutor): string {
  const strcmpCallRegex = /\bSTRCMP\s*\(/gi;
  let rewrittenSql = '';
  let cursor = 0;
  let madeReplacement = false;
  let match: RegExpExecArray | null;

  while ((match = strcmpCallRegex.exec(sql)) !== null) {
    const openIndex = match.index + match[0].lastIndexOf('(');
    const closeIndex = findMatchingParen(sql, openIndex);
    if (closeIndex === -1) {
      break;
    }

    const args = splitTopLevelArgs(sql.slice(openIndex + 1, closeIndex));
    if (args.length !== 2) {
      strcmpCallRegex.lastIndex = closeIndex + 1;
      continue;
    }

    let changed = false;
    const rewrittenArgs = args.map((arg) => {
      const scalarSubquery = unwrapScalarSubquery(arg);
      if (!scalarSubquery) {
        return arg;
      }

      changed = true;
      return toSqlScalarLiteral(firstScalarValue(executeScalarSql(scalarSubquery)));
    });

    if (changed) {
      rewrittenSql += sql.slice(cursor, match.index);
      rewrittenSql += `STRCMP(${rewrittenArgs.join(', ')})`;
      cursor = closeIndex + 1;
      madeReplacement = true;
    }

    strcmpCallRegex.lastIndex = closeIndex + 1;
  }

  return madeReplacement ? rewrittenSql + sql.slice(cursor) : sql;
}

interface SubmissionStudentInfo {
  email?: string;
  name?: string;
  studentIdNumber?: string;
}

function getUserDisplayName(user: any): string | undefined {
  return user.name || (user.firstName && user.lastName ? `${user.firstName} ${user.lastName}` : undefined);
}

function addUserLookupEntries(
  userMap: Map<string, SubmissionStudentInfo>,
  user: any,
  info: SubmissionStudentInfo,
) {
  const keys = [user.email, user.id, user._id?.toString()].filter(
    (key): key is string => typeof key === "string" && key.length > 0,
  );

  keys.forEach((key) => {
    userMap.set(key, info);
    if (key.includes("@")) {
      userMap.set(key.toLowerCase(), info);
    }
  });
}

/**
 * Submissions service for database operations
 */
export class SubmissionsService {
  private db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /**
   * Get submission for a specific student and homework set
   */
  async getSubmissionForStudent(homeworkSetId: string, studentId: string): Promise<Submission | null> {
    const homeworkSetQuery = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    const query: any = {
      ...homeworkSetQuery,
      studentId,
    };

    const submission = await this.db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .findOne(query);

    if (!submission) return null;

    return studentSubmission(submission);
  }

  async getCompletedSubmissionForStudent(homeworkSetId: string, studentIds: string[]): Promise<Submission | null> {
    const scope = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    const record = await this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS).findOne({
      ...scope, studentId: { $in: studentIds },
    }, { sort: { attemptNumber: -1, updatedAt: -1, _id: -1 } });
    return record && record.status !== "in_progress" ? studentSubmission(record) : null;
  }

  /**
   * Get a submission by ID
   */
  async getSubmissionById(submissionId: string, review = false, scope: SubmissionScope = {}): Promise<Submission | null> {
    const setScope = scope.homeworkSetId ? await buildHomeworkSetIdQuery(this.db, scope.homeworkSetId) : {};
    const submission = await this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS).findOne({
      ...buildSubmissionIdQuery(submissionId),
      ...setScope,
      ...(scope.studentIds && { studentId: { $in: scope.studentIds } }),
    });

    if (!submission) return null;

    return scope.studentIds ? studentSubmission(submission) : normalizeSubmission(submission, review);
  }

  /**
   * Get all submissions for a homework set in one database read.
   */
  async getSubmissionsByHomeworkSet(homeworkSetId: string, review = false, cohort?: Set<string>): Promise<Submission[]> {
    const query = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    const submissions = await this.db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .find({ ...query, ...(cohort && { _id: { $in: Array.from(cohort, id => new ObjectId(id)) } }) })
      .sort({ createdAt: 1 })
      .toArray();

    return submissions.map(submission => normalizeSubmission(submission, review));
  }

  /**
   * Get submission summaries for a homework set
   */
  async getSubmissionSummaries(homeworkSetId: string, cohort?: Set<string>): Promise<SubmissionSummary[]> {
    const query = await buildHomeworkSetIdQuery(this.db, homeworkSetId);

    const submissions = await this.db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .find({ ...query, ...(cohort && { _id: { $in: Array.from(cohort, id => new ObjectId(id)) } }) })
      .toArray();

    // Get question count for progress calculation
    const questionQuery = query;
    
    const questionCount = await this.db
      .collection(COLLECTIONS.QUESTIONS)
      .countDocuments(questionQuery);

    // Fetch user data for all students to get names, emails, and ID numbers.
    // Older submissions may store the users._id string as studentId, so include _id in the lookup.
    const studentIds = Array.from(new Set(submissions.map(s => s.studentId).filter(Boolean)));
    const studentEmailKeys = Array.from(new Set(studentIds.flatMap((studentId) => [studentId, studentId.toLowerCase()])));
    const studentObjectIds = studentIds
      .filter(isObjectIdString)
      .map((studentId) => new ObjectId(studentId));
    const userLookupConditions: any[] = [
      { email: { $in: studentEmailKeys } },
      { id: { $in: studentIds } },
    ];

    if (studentObjectIds.length > 0) {
      userLookupConditions.push({ _id: { $in: studentObjectIds } });
    }

    const users = await this.db
      .collection(COLLECTIONS.USERS)
      .find({ $or: userLookupConditions })
      .toArray();

    // Create a map of studentId -> user data
    const userMap = new Map<string, SubmissionStudentInfo>();
    users.forEach((user: any) => {
      const info = {
        email: user.email,
        name: getUserDisplayName(user),
        studentIdNumber: user.studentIdNumber,
      };
      addUserLookupEntries(userMap, user, info);
    });

    return submissions.map(submission => {
      const answered = Object.values(submission.answers).filter(
        answer => hasAnswerText(answer) || Boolean(answer?.feedback?.score)
      ).length;

      const userData = userMap.get(submission.studentId);

      return {
        id: normalizeSubmission(submission).id,
        studentId: submission.studentId,
        studentEmail: userData?.email ?? (submission.studentId.includes("@") ? submission.studentId : undefined),
        studentIdNumber: userData?.studentIdNumber,
        studentName: userData?.name,
        status: submission.status,
        overallScore: submission.overallScore,
        hasGradingDraft: submission.gradingDraft?.attemptNumber === (submission.attemptNumber ?? 1),
        submittedAt: submission.submittedAt,
        gradedAt: submission.gradedAt,
        releasedAt: submission.releasedAt,
        attemptNumber: submission.attemptNumber,
        progress: Math.min(1, Number((answered / Math.max(questionCount, 1)).toFixed(2))),
      };
    });
  }

  /**
   * Create or update a submission draft
   */
  async saveSubmissionDraft(homeworkSetId: string, payload: SaveSubmissionDraftPayload): Promise<Submission> {
    const now = new Date().toISOString();
    
    // Check if submission already exists
    const existing = await this.getSubmissionForStudent(homeworkSetId, payload.studentId);
    
    const answers = studentAnswerText(payload.answers);
    if (existing) {
      if (existing.status !== "in_progress") throw new GradeReviewError("This attempt is closed.", 409);
      const fields: Record<string, string> = { updatedAt: now };
      for (const [id, answer] of Object.entries(answers)) {
        fields[`answers.${id}.sql`] = answer.sql;
        if (answer.expression !== undefined) fields[`answers.${id}.expression`] = answer.expression;
      }
      const result = await this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS).findOneAndUpdate(
        { ...buildSubmissionIdQuery(existing.id), status: "in_progress", attemptNumber: existing.attemptNumber === 1 ? { $in: [1, null] } : existing.attemptNumber },
        { $set: fields }, { returnDocument: "after" },
      );
      if (!result) throw new GradeReviewError("This attempt has changed or closed.", 409);
      return normalizeSubmission(result);
    } else {
      // Create new submission
      const id = generateId();
      const submission: SubmissionModel = {
        id,
        homeworkSetId,
        studentId: payload.studentId,
        attemptNumber: 1,
        answers,
        overallScore: 0,
        status: "in_progress",
        createdAt: now,
        updatedAt: now,
      };

      await this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS).insertOne(submission);

      return {
        id,
        homeworkSetId,
        studentId: payload.studentId,
        attemptNumber: 1,
        answers,
        overallScore: 0,
        status: "in_progress",
        aiCommitment: undefined,
      };
    }
  }

  /**
   * Update student table data for a submission
   */
  async updateSubmissionTableData(
    homeworkSetId: string,
    studentId: string,
    tableData: Record<string, any[]>
  ): Promise<void> {
    const homeworkSetQuery = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    await this.db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .updateOne(
        { ...homeworkSetQuery, studentId },
        { $set: { studentTableData: tableData } }
      );
  }

  /**
   * Get or assign student-specific table data for Exercise 3
   * This ensures each student gets a consistent, unique subset of data
   */
  async getOrAssignStudentTableData(
    studentId: string,
    homeworkSetId: string
  ): Promise<Record<string, any[]>> {
    // Get existing submission
    const submission = await this.getSubmissionForStudent(homeworkSetId, studentId);
    
    // If submission exists and has table data, return it
    if (submission?.studentTableData && Object.keys(submission.studentTableData).length > 0) {
      console.log('✅ Using existing student table data from submission');
      return submission.studentTableData;
    }
    
    // Otherwise, generate new assignment
    console.log('📝 Generating new student-specific table data');
    const { assignStudentTableData } = await import('./student-data-assignment');
    const assignedData = assignStudentTableData(studentId, homeworkSetId);
    
    // Save to submission (create if doesn't exist)
    if (!submission) {
      await this.saveSubmissionDraft(homeworkSetId, {
        studentId,
        answers: {},
      });
    }
    
    // Update submission with assigned data
    await this.updateSubmissionTableData(homeworkSetId, studentId, assignedData);
    
    console.log('✅ Saved student-specific table data to submission');
    return assignedData;
  }

  /**
   * Submit a submission (mark as submitted)
   */
  async submitSubmission(
    homeworkSetId: string,
    studentId: string,
    aiCommitment?: Submission["aiCommitment"],
  ): Promise<Submission | null> {
    const now = new Date().toISOString();
    const homeworkSetQuery = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    
    const query: any = {
      ...homeworkSetQuery,
      studentId,
      status: "in_progress",
    };
    
    const result = await this.db
      .collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS)
      .findOneAndUpdate(
        query,
        {
          $set: {
            status: "submitted",
            submittedAt: now,
            updatedAt: now,
            aiCommitment,
          },
          $inc: {
            attemptNumber: 1
          }
        },
        { returnDocument: 'after' }
      );

    if (!result) {
      const existing = await this.getSubmissionForStudent(homeworkSetId, studentId);
      if (existing) throw new GradeReviewError("This attempt is already closed.", 409);
      return null;
    }

    return {
      id: result._id?.toString() || result.id,
      homeworkSetId: result.homeworkSetId,
      studentId: result.studentId,
      attemptNumber: result.attemptNumber,
      answers: result.answers,
      overallScore: result.overallScore,
      status: result.status,
      submittedAt: result.submittedAt,
      gradedAt: result.gradedAt,
      aiCommitment: result.aiCommitment,
    };
  }

  async saveMichaelDraftIfSubmitted(
    submission: Submission,
    answers: Submission["answers"],
    overallScore: number,
  ): Promise<boolean> {
    if (submission.status !== "submitted") return false;
    const now = new Date().toISOString();
    const saved = await this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS).updateOne(
      {
        ...buildSubmissionIdQuery(submission.id),
        homeworkSetId: submission.homeworkSetId,
        studentId: submission.studentId,
        status: "submitted",
        answers: submission.answers,
        "gradingDraft.attemptNumber": { $ne: submission.attemptNumber ?? 1 },
        attemptNumber: (submission.attemptNumber ?? 1) === 1 ? { $in: [1, null] } : submission.attemptNumber,
        ...(submission.updatedAt ? { updatedAt: submission.updatedAt } : {}),
      },
      { $set: { gradingDraft: {
        suggestedScore: overallScore,
        attemptNumber: submission.attemptNumber ?? 1,
        feedback: {},
        suggestions: Object.fromEntries(Object.entries(answers).flatMap(([id, answer]) => answer.feedback ? [[id, answer.feedback]] : [])),
      }, updatedAt: now } },
    );
    return saved.modifiedCount === 1;
  }

  /**
   * Grade a submission
   */
  async gradeSubmission(submissionId: string, updates: GradeReviewUpdate): Promise<Submission | null> {
    if (!isGradeReviewUpdate(updates)) throw new GradeReviewError("Invalid grading review.", 400);
    const collection = this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS);
    const original = await collection.findOne(buildSubmissionIdQuery(submissionId));
    if (!original) return null;
    const alreadyReleased = (record: SubmissionModel | null) => record && updates.action === "finalize" && updates.releaseId &&
      record.status === "graded" && record.lastReleaseId === updates.releaseId && (record.attemptNumber ?? 1) === updates.attemptNumber;
    if (alreadyReleased(original)) return normalizeSubmission(original);
    const conflict = () => new GradeReviewError("This submission changed. Reload and review your edits before saving.", 409);
    if (original.status !== updates.expectedStatus || (original.attemptNumber ?? 1) !== updates.attemptNumber ||
        (original.updatedAt ?? null) !== updates.expectedUpdatedAt) throw conflict();
    const feedback = { ...(original.gradingDraft?.attemptNumber === updates.attemptNumber ? original.gradingDraft.feedback : {}) };
    for (const [id, patch] of Object.entries(updates.feedback)) {
      feedback[id] = { ...feedback[id], ...patch };
    }
    const suggestions = original.gradingDraft?.attemptNumber === updates.attemptNumber ? original.gradingDraft.suggestions : undefined;
    const answers = applyReviewFeedback(applyReviewFeedback(original.answers, suggestions ?? {}), feedback);
    const finalizing = updates.action === "finalize";
    if (finalizing && (!updates.previewDigest || !updates.releaseId || Object.keys(updates.feedback).length)) {
      throw new GradeReviewError("Save the review and confirm its student preview before release.", 422);
    }
    if (finalizing && remainingGradeAnswers(normalizeSubmission(original), feedback)) {
      throw new GradeReviewError("Review every submitted answer before finalizing.", 422);
    }
    const now = new Date(Math.max(Date.now(), (Date.parse(original.updatedAt ?? "") || 0) + 1)).toISOString();
    if (finalizing) {
      for (const [id, answer] of Object.entries(answers)) {
        if (!hasAnswerText(answer) && answer.feedback) answers[id] = { ...answer, feedback: { ...answer.feedback, score: 0 } };
      }
    }
    const overallScore = Number(Object.values(answers).reduce((sum, answer) => sum + (answer.feedback?.score ?? 0), 0).toFixed(8));
    const preview = finalizing ? await buildReleasePreview({ ...normalizeSubmission(original), answers }) : undefined;
    if (preview && (preview.digest !== updates.previewDigest || preview.releaseId !== updates.releaseId)) throw conflict();
    const result = await collection.findOneAndUpdate({
      ...buildSubmissionIdQuery(submissionId), status: updates.expectedStatus,
      attemptNumber: original.attemptNumber ?? null, updatedAt: updates.expectedUpdatedAt,
    }, finalizing ? {
      $set: { answers, overallScore, status: "graded", gradedAt: now, releasedAt: now, releasedFeedback: preview!.report, lastReleaseId: updates.releaseId, updatedAt: now },
      $unset: { gradingDraft: "" },
    } : {
      $set: { gradingDraft: { attemptNumber: updates.attemptNumber, feedback, ...(suggestions && { suggestions, suggestedScore: original.gradingDraft?.suggestedScore }) }, updatedAt: now },
    }, { returnDocument: 'after' });
    if (!result) {
      if (finalizing && updates.releaseId) {
        const saved = await collection.findOne(buildSubmissionIdQuery(submissionId));
        if (saved && alreadyReleased(saved)) return normalizeSubmission(saved);
      }
      throw conflict();
    }
    if (!finalizing) return normalizeSubmission(result, true);

    // Track student performance for AI analysis (Sprint 3)
    try {
      const { trackStudentPerformance } = await import('@/lib/data-collection-hooks')
      
      // Extract performance data from submission
      const answers = result.answers || {}
      const questionIds = Object.keys(answers)
      
      for (const questionId of questionIds) {
        const answer = answers[questionId] as any
        const grade = answer.feedback?.score || 0
        const errors = this.extractErrorsFromAnswer(answer)
        const attempts = answer.executionCount || 1
        const timeSpent = this.calculateTimeSpent(answer)
        
        await trackStudentPerformance(
          result.studentId,
          result.homeworkSetId,
          questionId,
          grade,
          timeSpent,
          attempts,
          errors
        )
      }
    } catch (trackingError) {
      console.error('Error tracking student performance:', trackingError)
      // Don't fail the main operation if tracking fails
    }

    return normalizeSubmission(result);
  }

  async gradeSubmissions(updates: Array<{ submissionId: string; updates: GradeReviewUpdate }>): Promise<Submission[]> {
    const saved: Submission[] = [];
    for (const entry of updates) {
      try {
        const result = await this.gradeSubmission(entry.submissionId, entry.updates);
        if (result) saved.push(result);
      } catch (error) {
        // A stale member stays in the editor's unsaved set. Other independent drafts can still save.
        if (!(error instanceof GradeReviewError) || error.status !== 409) throw error;
      }
    }
    return saved;
  }

  /**
   * Extract errors from answer for tracking
   */
  private extractErrorsFromAnswer(answer: any): string[] {
    const errors: string[] = []
    
    if (answer.feedback?.autoNotes) {
      const notes = answer.feedback.autoNotes.toLowerCase()
      if (notes.includes('syntax error')) errors.push('syntax_error')
      if (notes.includes('logical error')) errors.push('logical_error')
      if (notes.includes('missing')) errors.push('missing_element')
      if (notes.includes('incorrect')) errors.push('incorrect_logic')
      if (notes.includes('performance')) errors.push('performance_issue')
    }
    
    return errors
  }

  /**
   * Calculate time spent on question (rough estimate)
   */
  private calculateTimeSpent(answer: any): number {
    // Simple time estimation based on execution count and complexity
    const executionCount = answer.executionCount || 1
    const sqlLength = getAnswerText(answer).length
    
    // Estimate: 2 minutes base + 1 minute per execution + 0.1 minutes per 10 characters
    return Math.round(2 + executionCount + (sqlLength / 10) * 0.1)
  }

  /**
   * Execute SQL for a submission
   */
  async executeSqlForSubmission(payload: SqlExecutionRequest): Promise<SqlExecutionResponse | null> {
    validateAnswerKey(payload.questionId);
    if (payload.preview && payload.studentId === "student-demo") {
      const { getLecturerPreviewQuestions } = await import("./student-questions");
      const questions = await getLecturerPreviewQuestions(payload.setId);
      const question = questions.find(item => item.id === payload.questionId);
      if (!question) throw new GradeReviewError("Preview question not found.", 404);
      return this.runSubmissionSql(payload, question);
    }
    const setFilter = await buildHomeworkSetIdQuery(this.db, payload.setId);
    const attempts = this.db.collection<SubmissionModel>(COLLECTIONS.SUBMISSIONS);
    const owner = {
      ...buildSubmissionIdQuery(payload.submissionId), ...setFilter, studentId: payload.studentId,
      status: "in_progress" as const, attemptNumber: payload.attemptNumber === 1 ? { $in: [1, null] } : payload.attemptNumber,
    };
    const snapshot = await attempts.findOne(owner);
    if (!snapshot) throw new GradeReviewError("This attempt is closed or missing.", 409);
    const { getRenderedQuestionsForStudent } = await import("./student-questions");
    const questions = await getRenderedQuestionsForStudent(payload.setId, payload.studentId, {
      createMissingInstances: false, answerQuestionIds: Object.keys(snapshot.answers),
    });
    const question = questions.find(item => item.id === payload.questionId) ??
      questions.find(item => item.templateId === payload.questionId);
    if (!question) throw new GradeReviewError("Question not found in this attempt.", 404);
    const result = await this.runSubmissionSql(payload, question);
    if (result) {
      const field = `answers.${payload.questionId}`;
      const previous = snapshot.answers[payload.questionId];
      const { feedback, ...resultPreview } = result;
      const now = new Date().toISOString();
      const saved = await attempts.updateOne({
        ...owner, [field]: previous ?? { $exists: false },
      }, {
        $set: {
          [field]: { ...previous, sql: payload.sql, resultPreview, feedback, lastExecutedSql: payload.sql, lastExecutedAt: now,
            executionCount: (previous?.executionCount ?? 0) + (payload.preview ? 0 : 1) },
          updatedAt: now,
        },
      });
      if (!saved.matchedCount) throw new GradeReviewError("The answer changed while the query ran. Execute it again.", 409);
    }
    return result;
  }

  private async runSubmissionSql(payload: SqlExecutionRequest, question: Question): Promise<SqlExecutionResponse | null> {
    try {
      console.log('🔵 executeSqlForSubmission called with:', {
        setId: payload.setId,
        questionId: payload.questionId,
        studentId: payload.studentId,
        sqlLength: payload.sql?.length
      });
      
      const startTime = Date.now();
      
      console.log('✅ Question found:', question.id);
      
      // Get the homework set to find the datasetId
      console.log('📚 Looking up homework set:', payload.setId);
      const homeworkSet = await this.db
        .collection(COLLECTIONS.HOMEWORK_SETS)
        .findOne(buildHomeworkSetLookupQuery(payload.setId));

      if (!homeworkSet) {
        console.error('❌ Homework set not found:', payload.setId);
        
        // Return error feedback instead of null
        return {
          columns: [],
          rows: [],
          executionMs: Date.now() - startTime,
          truncated: false,
          feedback: {
            questionId: payload.questionId,
            score: 0,
            autoNotes: `Homework set not found (ID: ${payload.setId}). Please contact your instructor.`,
            rubricBreakdown: [],
          },
        };
      }
      
      console.log('✅ Homework set found:', homeworkSet.id);
      
      // Use the question's datasetId if specified, otherwise use the set's selected dataset.
      const datasetId = question.datasetId || homeworkSet.datasetId || homeworkSet.selectedDatasetId;
      
      if (!datasetId) {
        console.warn('⚠️ No dataset specified, will use fallback sample data');
        // Don't return null - continue with sample data
      } else {
        console.log('📊 Dataset ID:', datasetId);
      }
      
      // Get the dataset (if datasetId exists)
      let dataset = null;
      if (datasetId) {
        console.log('🔍 Looking up dataset:', datasetId);
        dataset = await this.db
          .collection(COLLECTIONS.DATASETS)
          .findOne({ 
            $or: [
              { _id: new ObjectId(datasetId) },
              { id: datasetId }
            ]
          });
        
        if (dataset) {
          console.log('✅ Dataset found:', dataset.name);
        } else {
          console.warn('⚠️ Dataset not found, will use fallback');
        }
      }
      
      // If no dataset or no connectionUri, use fallback with sample data
      if (!dataset || !dataset.connectionUri) {
        console.log('📝 Using fallback mode with sample Employees table');
        dataset = {
          id: 'fallback',
          name: 'Sample Database',
          connectionUri: 'fallback://sample',
          description: 'Fallback sample database',
          tags: [],
          updatedAt: new Date().toISOString()
        };
      }
      
      // Use in-memory alasql via wrapper (alasql package default is alasql.fs.js which pulls in react-native-fs)
      const alasqlModule = await import('./alasql-server.cjs');
      const alasql = alasqlModule.default ?? alasqlModule;
      
      // Helper function to calculate date difference in days (MySQL DATEDIFF compatibility)
      const calculateDateDiff = (date1: string | Date, date2: string | Date): number => {
        const d1 = typeof date1 === 'string' ? new Date(date1) : date1;
        const d2 = typeof date2 === 'string' ? new Date(date2) : date2;
        if (isNaN(d1.getTime()) || isNaN(d2.getTime())) {
          return null as any; // Return null for invalid dates
        }
        const diffTime = d1.getTime() - d2.getTime();
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        return diffDays;
      };
      
      // Helper function for MySQL STRCMP compatibility (returns -1, 0, or 1)
      const strcmp = (str1: string | null | undefined, str2: string | null | undefined): number => {
        // Handle null/undefined
        if (str1 === null || str1 === undefined) {
          return str2 === null || str2 === undefined ? 0 : -1;
        }
        if (str2 === null || str2 === undefined) {
          return 1;
        }
        
        // Convert to strings if needed
        const s1 = String(str1);
        const s2 = String(str2);
        
        // Compare strings (MySQL STRCMP is case-sensitive)
        if (s1 < s2) return -1;
        if (s1 > s2) return 1;
        return 0;
      };
      
      // Register MySQL-compatible DATEDIFF function for alasql
      // Register it so it can be called directly from SQL queries
      // CONCAT: concatenate all arguments as strings (MySQL/SQL compatible)
      const concatFn = (...args: unknown[]) => (args || []).map(String).join('');
      if (alasql.fn) {
        alasql.fn.DATEDIFF = calculateDateDiff;
        alasql.fn.datediff = calculateDateDiff;
        alasql.fn.STRCMP = strcmp;
        alasql.fn.strcmp = strcmp;
        alasql.fn.CONCAT = concatFn;
        alasql.fn.concat = concatFn;
        console.log('✅ Registered DATEDIFF, STRCMP, and CONCAT in alasql.fn');
      }
      if (typeof (alasql as any).fn === 'object') {
        (alasql as any).fn.DATEDIFF = calculateDateDiff;
        (alasql as any).fn.datediff = calculateDateDiff;
        (alasql as any).fn.STRCMP = strcmp;
        (alasql as any).fn.strcmp = strcmp;
        (alasql as any).fn.CONCAT = concatFn;
        (alasql as any).fn.concat = concatFn;
      }
      
      // Test the function registration by trying simple queries
      try {
        const testResult = alasql("SELECT DATEDIFF('2026-01-14', '2026-01-13') AS diff");
        console.log('✅ DATEDIFF function test successful:', testResult);
      } catch (testError: any) {
        console.warn('⚠️ DATEDIFF function test failed:', testError.message);
        console.log('💡 Function registered but may need different syntax or alasql version');
      }
      
      try {
        const testStrCmpResult = alasql("SELECT STRCMP('abc', 'def') AS cmp");
        console.log('✅ STRCMP function test successful:', testStrCmpResult);
      } catch (testError: any) {
        console.warn('⚠️ STRCMP function test failed:', testError.message);
        console.log('💡 Function registered but may need different syntax or alasql version');
      }
      
      // Helper function to initialize Exercise 3 data
      const initializeExercise3Data = () => {
        // Clear any existing data
        alasql('DROP TABLE IF EXISTS Students');
        alasql('DROP TABLE IF EXISTS Courses');
        alasql('DROP TABLE IF EXISTS Lecturers');
        alasql('DROP TABLE IF EXISTS Enrollments');
        
        // Create tables and insert data
        alasql(`
          CREATE TABLE Students (
            StudentID TEXT PRIMARY KEY,
            FirstName TEXT,
            LastName TEXT,
            BirthDate TEXT,
            City TEXT,
            Email TEXT
          );
        `);
        
        alasql(`
          CREATE TABLE Courses (
            CourseID INTEGER PRIMARY KEY,
            CourseName TEXT,
            Credits INTEGER,
            Department TEXT
          );
        `);
        
        alasql(`
          CREATE TABLE Lecturers (
            LecturerID TEXT PRIMARY KEY,
            FirstName TEXT,
            LastName TEXT,
            City TEXT,
            HireDate TEXT,
            CourseID INTEGER,
            Seniority TEXT
          );
        `);
        
        alasql(`
          CREATE TABLE Enrollments (
            StudentID TEXT,
            CourseID INTEGER,
            EnrollmentDate TEXT,
            Grade INTEGER,
            PRIMARY KEY (StudentID, CourseID)
          );
        `);
        
        // Insert Students data
        alasql(`
          INSERT INTO Students VALUES
            ('87369214', 'John', 'Doe', '1999-05-15', 'Tel Aviv', 'john.doe@gmail.com'),
            ('194DEF23', 'Jane', 'Smith', '2000-07-22', 'Haifa', 'jane.smith@gmail.com'),
            ('38741562', 'Michael', 'Brown', '1998-12-01', 'Jerusalem', 'michael.brown@gmail.com'),
            ('95718234', 'Emily', 'Davis', '2001-03-14', 'Beer Sheva', 'emily.davis@gmail.com'),
            ('21394GHI', 'Daniel', 'Wilson', '1997-11-09', 'Herzliya', 'daniel.wilson@gmail.com'),
            ('48273916', 'Sarah', 'Thompson', '2002-06-18', 'Petah Tikva', 'sarah.thompson@gmail.com'),
            ('63918472', 'Robert', 'Johnson', '1999-08-21', 'Ramat Gan', 'robert.johnson@gmail.com'),
            ('75193486', 'Laura', 'Martinez', '2000-04-12', 'Netanya', 'laura.martinez@gmail.com'),
            ('28471639', 'James', 'Taylor', '2001-09-25', 'Tel Aviv', 'james.taylor@gmail.com'),
            ('56782941', 'Olivia', 'White', '2000-02-14', 'Haifa', 'olivia.white@gmail.com'),
            ('39284756', 'William', 'Harris', '1999-11-08', 'Jerusalem', 'william.harris@gmail.com'),
            ('64829173', 'Sophia', 'Martin', '2002-04-30', 'Beer Sheva', 'sophia.martin@gmail.com'),
            ('71938462', 'Benjamin', 'Garcia', '1998-07-19', 'Herzliya', 'benjamin.garcia@gmail.com'),
            ('83572914', 'Isabella', 'Rodriguez', '2001-12-03', 'Petah Tikva', 'isabella.rodriguez@gmail.com'),
            ('46281937', 'Lucas', 'Lewis', '2000-05-27', 'Ramat Gan', 'lucas.lewis@gmail.com'),
            ('92738461', 'Mia', 'Walker', '1999-10-11', 'Netanya', 'mia.walker@gmail.com'),
            ('18374629', 'Henry', 'Hall', '2002-01-22', 'Tel Aviv', 'henry.hall@gmail.com'),
            ('74938216', 'Charlotte', 'Allen', '2001-08-05', 'Haifa', 'charlotte.allen@gmail.com'),
            ('52839174', 'Alexander', 'Young', '1998-03-16', 'Jerusalem', 'alexander.young@gmail.com'),
            ('69482735', 'Amelia', 'King', '2000-06-28', 'Beer Sheva', 'amelia.king@gmail.com'),
            ('37192846', 'Mason', 'Wright', '1999-12-09', 'Herzliya', 'mason.wright@gmail.com'),
            ('85629374', 'Harper', 'Lopez', '2002-02-20', 'Petah Tikva', 'harper.lopez@gmail.com'),
            ('42918376', 'Ethan', 'Hill', '2001-09-13', 'Ramat Gan', 'ethan.hill@gmail.com'),
            ('71829463', 'Evelyn', 'Scott', '2000-04-25', 'Netanya', 'evelyn.scott@gmail.com'),
            ('56372819', 'Aiden', 'Green', '1998-11-07', 'Tel Aviv', 'aiden.green@gmail.com'),
            ('84729163', 'Abigail', 'Adams', '2001-07-19', 'Haifa', 'abigail.adams@gmail.com'),
            ('39281746', 'Noah', 'Baker', '1999-01-31', 'Jerusalem', 'noah.baker@gmail.com'),
            ('62839471', 'Elizabeth', 'Nelson', '2002-05-14', 'Beer Sheva', 'elizabeth.nelson@gmail.com'),
            ('17483926', 'Liam', 'Carter', '2000-10-26', 'Herzliya', 'liam.carter@gmail.com'),
            ('73928461', 'Sofia', 'Mitchell', '1998-08-08', 'Petah Tikva', 'sofia.mitchell@gmail.com'),
            ('48572913', 'Logan', 'Perez', '2001-03-21', 'Ramat Gan', 'logan.perez@gmail.com'),
            ('61938472', 'Avery', 'Roberts', '2000-12-04', 'Netanya', 'avery.roberts@gmail.com'),
            ('82739164', 'Jackson', 'Turner', '1999-06-17', 'Tel Aviv', 'jackson.turner@gmail.com'),
            ('39482715', 'Ella', 'Phillips', '2002-09-29', 'Haifa', 'ella.phillips@gmail.com'),
            ('72839461', 'Levi', 'Campbell', '2001-02-11', 'Jerusalem', 'levi.campbell@gmail.com'),
            ('56381947', 'Scarlett', 'Parker', '2000-08-23', 'Beer Sheva', 'scarlett.parker@gmail.com'),
            ('81937462', 'Sebastian', 'Evans', '1998-04-06', 'Herzliya', 'sebastian.evans@gmail.com'),
            ('47283916', 'Victoria', 'Edwards', '2001-11-18', 'Petah Tikva', 'victoria.edwards@gmail.com'),
            ('63829174', 'Jack', 'Collins', '2000-05-01', 'Ramat Gan', 'jack.collins@gmail.com'),
            ('72938416', 'Aria', 'Stewart', '1999-01-13', 'Netanya', 'aria.stewart@gmail.com'),
            ('38472961', 'Owen', 'Sanchez', '2002-07-25', 'Tel Aviv', 'owen.sanchez@gmail.com'),
            ('59183746', 'Grace', 'Morris', '2001-10-07', 'Haifa', 'grace.morris@gmail.com');
        `);
        
        // Insert Courses data
        alasql(`
          INSERT INTO Courses VALUES
            (101, 'Introduction to CS', 4, 'Computer Science'),
            (102, 'Organic Chemistry', 3, 'Chemistry'),
            (103, 'Modern Physics', 4, 'Chemistry'),
            (104, 'Calculus I', 3, 'Mathematics'),
            (105, 'General Biology', 5, 'Biology'),
            (106, 'Database', 4, 'Computer Science'),
            (107, 'Statistics', 3, 'Mathematics'),
            (108, 'Data Structures', 4, 'Computer Science'),
            (109, 'Algorithms', 4, 'Computer Science'),
            (110, 'Software Engineering', 5, 'Computer Science'),
            (111, 'Linear Algebra', 3, 'Mathematics'),
            (112, 'Calculus II', 3, 'Mathematics'),
            (113, 'Discrete Mathematics', 4, 'Mathematics'),
            (114, 'Inorganic Chemistry', 3, 'Chemistry'),
            (115, 'Biochemistry', 4, 'Chemistry'),
            (116, 'Cell Biology', 4, 'Biology'),
            (117, 'Genetics', 5, 'Biology'),
            (118, 'Ecology', 3, 'Biology'),
            (119, 'Probability Theory', 3, 'Mathematics'),
            (120, 'Machine Learning', 5, 'Computer Science'),
            (121, 'Web Development', 4, 'Computer Science'),
            (122, 'Operating Systems', 4, 'Computer Science');
        `);
        
        // Insert Lecturers data
        alasql(`
          INSERT INTO Lecturers VALUES
            ('ABC95716', 'Alice', 'Johnson', 'Tel Aviv', '2010-08-15', 101, '14'),
            ('74819253', 'Bob', 'Lee', 'Haifa', '2015-01-30', 106, 'D'),
            ('91738254', 'Carol', 'Miller', 'Jerusalem', '2012-09-22', 103, '12'),
            ('28194675', 'David', 'Anderson', 'Ramat Gan', '2008-03-10', 104, '16'),
            ('62719384', 'Eve', 'Clark', 'Netanya', '2011-11-05', 105, '13'),
            ('34982715', 'Frank', 'Harris', 'Beer Sheva', '2009-06-18', 102, '15'),
            ('48273916', 'George', 'Moore', 'Tel Aviv', '2013-04-20', 108, '11'),
            ('63918472', 'Helen', 'Taylor', 'Haifa', '2014-07-12', 109, '10'),
            ('75193486', 'Ian', 'Wilson', 'Jerusalem', '2016-02-28', 110, '8'),
            ('28471639', 'Julia', 'Brown', 'Ramat Gan', '2011-09-05', 111, '13'),
            ('56782941', 'Kevin', 'Davis', 'Netanya', '2012-11-18', 112, '12'),
            ('39284756', 'Linda', 'Miller', 'Beer Sheva', '2015-05-22', 113, '9'),
            ('64829173', 'Mark', 'Garcia', 'Tel Aviv', '2009-03-14', 114, '15'),
            ('71938462', 'Nancy', 'Rodriguez', 'Haifa', '2010-10-30', 115, '14'),
            ('83572914', 'Oliver', 'Martinez', 'Jerusalem', '2014-01-08', 116, '10'),
            ('46281937', 'Patricia', 'Lopez', 'Ramat Gan', '2013-06-25', 117, '11'),
            ('92738461', 'Quinn', 'Gonzalez', 'Netanya', '2016-08-17', 118, '8'),
            ('18374629', 'Rachel', 'Hernandez', 'Beer Sheva', '2011-12-03', 119, '13'),
            ('74938216', 'Samuel', 'Smith', 'Tel Aviv', '2012-04-19', 120, '12'),
            ('52839174', 'Tina', 'Johnson', 'Haifa', '2015-09-11', 121, '9'),
            ('69482735', 'Victor', 'Williams', 'Jerusalem', '2014-11-26', 122, '10');
        `);
        
        // Insert Enrollments data
        alasql(`
          INSERT INTO Enrollments VALUES
            ('87369214', 101, '2023-09-01', 92),
            ('87369214', 104, '2023-09-01', 76),
            ('87369214', 106, '2024-06-10', 61),
            ('87369214', 108, '2023-09-15', 88),
            ('87369214', 120, '2024-01-10', 85),
            ('194DEF23', 102, '2023-09-02', 78),
            ('194DEF23', 106, '2024-07-05', 83),
            ('194DEF23', 114, '2023-09-20', 75),
            ('194DEF23', 115, '2024-02-05', 82),
            ('38741562', 104, '2023-09-03', 95),
            ('38741562', 111, '2023-09-10', 91),
            ('38741562', 112, '2024-01-15', 89),
            ('38741562', 113, '2024-02-20', 87),
            ('95718234', 103, '2024-06-20', 82),
            ('95718234', 106, '2024-07-01', 90),
            ('95718234', 108, '2023-09-12', 79),
            ('95718234', 109, '2024-01-08', 84),
            ('21394GHI', 102, '2023-09-05', 74),
            ('21394GHI', 114, '2023-09-18', 68),
            ('21394GHI', 115, '2024-02-12', 72),
            ('48273916', 101, '2023-09-01', 96),
            ('48273916', 104, '2023-09-05', 88),
            ('48273916', 108, '2023-09-20', 92),
            ('48273916', 109, '2024-01-10', 90),
            ('48273916', 120, '2024-02-15', 87),
            ('63918472', 103, '2024-07-15', 67),
            ('63918472', 114, '2023-09-15', 71),
            ('63918472', 115, '2024-02-08', 65),
            ('75193486', 101, '2023-09-01', 98),
            ('75193486', 106, '2024-06-12', 94),
            ('75193486', 108, '2023-09-18', 96),
            ('75193486', 109, '2024-01-12', 95),
            ('75193486', 110, '2024-02-20', 93),
            ('28471639', 101, '2023-09-02', 85),
            ('28471639', 104, '2023-09-06', 78),
            ('28471639', 106, '2024-06-15', 81),
            ('28471639', 108, '2023-09-22', 83),
            ('56782941', 102, '2023-09-03', 80),
            ('56782941', 114, '2023-09-22', 76),
            ('56782941', 115, '2024-02-10', 79),
            ('39284756', 103, '2024-06-22', 88),
            ('39284756', 114, '2023-09-25', 82),
            ('39284756', 115, '2024-02-15', 85),
            ('64829173', 105, '2023-09-08', 90),
            ('64829173', 116, '2023-09-28', 87),
            ('64829173', 117, '2024-01-18', 89),
            ('64829173', 118, '2024-02-25', 86),
            ('71938462', 105, '2023-09-10', 92),
            ('71938462', 116, '2023-10-02', 88),
            ('71938462', 117, '2024-01-20', 91),
            ('83572914', 104, '2023-09-04', 94),
            ('83572914', 111, '2023-09-12', 90),
            ('83572914', 112, '2024-01-18', 92),
            ('83572914', 113, '2024-02-22', 89),
            ('46281937', 105, '2023-09-12', 86),
            ('46281937', 116, '2023-10-05', 83),
            ('46281937', 117, '2024-01-22', 85),
            ('92738461', 101, '2023-09-03', 91),
            ('92738461', 106, '2024-06-18', 88),
            ('92738461', 108, '2023-09-25', 89),
            ('92738461', 121, '2024-01-15', 87),
            ('18374629', 104, '2023-09-07', 82),
            ('18374629', 111, '2023-09-15', 79),
            ('18374629', 112, '2024-01-20', 81),
            ('18374629', 119, '2024-02-28', 77),
            ('74938216', 102, '2023-09-06', 75),
            ('74938216', 114, '2023-09-28', 72),
            ('52839174', 103, '2024-06-25', 84),
            ('52839174', 115, '2024-02-18', 80),
            ('69482735', 105, '2023-09-14', 88),
            ('69482735', 116, '2023-10-08', 85),
            ('69482735', 118, '2024-03-02', 82),
            ('37192846', 101, '2023-09-04', 89),
            ('37192846', 108, '2023-09-28', 86),
            ('37192846', 109, '2024-01-18', 88),
            ('37192846', 120, '2024-02-22', 85),
            ('85629374', 106, '2024-06-20', 91),
            ('85629374', 108, '2023-10-02', 88),
            ('85629374', 110, '2024-02-25', 90),
            ('85629374', 121, '2024-01-20', 87),
            ('42918376', 104, '2023-09-08', 93),
            ('42918376', 111, '2023-09-18', 90),
            ('42918376', 112, '2024-01-22', 92),
            ('42918376', 113, '2024-03-05', 89),
            ('71829463', 102, '2023-09-07', 77),
            ('71829463', 114, '2023-10-05', 74),
            ('56372819', 101, '2023-09-05', 87),
            ('56372819', 108, '2023-10-08', 84),
            ('56372819', 109, '2024-01-22', 86),
            ('56372819', 122, '2024-02-28', 83),
            ('84729163', 103, '2024-06-28', 86),
            ('84729163', 115, '2024-02-20', 82),
            ('39281746', 105, '2023-09-16', 91),
            ('39281746', 116, '2023-10-10', 88),
            ('39281746', 117, '2024-01-25', 90),
            ('62839471', 104, '2023-09-09', 96),
            ('62839471', 111, '2023-09-20', 93),
            ('62839471', 112, '2024-01-25', 95),
            ('62839471', 119, '2024-03-08', 92),
            ('17483926', 106, '2024-06-22', 89),
            ('17483926', 110, '2024-02-28', 87),
            ('17483926', 121, '2024-01-22', 85),
            ('73928461', 101, '2023-09-06', 90),
            ('73928461', 108, '2023-10-10', 87),
            ('73928461', 120, '2024-03-02', 88),
            ('48572913', 102, '2023-09-08', 79),
            ('48572913', 114, '2023-10-12', 76),
            ('61938472', 103, '2024-07-01', 83),
            ('61938472', 115, '2024-02-22', 79),
            ('82739164', 105, '2023-09-18', 89),
            ('82739164', 116, '2023-10-15', 86),
            ('82739164', 118, '2024-03-05', 84),
            ('39482715', 104, '2023-09-10', 97),
            ('39482715', 111, '2023-09-22', 94),
            ('39482715', 112, '2024-01-28', 96),
            ('72839461', 106, '2024-06-25', 92),
            ('72839461', 109, '2024-01-25', 90),
            ('72839461', 110, '2024-03-08', 88),
            ('56381947', 101, '2023-09-07', 88),
            ('56381947', 108, '2023-10-12', 85),
            ('56381947', 109, '2024-01-28', 87),
            ('81937462', 102, '2023-09-09', 81),
            ('81937462', 114, '2023-10-15', 78),
            ('47283916', 103, '2024-07-03', 85),
            ('47283916', 115, '2024-02-25', 81),
            ('63829174', 105, '2023-09-20', 90),
            ('63829174', 116, '2023-10-18', 87),
            ('63829174', 117, '2024-01-30', 89),
            ('72938416', 104, '2023-09-11', 95),
            ('72938416', 111, '2023-09-25', 92),
            ('72938416', 112, '2024-02-02', 94),
            ('38472961', 106, '2024-06-28', 93),
            ('38472961', 110, '2024-03-10', 91),
            ('38472961', 121, '2024-01-28', 89),
            ('59183746', 101, '2023-09-08', 86),
            ('59183746', 108, '2023-10-15', 83),
            ('59183746', 122, '2024-03-05', 80);
        `);
      };

      // Helper function to initialize Exam Prep (הכנה למבחן) data
      const initializeExamPrepData = () => {
        alasql('DROP TABLE IF EXISTS Results');
        alasql('DROP TABLE IF EXISTS Enrollments');
        alasql('DROP TABLE IF EXISTS Debates');
        alasql('DROP TABLE IF EXISTS Contestants');

        alasql(`
          CREATE TABLE Debates (
            DebateID INTEGER PRIMARY KEY,
            TopicCode TEXT,
            DebateDate TEXT,
            DurationMinutes INTEGER,
            Hall TEXT
          );
        `);
        alasql(`
          CREATE TABLE Contestants (
            ContestantID INTEGER PRIMARY KEY,
            FirstName TEXT,
            LastName TEXT,
            School TEXT,
            GradeLevel INTEGER
          );
        `);
        alasql(`
          CREATE TABLE Enrollments (
            EnrollmentID INTEGER PRIMARY KEY,
            ContestantID INTEGER,
            DebateID INTEGER,
            RegisteredAt TEXT,
            Status TEXT
          );
        `);
        alasql(`
          CREATE TABLE Results (
            ContestantID INTEGER,
            DebateID INTEGER,
            Score INTEGER,
            JudgedAt TEXT,
            FirstDebateDate TEXT,
            PRIMARY KEY (ContestantID, DebateID)
          );
        `);

        // Debates: mix of near-future (for Q1), North Hall, duration > 120
        alasql(`
          INSERT INTO Debates VALUES
            (1, 'POL101', '2026-02-15', 90, 'North Hall'),
            (2, 'ENV202', '2026-02-18', 120, 'East Hall'),
            (3, 'TECH101', '2026-02-22', 150, 'North Hall'),
            (4, 'EDU202', '2026-02-25', 90, 'West Hall'),
            (5, 'MEDIA201', '2026-03-01', 135, 'North Hall'),
            (6, 'ETH301', '2026-03-05', 105, 'South Hall'),
            (7, 'HEALTH101', '2026-03-08', 80, 'City Hall'),
            (8, 'LAW201', '2026-03-11', 140, 'North Hall'),
            (9, 'ECON330', '2026-03-14', 110, 'Innovation Hall'),
            (10, 'CULT220', '2026-03-18', 100, 'Central Hall'),
            (11, 'SCI301', '2026-03-21', 160, 'Grand Hall'),
            (12, 'SOC150', '2026-03-24', 95, 'North Hall');
        `);
        // Contestants: some with no enrollments (Q2), multiple debates (Q5)
        alasql(`
          INSERT INTO Contestants VALUES
            (1001, 'Eli', 'Cohen', 'Herzl High', 10),
            (1002, 'Maya', 'Levy', 'Rabin High', 10),
            (1003, 'David', 'Israeli', 'Herzl High', 11),
            (1004, 'Sarah', 'Mizrahi', 'Rabin High', 10),
            (1005, 'Yossi', 'Avraham', 'Herzl High', 11),
            (1006, 'Ronit', 'Dahan', 'Rabin High', 9),
            (1007, 'Amit', 'Ben-David', 'Herzl High', 10),
            (1008, 'Noa', 'Shimon', 'Galil School', 9),
            (1009, 'Tom', 'Gal', 'Herzl High', 12),
            (1010, 'Hila', 'Adari', 'Rabin High', 11),
            (1011, 'Ron', 'Saadon', 'Herzl High', 10),
            (1012, 'Lior', 'Katz', 'Rabin High', 10),
            (1013, 'Shir', 'Alon', 'Galil School', 11),
            (1014, 'Aviv', 'Maman', 'Ofek Academy', 9),
            (1015, 'Tamar', 'Gold', 'Herzl High', 12),
            (1016, 'Yonatan', 'Shagav', 'Rabin High', 11),
            (1017, 'Itai', 'Rafaeli', 'Herzl High', 10),
            (1018, 'Dana', 'Avital', 'Rabin High', 10),
            (1019, 'Maya', 'Peri', 'Galil School', 9),
            (1020, 'Adam', 'Navon', 'Herzl High', 9);
        `);
        // Enrollments: approved, waitlist; some without results yet (Q8)
        alasql(`
          INSERT INTO Enrollments VALUES
            (1, 1001, 1, '2026-01-10', 'approved'),
            (2, 1001, 2, '2026-01-12', 'approved'),
            (3, 1001, 5, '2026-01-18', 'approved'),
            (4, 1002, 1, '2026-01-11', 'approved'),
            (5, 1002, 3, '2026-01-14', 'waitlist'),
            (6, 1002, 7, '2026-01-19', 'approved'),
            (7, 1003, 1, '2026-01-09', 'approved'),
            (8, 1003, 2, '2026-01-13', 'approved'),
            (9, 1003, 3, '2026-01-15', 'approved'),
            (10, 1003, 8, '2026-01-20', 'approved'),
            (11, 1004, 2, '2026-01-11', 'approved'),
            (12, 1004, 4, '2026-01-16', 'waitlist'),
            (13, 1004, 10, '2026-01-24', 'approved'),
            (14, 1005, 1, '2026-01-10', 'approved'),
            (15, 1005, 3, '2026-01-14', 'approved'),
            (16, 1005, 9, '2026-01-23', 'approved'),
            (17, 1006, 2, '2026-01-12', 'waitlist'),
            (18, 1006, 6, '2026-01-20', 'approved'),
            (19, 1007, 1, '2026-01-15', 'approved'),
            (20, 1007, 2, '2026-01-16', 'approved'),
            (21, 1007, 11, '2026-01-27', 'approved'),
            (22, 1008, 4, '2026-01-17', 'approved'),
            (23, 1008, 7, '2026-01-21', 'approved'),
            (24, 1009, 5, '2026-01-19', 'approved'),
            (25, 1009, 8, '2026-01-21', 'approved'),
            (26, 1009, 12, '2026-01-30', 'approved'),
            (27, 1010, 6, '2026-01-20', 'approved'),
            (28, 1010, 10, '2026-01-24', 'waitlist'),
            (29, 1011, 3, '2026-01-18', 'approved'),
            (30, 1011, 5, '2026-01-22', 'approved'),
            (31, 1012, 1, '2026-01-14', 'approved'),
            (32, 1012, 2, '2026-01-18', 'approved'),
            (33, 1012, 9, '2026-01-25', 'approved'),
            (34, 1013, 4, '2026-01-20', 'approved'),
            (35, 1013, 6, '2026-01-23', 'approved'),
            (36, 1014, 7, '2026-01-22', 'waitlist'),
            (37, 1014, 8, '2026-01-26', 'approved'),
            (38, 1015, 10, '2026-01-27', 'approved'),
            (39, 1015, 12, '2026-01-31', 'approved'),
            (40, 1016, 11, '2026-01-29', 'approved'),
            (41, 1017, 5, '2026-01-28', 'approved'),
            (42, 1018, 6, '2026-01-27', 'approved');
        `);
        // Results: some approved enrollments without result yet (Q8).
        alasql(`
          INSERT INTO Results VALUES
            (1001, 1, 85, '2026-02-16', '2026-02-15'),
            (1001, 2, 90, '2026-02-19', '2026-02-18'),
            (1001, 5, 88, '2026-03-02', '2026-03-01'),
            (1002, 1, 78, '2026-02-16', '2026-02-15'),
            (1002, 7, 81, '2026-03-09', '2026-03-08'),
            (1003, 1, 92, '2026-02-16', '2026-02-15'),
            (1003, 2, 88, '2026-02-19', '2026-02-18'),
            (1003, 3, 95, '2026-02-23', '2026-02-22'),
            (1003, 8, 89, '2026-03-12', '2026-03-11'),
            (1004, 2, 72, '2026-02-19', '2026-02-18'),
            (1004, 10, 84, '2026-03-19', '2026-03-18'),
            (1005, 1, 80, '2026-02-16', '2026-02-15'),
            (1005, 3, 84, '2026-02-23', '2026-02-22'),
            (1005, 9, 86, '2026-03-15', '2026-03-14'),
            (1006, 6, 76, '2026-03-06', '2026-03-05'),
            (1007, 1, 91, '2026-02-16', '2026-02-15'),
            (1007, 2, 87, '2026-02-19', '2026-02-18'),
            (1007, 11, 90, '2026-03-22', '2026-03-21'),
            (1008, 4, 75, '2026-02-26', '2026-02-25'),
            (1008, 7, 79, '2026-03-09', '2026-03-08'),
            (1009, 5, 89, '2026-03-02', '2026-03-01'),
            (1009, 8, 86, '2026-03-12', '2026-03-11'),
            (1009, 12, 91, '2026-03-25', '2026-03-24'),
            (1010, 6, 82, '2026-03-06', '2026-03-05'),
            (1011, 3, 88, '2026-02-23', '2026-02-22'),
            (1011, 5, 90, '2026-03-02', '2026-03-01'),
            (1012, 1, 83, '2026-02-16', '2026-02-15'),
            (1012, 2, 81, '2026-02-19', '2026-02-18'),
            (1012, 9, 85, '2026-03-15', '2026-03-14'),
            (1013, 4, 77, '2026-02-26', '2026-02-25'),
            (1013, 6, 80, '2026-03-06', '2026-03-05'),
            (1014, 8, 74, '2026-03-12', '2026-03-11'),
            (1015, 10, 92, '2026-03-19', '2026-03-18'),
            (1015, 12, 93, '2026-03-25', '2026-03-24'),
            (1016, 11, 87, '2026-03-22', '2026-03-21');
        `);
      };

      const toSqlLiteral = (value: unknown): string => {
        if (value === null || value === undefined) return 'NULL';
        if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
        if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
        return `'${String(value).replace(/'/g, "''")}'`;
      };

      const inferColumnType = (table: any, column: string): string => {
        const rows = Array.isArray(table.rows) ? table.rows : [];
        const sample = rows.find((row: any) => row?.[column] !== null && row?.[column] !== undefined)?.[column];
        if (typeof sample === 'number') return 'NUMBER';
        if (typeof sample === 'boolean') return 'BOOLEAN';
        return 'TEXT';
      };

      const initializePreviewTableData = (): boolean => {
        const previewTables = Array.isArray(dataset.previewTables) ? dataset.previewTables : [];
        const tablesWithRows = previewTables.filter((table: any) => Array.isArray(table.rows) && table.rows.length > 0);

        if (tablesWithRows.length === 0) {
          return false;
        }

        for (const table of tablesWithRows) {
          const columns = Array.isArray(table.columns) && table.columns.length > 0
            ? table.columns
            : Object.keys(table.rows[0] ?? {});

          if (!table.name || columns.length === 0) {
            continue;
          }

          alasql(`DROP TABLE IF EXISTS ${table.name}`);
          alasql(`
            CREATE TABLE ${table.name} (
              ${columns.map((column: string) => `${column} ${inferColumnType(table, column)}`).join(',\n              ')}
            );
          `);

          for (const row of table.rows) {
            const values = columns.map((column: string) => toSqlLiteral(row?.[column])).join(', ');
            alasql(`INSERT INTO ${table.name} (${columns.join(', ')}) VALUES (${values})`);
          }
        }

        return true;
      };

      // Initialize data based on dataset
      const isExamPrep = dataset.connectionUri.includes('exam-prep') ||
                        dataset.name?.includes('הכנה למבחן') ||
                        dataset.name?.includes('מבחנים');
      const isExamPrepMoedB = dataset.connectionUri.includes('exam-prep-moed-b') ||
                              dataset.name?.includes('מועד ב');
      const isExercise3 = dataset.connectionUri.includes('exercise3-college') ||
                          dataset.name?.includes('תרגיל 3') ||
                          dataset.name?.includes('מכללה');
      const isHw1 = dataset.connectionUri.includes('hw1-company-employees') ||
                    dataset.name?.includes('HW1') ||
                    homeworkSet.title?.includes('תרגיל בית 1');

      if (isExamPrepMoedB && initializePreviewTableData()) {
        console.log('✅ Initialized Exam Prep Moed B tables from dataset preview rows using alasql');
      } else if (isExamPrep) {
        initializeExamPrepData();
        console.log('✅ Initialized Exam Prep (הכנה למבחן) tables with sample data using alasql');
      } else if (isExercise3) {
        const { assignStudentTableData, initializeStudentSpecificData } = await import('./student-data-assignment');
        const studentTableData = payload.preview && payload.studentId === "student-demo"
          ? assignStudentTableData(payload.studentId, payload.setId)
          : await this.getOrAssignStudentTableData(payload.studentId, payload.setId);
        initializeStudentSpecificData(alasql, studentTableData);
        console.log('✅ Initialized Exercise 3 tables with student-specific data using alasql');
      } else if (isHw1 && initializePreviewTableData()) {
        console.log('✅ Initialized HW1 tables from dataset preview rows using alasql');
      } else {
        // Default: Create Employees table
        alasql('DROP TABLE IF EXISTS Employees');
        alasql(`
          CREATE TABLE Employees (
            id INTEGER,
            name TEXT,
            department TEXT,
            salary REAL,
            hire_date TEXT
          );
        `);
        alasql(`
          INSERT INTO Employees VALUES
            (1, 'Alice Johnson', 'Engineering', 95000, '2020-01-15'),
            (2, 'Bob Smith', 'Marketing', 75000, '2019-03-22'),
            (3, 'Carol White', 'Engineering', 98000, '2018-07-10'),
            (4, 'David Brown', 'Sales', 68000, '2021-05-30'),
            (5, 'Eve Davis', 'HR', 72000, '2020-11-12');
        `);
        console.log('✅ Created sample Employees table using alasql');
      }
      
      // Transform SQL to replace MySQL-specific functions with alasql-compatible versions
      const transformMySQLFunctions = (sql: string): string => {
        let transformedSql = sql;
        // Remove semicolon before closing paren (e.g. "from t;);" or "from t;\n);" -> "from t );" so parser accepts it)
        transformedSql = transformedSql.replace(/\s*;\s*\)/g, ' )');
        // Normalize strcmp to STRCMP so lowercase/any case works (engine expects STRCMP)
        transformedSql = transformedSql.replace(/\bstrcmp\s*\(/gi, 'STRCMP(');

        // Get current date in YYYY-MM-DD format for CURDATE() replacement
        const currentDate = new Date().toISOString().split('T')[0];

        // Replace CURDATE() with current date string (MUST be done first, before DATEDIFF transformation)
        // MySQL CURDATE() returns current date
        transformedSql = transformedSql.replace(/\bCURDATE\s*\(\s*\)/gi, `'${currentDate}'`);
        
        // Replace NOW() with current date string (if used)
        transformedSql = transformedSql.replace(/\bNOW\s*\(\s*\)/gi, `'${currentDate}'`);
        
        // Handle date arithmetic like CURDATE()-5 or '2026-01-08'-5 (convert to actual date)
        // This must be done after CURDATE() replacement but before DATEDIFF transformation
        const dateArithmeticRegex = /('[\d-]+')\s*([+\-])\s*(\d+)/g;
        transformedSql = transformedSql.replace(dateArithmeticRegex, (match, dateStr, operator, days) => {
          const dateOnly = dateStr.slice(1, -1); // Remove quotes
          const numDays = parseInt(days, 10);
          const baseDate = new Date(dateOnly);
          if (isNaN(baseDate.getTime())) {
            return match; // Return original if date is invalid
          }
          if (operator === '-') {
            baseDate.setDate(baseDate.getDate() - numDays);
          } else {
            baseDate.setDate(baseDate.getDate() + numDays);
          }
          const calculatedDate = baseDate.toISOString().split('T')[0];
          return `'${calculatedDate}'`;
        });
        
        // Replace DATEDIFF(date1, date2) with calculated values
        // Strategy: 
        // 1. For literal dates (both quoted), calculate directly and replace with number
        // 2. For column references, we'll handle them after query execution by post-processing results
        const datediffRegex = /\b(DATEDIFF|datediff)\s*\(\s*([^,()]+(?:\([^)]*\)[^,()]*)*)\s*,\s*([^)]+)\s*\)/gi;
        transformedSql = transformedSql.replace(datediffRegex, (match, funcName, date1, date2) => {
          const cleanDate1 = date1.trim();
          const cleanDate2 = date2.trim();
          
          // Check if both are quoted strings (literal dates)
          const isDate1Literal = (cleanDate1.startsWith("'") && cleanDate1.endsWith("'")) || 
                                 (cleanDate1.startsWith('"') && cleanDate1.endsWith('"'));
          const isDate2Literal = (cleanDate2.startsWith("'") && cleanDate2.endsWith("'")) || 
                                (cleanDate2.startsWith('"') && cleanDate2.endsWith('"'));
          
          // If both are literals, calculate the difference directly
          if (isDate1Literal && isDate2Literal) {
            try {
              const d1Str = cleanDate1.slice(1, -1);
              const d2Str = cleanDate2.slice(1, -1);
              const d1 = new Date(d1Str);
              const d2 = new Date(d2Str);
              if (!isNaN(d1.getTime()) && !isNaN(d2.getTime())) {
                const diffDays = Math.floor((d1.getTime() - d2.getTime()) / (1000 * 60 * 60 * 24));
                return String(diffDays);
              }
            } catch (e) {
              // If date parsing fails, fall through to column reference handling
            }
          }
          
          // For column references, we need a workaround since alasql doesn't support custom functions
          // Strategy: Replace DATEDIFF with a SQL expression that calculates the difference
          // Since dates are stored as strings in YYYY-MM-DD format, we can extract components
          // and calculate: (year1*365 + month1*30 + day1) - (year2*365 + month2*30 + day2)
          // This is approximate but should work for most educational use cases
          // Alasql uses SUBSTR (not SUBSTRING) for string extraction
          // Format: SUBSTR(string, start, length) where start is 1-based
          return `((CAST(SUBSTR(${cleanDate1}, 1, 4) AS NUMBER) * 365 + CAST(SUBSTR(${cleanDate1}, 6, 2) AS NUMBER) * 30 + CAST(SUBSTR(${cleanDate1}, 9, 2) AS NUMBER)) - (CAST(SUBSTR(${cleanDate2}, 1, 4) AS NUMBER) * 365 + CAST(SUBSTR(${cleanDate2}, 6, 2) AS NUMBER) * 30 + CAST(SUBSTR(${cleanDate2}, 9, 2) AS NUMBER)))`;
        });
        
        return transformedSql;
      };
      
      // Normalize SQL query to handle case-insensitivity for column/table names
      const normalizeSQL = (sql: string): string => {
        // First transform MySQL functions
        let normalizedSql = transformMySQLFunctions(sql);
        
        // Define the correct case for all table and column names
        const caseMap: Record<string, string> = {
          // Table names
          'students': 'Students',
          'courses': 'Courses',
          'lecturers': 'Lecturers',
          'enrollments': 'Enrollments',
          'employees': 'Employees',
          'exams': 'Exams',
          'debates': 'Debates',
          'registrations': 'Registrations',
          'scores': 'Scores',
          'contestants': 'Contestants',
          'results': 'Results',
          // Tables - HW1
          'jobs': 'Jobs',
          'departments': 'Departments',
          'locations': 'Locations',
          // Column names - Students
          'studentid': 'StudentID',
          'contestantid': 'ContestantID',
          'firstname': isHw1 ? 'First_name' : 'FirstName',
          'lastname': isHw1 ? 'Last_name' : 'LastName',
          'birthdate': isHw1 ? 'Birth_date' : 'BirthDate',
          'city': 'City',
          'email': 'Email',
          'major': 'Major',
          'school': 'School',
          'year': 'Year',
          'gradelevel': 'GradeLevel',
          // Column names - Courses
          'courseid': 'CourseID',
          'coursename': 'CourseName',
          'credits': 'Credits',
          'department': 'Department',
          // Column names - Lecturers
          'lecturerid': 'LecturerID',
          'hiredate': isHw1 ? 'Hire_date' : 'HireDate',
          'seniority': 'Seniority',
          // Column names - Enrollments
          'enrollmentid': 'EnrollmentID',
          'enrollmentdate': 'EnrollmentDate',
          'grade': 'Grade',
          // Column names - Exams (exam prep)
          'examid': 'ExamID',
          'debateid': 'DebateID',
          'coursecode': 'CourseCode',
          'topiccode': 'TopicCode',
          'examdate': 'ExamDate',
          'debatedate': 'DebateDate',
          'durationminutes': 'DurationMinutes',
          'room': 'Room',
          'hall': 'Hall',
          // Column names - Registrations (exam prep)
          'registrationid': 'RegistrationID',
          'registeredat': 'RegisteredAt',
          'status': 'Status',
          // Column names - Scores (exam prep)
          'score': 'Score',
          'gradedat': 'GradedAt',
          'judgedat': 'JudgedAt',
          'firstexamdate': 'FirstExamDate',
          'firstdebatedate': 'FirstDebateDate',
          // Column names - HW1
          'employee_id': 'Employee_id',
          'employeeid': 'Employee_id',
          'first_name': 'First_name',
          'last_name': 'Last_name',
          'birth_date': 'Birth_date',
          'hire_date': isHw1 ? 'Hire_date' : 'hire_date',
          'job_id': 'Job_id',
          'jobid': 'Job_id',
          'job_title': 'Job_title',
          'jobtitle': 'Job_title',
          'min_salary': 'Min_salary',
          'minsalary': 'Min_salary',
          'max_salary': 'Max_salary',
          'maxsalary': 'Max_salary',
          'department_id': 'Department_id',
          'departmentid': 'Department_id',
          'department_name': 'Department_name',
          'departmentname': 'Department_name',
          'location_id': 'Location_id',
          'locationid': 'Location_id',
          'country': isHw1 ? 'Country' : 'country',
          'street': isHw1 ? 'Street' : 'street',
          // Column names - Employees (fallback table)
          'id': 'id',
          'name': 'name',
          'salary': isHw1 ? 'Salary' : 'salary',
        };

        if (Array.isArray(dataset.previewTables)) {
          for (const table of dataset.previewTables) {
            if (typeof table?.name === 'string' && table.name.trim()) {
              caseMap[table.name.toLowerCase()] = table.name;
            }

            if (Array.isArray(table?.columns)) {
              for (const column of table.columns) {
                if (typeof column === 'string' && column.trim()) {
                  caseMap[column.toLowerCase()] = column;
                }
              }
            }
          }
        }
        
        // Replace all occurrences (word boundaries to avoid partial matches)
        for (const [lower, correct] of Object.entries(caseMap)) {
          // Use regex with word boundary and case-insensitive flag
          const regex = new RegExp(`\\b${lower}\\b`, 'gi');
          normalizedSql = normalizedSql.replace(regex, correct);
        }
        
        return normalizedSql;
      };
      
      const normalizedSql = normalizeSQL(payload.sql);
      console.log('🔵 Original SQL:', payload.sql);
      console.log('🔵 Normalized SQL:', normalizedSql);
      
      // Execute the SQL query using alasql
      let result: any[] | undefined;
      let columns: string[] = [];
      let sqlToExecute = normalizedSql;
      try {
        sqlToExecute = rewriteStrcmpScalarSubqueries(normalizedSql, (scalarSql) => alasql(scalarSql));
        if (sqlToExecute !== normalizedSql) {
          console.log('🔵 STRCMP scalar subqueries rewritten:', sqlToExecute);
        }

        result = alasql(sqlToExecute);
        console.log('✅ SQL executed successfully, result type:', typeof result, 'length:', Array.isArray(result) ? result.length : 'N/A');
        
        // Check if result is valid
        if (result === undefined || result === null) {
          throw new Error('SQL query returned undefined result');
        }
        
        // If result is an array of objects, extract columns from first row
        if (Array.isArray(result) && result.length > 0 && typeof result[0] === 'object') {
          columns = Object.keys(result[0]);
        } else if (Array.isArray(result) && result.length > 0) {
          // If result is array of arrays, we need to handle differently
          // This shouldn't happen with SELECT queries, but handle it
          console.warn('⚠️ Unexpected result format from alasql');
        }
      } catch (sqlError: any) {
        const executionMs = Date.now() - startTime;
        console.error('❌ SQL execution error:', sqlError.message);
        
        // If VALUE() doesn't work, try a fallback with direct JavaScript expression
        if (sqlError.message.includes('VALUE') || sqlError.message.includes('DATEDIFF') || sqlError.message.includes('datediff') || sqlError.message.includes('STRCMP') || sqlError.message.includes('strcmp') || sqlError.message.includes('Parse error')) {
          const hasStrCmp = sqlError.message.includes('STRCMP') || sqlError.message.includes('strcmp');
          const hasDateDiff = sqlError.message.includes('DATEDIFF') || sqlError.message.includes('datediff');
          console.log('🔄 Attempting fallback: replacing SQL functions with direct JavaScript calculations');
          
          let fallbackSql = payload.sql;
          // Remove semicolon before closing paren (same as main path)
          fallbackSql = fallbackSql.replace(/\s*;\s*\)/g, ' )');
          const currentDate = new Date().toISOString().split('T')[0];
          fallbackSql = fallbackSql.replace(/\bCURDATE\s*\(\s*\)/gi, `'${currentDate}'`);
          fallbackSql = fallbackSql.replace(/\bNOW\s*\(\s*\)/gi, `'${currentDate}'`);
          
          // Replace DATEDIFF with direct calculation - use a simpler approach that alasql can handle
          // Replace VALUE('DATEDIFF', ...) calls first if they exist
          fallbackSql = fallbackSql.replace(/VALUE\s*\(\s*['"]DATEDIFF['"]\s*,\s*([^,()]+)\s*,\s*([^)]+)\s*\)/gi, (match, date1, date2) => {
            const cleanDate1 = date1.trim();
            const cleanDate2 = date2.trim();
            return `(Math.floor((new Date(${cleanDate1}).getTime() - new Date(${cleanDate2}).getTime()) / (1000 * 60 * 60 * 24)))`;
          });
          
          // Also replace direct DATEDIFF calls
          const datediffRegex = /\b(DATEDIFF|datediff)\s*\(\s*([^,()]+(?:\([^)]*\)[^,()]*)*)\s*,\s*([^)]+)\s*\)/gi;
          fallbackSql = fallbackSql.replace(datediffRegex, (match, funcName, date1, date2) => {
            const cleanDate1 = date1.trim();
            const cleanDate2 = date2.trim();
            // Use direct JavaScript calculation
            return `(Math.floor((new Date(${cleanDate1}).getTime() - new Date(${cleanDate2}).getTime()) / (1000 * 60 * 60 * 24)))`;
          });
          
          // Replace STRCMP with JavaScript string comparison
          // STRCMP(str1, str2) returns -1 if str1 < str2, 0 if equal, 1 if str1 > str2
          const strcmpRegex = /\b(STRCMP|strcmp)\s*\(\s*([^,()]+(?:\([^)]*\)[^,()]*)*)\s*,\s*([^)]+)\s*\)/gi;
          fallbackSql = fallbackSql.replace(strcmpRegex, (match, funcName, str1, str2) => {
            const cleanStr1 = str1.trim();
            const cleanStr2 = str2.trim();
            // Create a JavaScript expression that compares strings
            // Use ternary operators to return -1, 0, or 1
            return `((${cleanStr1} < ${cleanStr2}) ? -1 : ((${cleanStr1} > ${cleanStr2}) ? 1 : 0))`;
          });
          
          // Normalize case for tables/columns (but skip function transformation to avoid recursion)
          let normalizedFallbackSql = fallbackSql;
          const caseMap: Record<string, string> = {
            'students': 'Students', 'courses': 'Courses', 'lecturers': 'Lecturers', 
            'enrollments': 'Enrollments', 'studentid': 'StudentID', 'firstname': 'FirstName',
            'lastname': 'LastName', 'courseid': 'CourseID', 'enrollmentdate': 'EnrollmentDate'
          };
          for (const [lower, correct] of Object.entries(caseMap)) {
            const regex = new RegExp(`\\b${lower}\\b`, 'gi');
            normalizedFallbackSql = normalizedFallbackSql.replace(regex, correct);
          }
          
          console.log('🔄 Fallback SQL:', normalizedFallbackSql);
          
          try {
            result = alasql(normalizedFallbackSql);
            console.log('✅ Fallback SQL executed successfully');
            // Continue with normal processing below
          } catch (fallbackError: any) {
            console.error('❌ Fallback also failed:', fallbackError.message);
            // Return the error
            const functionName = hasStrCmp ? 'STRCMP' : hasDateDiff ? 'DATEDIFF' : 'SQL function';
            const errorMessage = `SQL Error: ${sqlError.message || 'Invalid SQL syntax'}. ${functionName} function transformation failed.`;
            return {
              columns: [],
              rows: [],
              executionMs,
              truncated: false,
              feedback: {
                questionId: payload.questionId,
                score: 0,
                autoNotes: errorMessage,
                rubricBreakdown: [],
              },
            };
          }
        } else {
          // Other errors - return as is, with friendly hints where applicable
          const errorMessage = sqlError.message || 'Invalid SQL syntax';
          const errLower = errorMessage.toLowerCase();

          // Ambiguous column / "need table prefix": when same column exists in multiple tables
          const isAmbiguous = errLower.includes('ambiguous') || errLower.includes('which one') || errLower.includes('qualify');
          const ambiguousHint = isAmbiguous
            ? ' העמודה מופיעה ביותר מטבלה אחת — השתמשו ב־Table.Column רק כשצריך להבדיל (למשל Students.StudentID).'
            : '';

          // Check if this is a JavaScript runtime error (like "Cannot read properties of undefined")
          const isRuntimeError = errorMessage.includes('Cannot read properties') ||
                                 errorMessage.includes('reading') ||
                                 errorMessage.includes('undefined');

          // Check if the query uses nested subqueries (which alasql may struggle with)
          const hasNestedSubquery = payload.sql.match(/\([^)]*\s+IN\s*\([^)]*\(/i) ||
                                         payload.sql.match(/\([^)]*\s*=\s*\([^)]*\(/i);

          const errorHint = ambiguousHint
            ? ambiguousHint
            : isRuntimeError && hasNestedSubquery
            ? ' This error may occur with deeply nested subqueries. Try rewriting your query using JOINs instead of nested IN subqueries.'
            : isRuntimeError
            ? ' Try simplifying the query or using a different approach (e.g., JOINs instead of subqueries).'
            : '';

          return {
            columns: [],
            rows: [],
            executionMs,
            truncated: false,
            feedback: {
              questionId: payload.questionId,
              score: 0,
              autoNotes: `SQL Error: ${errorMessage}${errorHint ? '\n' + errorHint : ''}`,
              rubricBreakdown: [],
            },
          };
        }
      }
      
      const executionMs = Date.now() - startTime;
      
      // Convert alasql result format to our format
      if (!result || !Array.isArray(result) || result.length === 0) {
        return {
          columns: [],
          rows: [],
          executionMs,
          truncated: false,
          feedback: {
            questionId: payload.questionId,
            score: 5,
            autoNotes: 'Query executed successfully but returned no results.',
            rubricBreakdown: [],
          },
        };
      }
      
      // Convert array of objects to our format
      // Also post-process DATEDIFF calculations for column references
      const rows = result.map((row: any) => {
        if (typeof row === 'object' && row !== null) {
          // Post-process: Calculate DATEDIFF for any columns that need it
          // This handles cases where DATEDIFF was used with column references
          const processedRow = { ...row };
          
          // Check if any values look like they need DATEDIFF calculation
          // (This is a fallback - ideally we'd track which columns need processing)
          // For now, the transformation should have handled most cases
          
          return processedRow;
        }
        // Handle non-object results (shouldn't happen with SELECT)
        return { value: row };
      });
      
      // Get columns from first row if not already set
      if (columns.length === 0 && rows.length > 0) {
        columns = Object.keys(rows[0]);
      }
      
      // Truncate if too many rows
      const maxRows = 50;
      const truncated = rows.length > maxRows;
      const truncatedRows = truncated ? rows.slice(0, maxRows) : rows;
      
      // Simple scoring based on result
      const score = rows.length > 0 ? 8 : 5;
      
      return {
        columns,
        rows: truncatedRows,
        executionMs,
        truncated,
        feedback: {
          questionId: payload.questionId,
          score,
          autoNotes: rows.length > 0 
            ? `Query executed successfully. Returned ${rows.length} row(s).` 
            : 'Query executed but returned no results.',
          rubricBreakdown: [],
        },
      };
    } catch (error: any) {
      console.error('❌❌❌ CRITICAL ERROR in executeSqlForSubmission:', error);
      console.error('Error stack:', error.stack);
      console.error('Error details:', JSON.stringify(error, null, 2));
      
      return {
        columns: [],
        rows: [],
        executionMs: 0,
        truncated: false,
        feedback: {
          questionId: payload.questionId,
          score: 0,
          autoNotes: `System error: ${error.message || 'Unknown error'}. Check server logs for details.`,
          rubricBreakdown: [],
        },
      };
    }
  }

  /**
   * Get question progress for a submission
   */
  async getSubmissionProgress(submissionId: string): Promise<QuestionProgress[] | null> {
    const submission = await this.getSubmissionById(submissionId);
    if (!submission) return null;

    // Get questions for this homework set
    const questions = await this.db
      .collection(COLLECTIONS.QUESTIONS)
      .find({ homeworkSetId: submission.homeworkSetId })
      .toArray();

    return questions.map(question => {
      const answer = submission.answers[question.id];
      const maxPoints = question.points || 0;
      const earned = Math.min(maxPoints, Math.max(0, answer?.feedback?.score || 0));
      
      return {
        questionId: question.id,
        attempts: answer?.executionCount || 0,
        lastExecutedAt: answer?.lastExecutedAt,
        completed: earned > 0 || submission.status !== "in_progress",
        earnedScore: earned,
      };
    });
  }
}

/**
 * Static service instance
 */
let submissionsService: SubmissionsService | null = null;

export async function getSubmissionsService(): Promise<SubmissionsService> {
  if (!submissionsService) {
    const { db } = await connectToDatabase();
    submissionsService = new SubmissionsService(db);
  }
  return submissionsService;
}

/**
 * Convenience functions that use the service
 */
export async function getSubmissionForStudent(homeworkSetId: string, studentId: string): Promise<Submission | null> {
  const service = await getSubmissionsService();
  return service.getSubmissionForStudent(homeworkSetId, studentId);
}

export async function getSubmissionById(submissionId: string, review = false, scope: SubmissionScope = {}): Promise<Submission | null> {
  const service = await getSubmissionsService();
  return service.getSubmissionById(submissionId, review, scope);
}

export async function getSubmissionSummaries(homeworkSetId: string, cohort?: Set<string>): Promise<SubmissionSummary[]> {
  const service = await getSubmissionsService();
  return service.getSubmissionSummaries(homeworkSetId, cohort);
}

export async function getSubmissionsByHomeworkSet(homeworkSetId: string, review = false, cohort?: Set<string>): Promise<Submission[]> {
  const service = await getSubmissionsService();
  return service.getSubmissionsByHomeworkSet(homeworkSetId, review, cohort);
}

export async function saveSubmissionDraft(homeworkSetId: string, payload: SaveSubmissionDraftPayload): Promise<Submission> {
  const service = await getSubmissionsService();
  return service.saveSubmissionDraft(homeworkSetId, payload);
}

export async function submitSubmission(
  homeworkSetId: string,
  studentId: string,
  aiCommitment?: Submission["aiCommitment"],
): Promise<Submission | null> {
  const service = await getSubmissionsService();
  return service.submitSubmission(homeworkSetId, studentId, aiCommitment);
}

export async function gradeSubmission(submissionId: string, updates: GradeReviewUpdate): Promise<Submission | null> {
  const service = await getSubmissionsService();
  return service.gradeSubmission(submissionId, updates);
}

export async function gradeSubmissions(
  updates: Array<{ submissionId: string; updates: GradeReviewUpdate }>,
): Promise<Submission[]> {
  const service = await getSubmissionsService();
  return service.gradeSubmissions(updates);
}

export async function executeSqlForSubmission(payload: SqlExecutionRequest): Promise<SqlExecutionResponse | null> {
  const service = await getSubmissionsService();
  return service.executeSqlForSubmission(payload);
}

export async function getSubmissionProgress(submissionId: string): Promise<QuestionProgress[] | null> {
  const service = await getSubmissionsService();
  return service.getSubmissionProgress(submissionId);
}

export async function saveMichaelDraftIfSubmitted(
  submission: Submission,
  answers: Submission["answers"],
  overallScore: number,
): Promise<boolean> {
  const service = await getSubmissionsService();
  return service.saveMichaelDraftIfSubmitted(submission, answers, overallScore);
}
