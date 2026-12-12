import { AdminAuthError, requireInstructorOrAdmin } from "@/lib/admin-auth";
import { submissionStudentId } from "@/lib/grading-access";
import { NextRequest, NextResponse } from 'next/server';
import { getLecturerPreviewQuestions, getRenderedQuestionsForStudent, HomeworkSetNotFoundError } from '@/lib/student-questions';

interface RouteParams {
  params: Promise<{
    setId: string;
    studentId: string;
  }>;
}

/**
 * GET /api/homework/[setId]/questions/student/[studentId] - Get questions for a specific student
 * This endpoint automatically generates parametric questions if they don't exist
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { setId, studentId: requested } = await params;
    if (request.nextUrl.searchParams.get("preview") === "true") {
      await requireInstructorOrAdmin(request);
      return NextResponse.json(await getLecturerPreviewQuestions(setId));
    }
    const studentId = await submissionStudentId(request, requested);
    if (studentId instanceof Response) return studentId;
    
    console.log(`🎓 Getting questions for student ${studentId} in homework set ${setId}`);
    const review = request.nextUrl.searchParams.get("review") === "1";
    if (review) await requireInstructorOrAdmin(request);
    const questions = await getRenderedQuestionsForStudent(setId, studentId, review ? {
      createMissingInstances: false, answerQuestionIds: request.nextUrl.searchParams.getAll("answer"),
    } : undefined);
    console.log(`📋 Returning ${questions.length} questions for student ${studentId}`);

    return NextResponse.json(questions);
    
  } catch (error) {
    if (error instanceof AdminAuthError) return NextResponse.json({error:"Forbidden"}, {status:403});
    if (error instanceof HomeworkSetNotFoundError) {
      return NextResponse.json(
        {
          success: false,
          error: 'Homework set not found',
        },
        { status: 404 },
      );
    }

    console.error('Error getting questions for student:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: 'Failed to get questions for student',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
