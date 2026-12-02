/** @jest-environment node */
import { SubmissionsService } from "@/lib/submissions";
import type { Submission, GradeReviewUpdate } from "@/app/homework/types";
import type { Db } from "mongodb";

jest.mock("@/lib/student-questions", () => ({ getRenderedQuestionsForStudent: jest.fn() }));
jest.mock("@/lib/data-collection-hooks", () => ({ trackStudentPerformance: jest.fn() }));

function setup(status: Submission["status"] = "submitted", legacy = false) {
  let record: Submission = {
    id: "s", homeworkSetId: "hw", studentId: "learner", status, attemptNumber: 1,
    answers: { a: { sql: "SELECT 1", feedback: { questionId: "a", score: 4, rubricBreakdown: [] } }, b: { sql: "SELECT 2" } },
    overallScore: status === "graded" ? 4 : 0,
    ...(status === "graded" && { gradedAt: "2026-01-01T00:00:00Z" }),
  };
  if (legacy) delete (record as Partial<Submission>).attemptNumber;
  const coll = {
    findOne: jest.fn(async () => structuredClone(record)),
    findOneAndUpdate: jest.fn(async (filter, update) => {
      if ((record.updatedAt ?? null) !== filter.updatedAt || record.status !== filter.status || (record.attemptNumber ?? null) !== filter.attemptNumber) return null;
      record = { ...record, ...update.$set };
      if (update.$unset?.gradingDraft !== undefined) delete record.gradingDraft;
      return structuredClone(record);
    }),
  };
  const service = new SubmissionsService({ collection: () => coll } as unknown as Db);
  const write = (action: GradeReviewUpdate["action"], feedback: GradeReviewUpdate["feedback"], at = record.updatedAt ?? null) =>
    service.gradeSubmission("s", { action, feedback, expectedUpdatedAt: at, expectedStatus: record.status as "submitted" | "graded", attemptNumber: 1 });
  return { service, coll, write };
}

it("keeps drafts private across reloads and only publishes a complete, explicitly finalized review", async () => {
  const { service, write } = setup();
  const draft = await write("draft", { a: {score: 2.25}, b: { instructorNotes: "Partial review", instructorNotesSource: "instructor" } });
  expect(draft).toMatchObject({ status: "submitted", overallScore: 0, answers: { a: {feedback: {score: 2.25}} } });
  const visible = await service.getSubmissionById("s");
  expect(visible).not.toHaveProperty("gradingDraft");
  expect(visible!.gradedAt).toBeUndefined();
  expect(visible!.answers.a.feedback?.score).toBe(4);
  expect(visible!.answers.b.feedback).toBeUndefined();
  expect((await service.getSubmissionById("s", true))!.answers.b.feedback?.instructorNotes).toBe("Partial review");
  await expect(write("finalize", {})).rejects.toMatchObject({ status: 422 });
  const final = await write("finalize", { b: { score: 1.5 } });
  expect(final).toMatchObject({status: "graded", overallScore: 3.75, gradedAt: expect.any(String)});
  expect(final).not.toHaveProperty("gradingDraft");
  expect((await service.getSubmissionById("s"))!.answers.b.feedback).toMatchObject({score: 1.5, instructorNotes: "Partial review"});
});

it("retains previously published data during corrections and detects competing saves on both sides of a read", async () => {
  const { service, coll, write } = setup("graded");
  await write("draft", {a: {score: 3}});
  const published = await service.getSubmissionById("s");
  expect(published).toMatchObject({status: "graded", overallScore: 4, gradedAt: "2026-01-01T00:00:00Z", answers: {a: {feedback: {score: 4}}}});
  await expect(write("draft", {a:{score: 2}}, null)).rejects.toMatchObject({status:409});
  coll.findOneAndUpdate.mockResolvedValueOnce(null);
  await expect(write("finalize", {})).rejects.toMatchObject({status:409});
  expect((await write("finalize", {}))!.overallScore).toBe(3);
});


