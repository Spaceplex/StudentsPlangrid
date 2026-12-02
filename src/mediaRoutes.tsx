import { Elysia, t } from "elysia";
import { supabase } from "./db";
import * as sql from "./sql";

// Returns the logged in user if they can open this task's project.
const taskUser = async (cookieValue: string | undefined, taskId: string) => {
  const user = cookieValue ? await sql.getUserById(cookieValue) : null;
  if (!user) return null;
  const projectId = await sql.getTaskProjectId(taskId);
  if (!projectId || !(await sql.canAccessProject(user, projectId))) return null;
  return user;
};

export const mediaRoutes = new Elysia()
  .get("/tasks/:taskId/media", async ({ params, cookie: { auth_user }, set }) => {
    if (!(await taskUser(auth_user?.value as string | undefined, params.taskId))) {
      set.status = 404;
      return { error: "Task not found." };
    }
    return await sql.getMediaFromTask(params.taskId);
  })
  .post(
    "/tasks/:taskId/media",
    async ({ params, body, cookie: { auth_user }, set }) => {
      const taskId = params.taskId;
      const user = await taskUser(auth_user?.value as string | undefined, taskId);
      if (!user) {
        set.status = 404;
        return { error: "Task not found." };
      }
      const uploadedBy = user.name;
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
        uploadedBy,
        fileKey,
        originalName: file.name,
        mediaType: file.type,
      });

      if (!newMedia) {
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
