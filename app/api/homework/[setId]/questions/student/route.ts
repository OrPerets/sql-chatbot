import { gradingAccessError } from "@/lib/grading-access";
import { NextResponse } from 'next/server';
import { getRenderedQuestionsForStudents, HomeworkSetNotFoundError } from '@/lib/student-questions';

interface RouteParams {
  params: Promise<{ setId: string }>;
}

export async function POST(request: Request, { params }: RouteParams) {
  const denied = await gradingAccessError(request);
  if (denied) return denied;

  try {
    const { setId } = await params;
    const body = await request.json().catch(() => ({}));
    const studentIds = Array.isArray(body.studentIds)
      ? body.studentIds.filter((studentId: unknown): studentId is string => typeof studentId === 'string' && studentId.trim().length > 0)
      : [];

    if (studentIds.length === 0) {
      return NextResponse.json({ error: 'studentIds must contain at least one student ID' }, { status: 400 });
    }

    const answerKeys = body.answerKeysByStudent;
    if (answerKeys !== undefined && (!answerKeys || typeof answerKeys !== "object" || Array.isArray(answerKeys) ||
      !Object.values(answerKeys).every(ids => Array.isArray(ids) && ids.every(id => typeof id === "string")))) {
      return NextResponse.json({ error: "Invalid submitted question IDs." }, { status: 400 });
    }
    const questionsByStudent = await getRenderedQuestionsForStudents(setId, studentIds, answerKeys);
    return NextResponse.json(questionsByStudent);
  } catch (error) {
    if (error instanceof HomeworkSetNotFoundError) {
      return NextResponse.json(
        {
          success: false,
          error: 'Homework set not found',
        },
        { status: 404 },
      );
    }

    console.error('Error getting questions for students:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to get questions for students',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}
