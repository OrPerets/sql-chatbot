import { chatActor } from "@/lib/chat-access";
import { recordAttachment } from "@/lib/openai/attachments";
import { requireAdmin } from "@/lib/admin-auth";
import { openai } from "@/app/openai";
import { getOpenAIApiMode } from "@/lib/openai/api-mode";
import { courseFileScope, getOrCreateAppVectorStoreId } from "@/lib/openai/vector-store";

export const runtime = "nodejs";

type RouteRequest = Request & {
  formData?: () => Promise<FormData>;
};

function releaseAttributes(released: boolean, assignment: unknown) {
  const scope = released && typeof assignment === "string" ? assignment.trim() : "";
  return { course: courseFileScope(), released_to_students: released && !scope, released_to_assignment: scope };
}

export async function POST(request: RouteRequest) {
  const mode = getOpenAIApiMode();
  try {
    const actor = await chatActor(request);
    if (!actor) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return Response.json({ mode, error: "file is required." }, { status: 400 });
    }

    if (formData.get("purpose") === "attachment") {
      const uploaded = await openai.files.create({ file, purpose: "user_data" });
      try { await recordAttachment(actor.id, uploaded.id); }
      catch (error) { await openai.files.delete(uploaded.id); throw error; }
      return Response.json({ mode, fileId: uploaded.id });
    }
    await requireAdmin(request);
    const vectorStoreId = await getOrCreateVectorStore();
    const openaiFile = await openai.files.create({
      file,
      purpose: "assistants",
    });

    await openai.vectorStores.files.create(vectorStoreId, {
      file_id: openaiFile.id,
      attributes: releaseAttributes(formData.get("released") === "true", formData.get("assignment")),
    });

    return Response.json({ mode, fileId: openaiFile.id, vectorStoreId });
  } catch (error: any) {
    return Response.json(
      {
        mode,
        error: error?.message || "Failed to upload file.",
      },
      { status: error?.status || 500 }
    );
  }
}

export async function GET(request: Request) {
  const mode = getOpenAIApiMode();
  try {
    await requireAdmin(request);
    const vectorStoreId = await getOrCreateVectorStore();
    const fileList = await openai.vectorStores.files.list(vectorStoreId);

    const filesArray = await Promise.all(
      fileList.data.map(async (file) => {
        const fileDetails = await openai.files.retrieve(file.id);
        const vectorFileDetails = await openai.vectorStores.files.retrieve(
          file.id,
          { vector_store_id: vectorStoreId }
        );
        return {
          file_id: file.id,
          filename: fileDetails.filename,
          status: vectorFileDetails.status,
          released: Boolean(vectorFileDetails.attributes?.released_to_students || vectorFileDetails.attributes?.released_to_assignment) && vectorFileDetails.attributes?.course === courseFileScope(),
          assignment: vectorFileDetails.attributes?.released_to_assignment || "",
        };
      })
    );

    return Response.json({ mode, files: filesArray, vectorStoreId });
  } catch (error: any) {
    return Response.json(
      {
        mode,
        error: error?.message || "Failed to list files.",
      },
      { status: error?.status || 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const mode = getOpenAIApiMode();
  try {
    await requireAdmin(request);
    const body = await request.json();
    const fileId = body?.fileId;

    if (!fileId) {
      return Response.json({ mode, error: "fileId is required." }, { status: 400 });
    }

    const vectorStoreId = await getOrCreateVectorStore();
    await openai.vectorStores.files.delete(fileId, {
      vector_store_id: vectorStoreId,
    });

    return Response.json({ mode, deleted: true, fileId, vectorStoreId });
  } catch (error: any) {
    return Response.json(
      {
        mode,
        error: error?.message || "Failed to delete file.",
      },
      { status: error?.status || 500 }
    );
  }
}

async function getOrCreateVectorStore() {
  return getOrCreateAppVectorStoreId();
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const { fileId, released, assignment } = await request.json();
    if (typeof fileId !== "string" || typeof released !== "boolean") return Response.json({ error: "Invalid file visibility" }, { status: 400 });
    const vector_store_id = await getOrCreateVectorStore();
    const file = await openai.vectorStores.files.retrieve(fileId, { vector_store_id });
    await openai.vectorStores.files.update(fileId, { vector_store_id,
      attributes: { ...file.attributes, ...releaseAttributes(released, assignment) } });
    return Response.json({ fileId, released });
  } catch (error) {
    return Response.json({ error: "File update failed" }, { status: (error as { status?: number }).status || 500 });
  }
}
