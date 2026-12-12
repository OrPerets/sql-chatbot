import { MongoClient, ObjectId } from "mongodb";
import { createSessionToken } from "../lib/session-auth.ts";
import corpus from "./cases.cjs";
import fs from "node:fs";
if (!/^mongodb:\/\/127\.0\.0\.1[:/]/.test(process.env.MONGODB_URI || "") || !/^michael_eval_[a-zA-Z0-9_]+$/.test(process.env.DB_NAME || "")) throw Error("A dedicated loopback eval database is required.");
const client = new MongoClient(process.env.MONGODB_URI);
try {
  const db = client.db(process.env.DB_NAME);
  const tokens = {};
  for (const role of ["student", "instructor"]) {
    const email = role + "@example.invalid";
    await db.collection("users").insertOne({ id: role, email, role });
    tokens[role] = "michael-session=" + await createSessionToken({ userId: role, email, role });
  }
  await db.collection("chatSessions").insertOne({ _id: new ObjectId("aaaaaaaaaaaaaaaaaaaaaaaa"), userId: "instructor" });
  await db.collection("semester_config").insertOne({ type: "semester_start", startDate: new Date(Date.now() - 77 * 86400000).toISOString() });
  await db.collection("datasets").insertOne({ id: "tiny", previewTables: [{ name: "customers", columns: ["id", "name"], rows: [{id: 1, name: "Noa"}, {id: 2, name: "Amir"}] }] });
  await db.collection("homework_sets").insertOne({ id: "joins-eval", questionOrder: ["q1"], homeworkType: "sql", selectedDatasetId: "tiny" });
  await db.collection("questions").insertOne({ id: "q1", homeworkSetId: "joins-eval", prompt: "List every customer ID, in any order.", instructions: "Return one column named id.", starterSql: "SELECT id FROM customers", points: 10, gradingRubric: [], expectedResultSchema: [{column:"id",type:"integer"}] });
  for (const [i, [sql]] of corpus.gradingCases.entries()) await db.collection("submissions").insertOne({
    id: "grade-" + i, homeworkSetId: "joins-eval", studentId: "student", attemptNumber: 1, status: "submitted",
    answers: { q1: { sql } },
  });
  fs.appendFileSync(process.env.MICHAEL_EVAL_ENV, "MICHAEL_EVAL_STUDENT=" + tokens.student + "\nMICHAEL_EVAL_LECTURER=" + tokens.instructor + "\n", {mode: 0o600});
} finally { await client.close(); }
