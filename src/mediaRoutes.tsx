import { Elysia, t } from "elysia";
import { supabase } from "./db";
import { requireBuildingAccess } from "./permissions";
import * as sql from "./sql";

export const mediaRoutes = new Elysia()
  .get("/tasks/:taskId/media", async ({ params, cookie: { session } }) => {
    await requireBuildingAccess(session?.value, { kind: "task", id: params.taskId }, "view");
    return await sql.getMediaFromTask(params.taskId);
  })
  .post(
    "/tasks/:taskId/media",
    async ({ params, body, cookie: { session }, set }) => {
      const taskId = params.taskId;
      const { user } = await requireBuildingAccess(session?.value, { kind: "task", id: taskId }, "edit");
      const file = body.file;

      await sql.ensureMediaBucket();

      const fileExtension = file.name.split(".").pop() || "bin";
      const fileKey = `tasks/${taskId}/${Date.now()}-${Math.random().toString(36).substring(2, 7)}.${fileExtension}`;

      const { error: uploadError } = await supabase.storage
        .from(sql.MEDIA_BUCKET)
        .upload(fileKey, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        set.status = 500;
        return { error: uploadError.message };
      }

      const newMedia = await sql.addMedia({
        taskId,
        uploadedBy: user.username,
        fileKey,
        originalName: file.name,
        mediaType: file.type,
      });

      if (!newMedia) {
        await sql.removeFiles(sql.MEDIA_BUCKET, [fileKey]);
        set.status = 500;
        return { error: "Failed to save attachment metadata." };
      }

      return newMedia;
    },
    {
      body: t.Object({
        file: t.File(),
      }),
    },
  );
