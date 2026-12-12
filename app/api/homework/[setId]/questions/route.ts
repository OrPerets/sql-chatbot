import { gradingAccessError } from "@/lib/grading-access";
import { getLecturerPreviewQuestions } from "@/lib/student-questions";
import { NextResponse } from "next/server";
import {
  getQuestionsByHomeworkSet,
  createQuestion,
  getQuestionsService,
} from "@/lib/questions";
import type { Question } from "@/app/homework/types";

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const gradingCatalog = new URL(request.url).searchParams.get("gradingCatalog") === "1";
    if (gradingCatalog) {
      const denied = await gradingAccessError(request);
      if (denied) return denied;
    }
    const questions = await getQuestionsByHomeworkSet(setId);
    if (gradingCatalog && !questions.length) return NextResponse.json(await getLecturerPreviewQuestions(setId));
    return NextResponse.json(questions);
  } catch (error) {
    console.error('Error fetching questions:', error);
    return NextResponse.json(
      { error: 'Failed to fetch questions' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const body = await request.json();
    
    const questionData: Omit<Question, 'id'> & { homeworkSetId: string } = {
      homeworkSetId: setId,
      prompt: body.prompt || "",
      instructions: body.instructions || "",
      expectedOutputDescription: body.expectedOutputDescription || "",
      starterSql: body.starterSql,
      expectedResultSchema: body.expectedResultSchema || [],
      gradingRubric: body.gradingRubric || [],
      datasetId: body.datasetId,
      maxAttempts: body.maxAttempts || 3,
      points: body.points || 10,
      evaluationMode: body.evaluationMode,
      parameterMode: body.parameterMode,
      parameters: body.parameters,
      isTemplate: body.isTemplate,
      templateId: body.templateId,
      variables: body.variables,
    };

    const question = await createQuestion(questionData);
    return NextResponse.json(question, { status: 201 });
  } catch (error) {
    console.error('Error creating question:', error);
    return NextResponse.json(
      { error: 'Failed to create question' },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    const { setId } = await params;
    const service = await getQuestionsService();
    const deletedCount = await service.deleteQuestionsByHomeworkSet(setId);
    return NextResponse.json({ 
      message: `Deleted ${deletedCount} questions`,
      deletedCount 
    });
  } catch (error) {
    console.error('Error deleting questions:', error);
    return NextResponse.json(
      { error: 'Failed to delete questions' },
      { status: 500 }
    );
  }
}
