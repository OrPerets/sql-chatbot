/** @jest-environment node */
import type { Db } from "mongodb";
import { COLLECTIONS } from "@/lib/database";
import { SubmissionsService } from "@/lib/submissions";
import { getLecturerPreviewQuestions } from "@/lib/student-questions";

jest.mock("@/lib/student-questions", () => ({ getLecturerPreviewQuestions: jest.fn() }));

it("executes a lecturer's preview against personalized sample tables without touching learner records", async () => {
  const setId = "632300000000000000000013";
  const datasetId = "632300000000000000000012";
  jest.mocked(getLecturerPreviewQuestions).mockResolvedValue([{
    id: "question", prompt: "Count students", instructions: "", points: 5, maxAttempts: 3,
    expectedResultSchema: [{column:"n", type:"number"}], gradingRubric:[], datasetId,
  }]);

  const collection = jest.fn((name: string) => {
    if (name === COLLECTIONS.HOMEWORK_SETS) return { findOne: async () => ({ id: setId, title: "Preview", selectedDatasetId: datasetId }) };
    if (name === COLLECTIONS.DATASETS) return { findOne: async () => ({ id: datasetId, name: "Exercise", connectionUri: "mock://exercise3-college" }) };
    throw new Error(`Unexpected access to ${name}`);
  });
  const service = new SubmissionsService({collection} as unknown as Db);
  const result = await service.executeSqlForSubmission({
    setId, questionId:"question", sql:"SELECT COUNT(*) AS n FROM Students",
    studentId:"student-demo", submissionId:"local-preview", attemptNumber:1, preview:true,
  });
  expect(result?.rows[0]?.n).toBeGreaterThan(0);
  expect(collection).not.toHaveBeenCalledWith(COLLECTIONS.SUBMISSIONS);
});
