import { MongoClient } from "mongodb";

export function gradingTestDatabase(baseURL: string | undefined) {
  const uri = process.env.GRADING_E2E_MONGODB_URI;
  const name = "sql_chatbot_grading_test";
  if (
    !uri || !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(uri) ||
    uri !== process.env.MONGODB_URI || process.env.DB_NAME !== name ||
    !baseURL || !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname)
  ) {
    throw new Error("Set GRADING_E2E_MONGODB_URI and MONGODB_URI to the same loopback test server, and DB_NAME=sql_chatbot_grading_test.");
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  return { client, db: client.db(name) };
}
