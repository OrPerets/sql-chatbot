import { Db, ObjectId } from 'mongodb';
import { connectToDatabase, COLLECTIONS } from './database';
import { generateId } from './models';
import { buildHomeworkSetIdQuery } from './homework-set-ids';
import type { Question } from '@/app/homework/types';
import type { QuestionModel } from './models';

function normalizeQuestion(question: QuestionModel): Question {
  return {
    id: question.id || question._id?.toString(),
    prompt: question.prompt,
    instructions: question.instructions,
    expectedOutputDescription: question.expectedOutputDescription || '',
    starterSql: question.starterSql,
    expectedResultSchema: question.expectedResultSchema,
    gradingRubric: question.gradingRubric,
    datasetId: question.datasetId,
    maxAttempts: question.maxAttempts,
    points: question.points,
    ...(question.gradingPolicy && { gradingPolicy: question.gradingPolicy }),
    evaluationMode: question.evaluationMode,
    parameterMode: question.parameterMode,
    parameters: question.parameters,
    isTemplate: question.isTemplate,
    templateId: question.templateId,
    variables: question.variables,
  };
}

/**
 * Questions service for database operations
 */
export class QuestionsService {
  private db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /**
   * Get all questions for a homework set
   */
  async getQuestionsByHomeworkSet(homeworkSetId: string): Promise<Question[]> {
    console.log('Loading questions for homework set:', homeworkSetId);
    const query = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    
    const questions = await this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .find(query)
      .sort({ createdAt: 1 }) // Sort by creation order
      .toArray();

    console.log('Found questions in database:', questions.length);
    console.log('Question IDs:', questions.map(q => q._id?.toString() || q.id));

    return questions.map(normalizeQuestion);
  }

  /**
   * Get a single question by ID
   */
  async getQuestionById(id: string): Promise<Question | null> {
    // Check if the id is a valid ObjectId format (24 hex characters)
    const isValidObjectId = /^[0-9a-fA-F]{24}$/.test(id);
    
    const question = await this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .findOne({ 
        $or: isValidObjectId 
          ? [{ _id: new ObjectId(id) }, { id: id }]
          : [{ id: id }]
      });

    if (!question) return null;

    return normalizeQuestion(question);
  }

  /**
   * Create a new question
   */
  async createQuestion(questionData: Omit<Question, 'id'> & { homeworkSetId: string; id?: string }): Promise<Question> {
    const id = questionData.id || generateId();
    
    const question: QuestionModel = {
      id,
      homeworkSetId: questionData.homeworkSetId,
      prompt: questionData.prompt,
      instructions: questionData.instructions,
      expectedOutputDescription: questionData.expectedOutputDescription || '',
      starterSql: questionData.starterSql,
      expectedResultSchema: questionData.expectedResultSchema,
      gradingRubric: questionData.gradingRubric,
      datasetId: questionData.datasetId,
      maxAttempts: questionData.maxAttempts,
      points: questionData.points,
      ...(questionData.gradingPolicy && { gradingPolicy: questionData.gradingPolicy }),
      evaluationMode: questionData.evaluationMode,
      parameterMode: questionData.parameterMode,
      parameters: questionData.parameters,
      isTemplate: questionData.isTemplate,
      templateId: questionData.templateId,
      variables: questionData.variables,
    };

    await this.db.collection<QuestionModel>(COLLECTIONS.QUESTIONS).insertOne(question);

    return normalizeQuestion(question);
  }

