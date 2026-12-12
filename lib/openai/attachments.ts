import { executeWithRetry } from "@/lib/database";

export async function recordAttachment(owner: string, fileId: string) {
  await executeWithRetry(async db => db.collection("chatAttachments").insertOne({ owner, fileId, createdAt: new Date() }));
}

export async function ownsAttachments(owner: string, fileIds: string[]) {
  const ids = [...new Set(fileIds)];
  return executeWithRetry(async db => await db.collection("chatAttachments").countDocuments({ owner, fileId: { $in: ids } }) === ids.length);
}
