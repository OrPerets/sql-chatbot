import { ObjectId } from "mongodb";
import { COLLECTIONS, executeWithRetry } from "@/lib/database";
import { resolveAuthenticatedSession } from "@/lib/session-auth";

export async function chatActor(request: Request) {
  const account = await resolveAuthenticatedSession(request, "chat");
  if (!account) return null;
  const email = account.user.email?.trim().toLowerCase();
  const identifiers = [account.userId, account.user._id?.toString(), account.user.id, email].filter((id): id is string => Boolean(id));
  return { id: account.userId, email, identifiers };
}

export async function ownsChat(chatId: string, actor: NonNullable<Awaited<ReturnType<typeof chatActor>>>) {
  if (!ObjectId.isValid(chatId)) return false;
  return executeWithRetry(async db => Boolean(await db.collection(COLLECTIONS.CHAT_SESSIONS)
    .findOne({ _id: new ObjectId(chatId), userId: { $in: actor.identifiers } }, { projection: { _id: 1 } })));
}