  /**
   * Update an existing question
   */
  async updateQuestion(id: string, updates: Partial<Omit<Question, 'id'>>): Promise<Question | null> {
    const updateData = {
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    // Check if the id is a valid ObjectId format (24 hex characters)
    const isValidObjectId = /^[0-9a-fA-F]{24}$/.test(id);
    
    const result = await this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .findOneAndUpdate(
        { 
          $or: isValidObjectId 
            ? [{ _id: new ObjectId(id) }, { id: id }]
            : [{ id: id }]
        },
        { $set: updateData },
        { returnDocument: 'after' }
      );

    if (!result) return null;

    return normalizeQuestion(result);
  }

  /**
   * Delete a question
   */
  async deleteQuestion(id: string): Promise<boolean> {
    // Check if the id is a valid ObjectId format (24 hex characters)
    const isValidObjectId = /^[0-9a-fA-F]{24}$/.test(id);
    
    const result = await this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .deleteOne({ 
        $or: isValidObjectId 
          ? [{ _id: new ObjectId(id) }, { id: id }]
          : [{ id: id }]
      });

    return result.deletedCount > 0;
  }

  /**
   * Upsert a question (create or update)
   */
  async upsertQuestion(homeworkSetId: string, questionData: Partial<Question> & { id?: string }): Promise<Question> {
    if (questionData.id) {
      // Try to update existing question
      const existing = await this.updateQuestion(questionData.id, questionData);
      if (existing) {
        return existing;
      }
    }

    // Create new question if update failed or no ID provided
    const newQuestionData: Omit<Question, 'id'> & { homeworkSetId: string } = {
      homeworkSetId,
      prompt: questionData.prompt || "",
      instructions: questionData.instructions || "",
      expectedOutputDescription: questionData.expectedOutputDescription || "",
      starterSql: questionData.starterSql,
      expectedResultSchema: questionData.expectedResultSchema || [],
      gradingRubric: questionData.gradingRubric || [],
      datasetId: questionData.datasetId,
      maxAttempts: questionData.maxAttempts || 3,
      points: questionData.points || 10,
      gradingPolicy: questionData.gradingPolicy,
      evaluationMode: questionData.evaluationMode || "auto",
      parameterMode: questionData.parameterMode,
      parameters: questionData.parameters,
      isTemplate: questionData.isTemplate,
      templateId: questionData.templateId,
      variables: questionData.variables,
    };

    return this.createQuestion(newQuestionData);
  }

  /**
   * Delete all questions for a homework set
   */
  async deleteQuestionsByHomeworkSet(homeworkSetId: string): Promise<number> {
    const query = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    const result = await this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .deleteMany(query);

    return result.deletedCount;
  }

  /**
   * Get question count for a homework set
   */
  async getQuestionCount(homeworkSetId: string): Promise<number> {
    const query = await buildHomeworkSetIdQuery(this.db, homeworkSetId);
    return this.db
      .collection<QuestionModel>(COLLECTIONS.QUESTIONS)
      .countDocuments(query);
  }
}

/**
 * Static service instance
 */
let questionsService: QuestionsService | null = null;

export async function getQuestionsService(): Promise<QuestionsService> {
  if (!questionsService) {
    const { db } = await connectToDatabase();
    questionsService = new QuestionsService(db);
  }
  return questionsService;
}

/**
 * Convenience functions that use the service
 */
export async function getQuestionsByHomeworkSet(homeworkSetId: string): Promise<Question[]> {
  const service = await getQuestionsService();
  return service.getQuestionsByHomeworkSet(homeworkSetId);
}

export async function getQuestionById(id: string): Promise<Question | null> {
  const service = await getQuestionsService();
  return service.getQuestionById(id);
}

export async function createQuestion(questionData: Omit<Question, 'id'> & { homeworkSetId: string; id?: string }): Promise<Question> {
  const service = await getQuestionsService();
  return service.createQuestion(questionData);
}

export async function updateQuestion(id: string, updates: Partial<Omit<Question, 'id'>>): Promise<Question | null> {
  const service = await getQuestionsService();
  return service.updateQuestion(id, updates);
}

export async function deleteQuestion(id: string): Promise<boolean> {
  const service = await getQuestionsService();
  return service.deleteQuestion(id);
}

export async function upsertQuestion(homeworkSetId: string, questionData: Partial<Question> & { id?: string }): Promise<Question> {
  const service = await getQuestionsService();
  return service.upsertQuestion(homeworkSetId, questionData);
}