it("edits and finalizes a historical submission without an attempt number or update timestamp", async () => {
  const { service, write } = setup("submitted", true);
  expect((await service.getSubmissionById("s", true))!.attemptNumber).toBe(1);
  await write("draft", { a: {score: 7}, b: {score: 0} });
  const before = await service.getSubmissionById("s", true);
  expect(before).toMatchObject({attemptNumber: 1, gradingDraft: {attemptNumber: 1}});
  expect(await write("finalize", {})).toMatchObject({status: "graded", overallScore:7, attemptNumber:1});
});

it("accepts learner text while preserving server feedback, and keeps submitted attempts closed", async () => {
  const current = { id: "s", studentId: "learner", homeworkSetId: "hw", status: "in_progress", attemptNumber: 2, answers: {a: {sql:"x"}} };
  const findOne = jest.fn().mockResolvedValue(current);
  const findOneAndUpdate = jest.fn().mockResolvedValue(current);
  const service = new SubmissionsService({ collection: () => ({ findOne, findOneAndUpdate }) } as unknown as Db);
  const update = {studentId: "learner", answers: {a: {sql:"new", feedback: { questionId: "a", score: 9, rubricBreakdown: [] }}}};
  await service.saveSubmissionDraft("hw", update);
  expect(findOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({status:"in_progress", attemptNumber:2}),
    {$set:{updatedAt:expect.any(String),"answers.a.sql":"new"}}, expect.any(Object));
  findOne.mockResolvedValue({...current, status:"graded"});
  findOneAndUpdate.mockClear().mockResolvedValue(null);
  await expect(service.saveSubmissionDraft("hw", update)).rejects.toMatchObject({status:409});
  expect(findOneAndUpdate).not.toHaveBeenCalled();
  await expect(service.submitSubmission("hw", "learner")).rejects.toMatchObject({status:409});
  expect(findOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({status:"in_progress", studentId:"learner"}), expect.any(Object), expect.any(Object));
});

it("stores only server-computed execution feedback on the matching open attempt and rejects stale results", async () => {
  const snapshot = { id:"s", homeworkSetId:"hw", studentId:"learner", status:"in_progress", attemptNumber:2, answers:{a:{sql:"old"}} };
  const updateOne = jest.fn().mockResolvedValue({matchedCount:1});
  const service = new SubmissionsService({collection: () => ({findOne:jest.fn().mockResolvedValue(snapshot), updateOne})} as unknown as Db);
  const questions = jest.spyOn(jest.requireMock("@/lib/student-questions"), "getRenderedQuestionsForStudent");
  questions.mockResolvedValue([{id:"a", datasetId:"course"}]);
  const feedback = {questionId:"a", score:8, autoNotes:"Completed", rubricBreakdown:[]};
  const result = {feedback, columns:[], rows:[], executionMs:4, truncated:false};
  const run = jest.spyOn(service as any, "runSubmissionSql").mockResolvedValue(result);
  const payload = {questionId:"a", submissionId:"s", setId:"hw", studentId:"learner", sql:"SELECT 1", attemptNumber:2};
  expect(await service.executeSqlForSubmission(payload)).toEqual(result);
  expect(updateOne).toHaveBeenCalledWith(expect.objectContaining({status:"in_progress", studentId:"learner", attemptNumber:2, "answers.a":snapshot.answers.a}),
    {$set:expect.objectContaining({"answers.a":expect.objectContaining({sql:"SELECT 1", feedback, executionCount:1})})});
  updateOne.mockResolvedValue({matchedCount:0});
  await expect(service.executeSqlForSubmission(payload)).rejects.toMatchObject({status:409});
  await expect(service.executeSqlForSubmission({...payload, questionId:"unassigned"})).rejects.toMatchObject({status:404});
  expect(run).toHaveBeenCalledTimes(2);
});
