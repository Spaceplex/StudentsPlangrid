import { supabase } from "./db";
import { Buffer } from "buffer";

export interface User {
  id: string;
  username: string;
  is_admin: boolean;
}

export type BuildingRole = "viewer" | "editor";
export type BuildingAccess = BuildingRole | "none";

export async function getUsers(): Promise<User[]> {
  const { data, error } = await supabase
    .from("app_users").select("id, username, is_admin").order("username");
  if (error) throw error;
  return data;
}

export async function getUserCredentials(username: string): Promise<(User & { password_hash: string }) | null> {
  const { data, error } = await supabase
    .from("app_users").select("id, username, is_admin, password_hash")
    .eq("username", username).maybeSingle();
  if (error) throw error;
  return data;
}

export async function createUser(username: string, passwordHash: string): Promise<{ id: string } | null> {
  const { data, error } = await supabase.from("app_users")
    .insert({ username, password_hash: passwordHash }).select("id").single();
  if (error?.code === "23505") return null;
  if (error) throw error;
  return data;
}

export async function saveSession(session: { token_hash: string; user_id: string; expires_at: string }) {
  const { error } = await supabase.from("app_sessions").insert(session);
  if (error) throw error;
}

export async function deleteSession(tokenHash: string) {
  const { error } = await supabase.from("app_sessions").delete().eq("token_hash", tokenHash);
  if (error) throw error;
}

export async function getSessionUser(tokenHash: string): Promise<User | null> {
  const { data: session, error } = await supabase.from("app_sessions").select("user_id")
    .eq("token_hash", tokenHash).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw error;
  if (!session) return null;

  const { data, error: userError } = await supabase.from("app_users").select("id, username, is_admin")
    .eq("id", session.user_id).maybeSingle();
  if (userError) throw userError;
  return data;
}

export async function getBuildingRole(buildingId: string, userId: string): Promise<BuildingRole | null> {
  const { data, error } = await supabase.from("building_memberships").select("role")
    .eq("building_id", buildingId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.role ?? null;
}

export async function getBuildingMembers(buildingId: string): Promise<{ user_id: string; role: BuildingRole }[]> {
  const { data, error } = await supabase.from("building_memberships").select("user_id, role")
    .eq("building_id", buildingId);
  if (error) throw error;
  return data;
}

export async function setBuildingAccess(buildingId: string, userIds: string[], access: BuildingAccess) {
  const members = supabase.from("building_memberships");
  const result = access === "none"
    ? await members.delete().eq("building_id", buildingId).in("user_id", userIds)
    : await members.upsert(userIds.map((userId) => ({
        building_id: buildingId, user_id: userId, role: access,
      })), { onConflict: "building_id,user_id" });
  if (result.error) throw result.error;
}

export interface Project { // Alias for buildings idk
  id: string;
  name: string;
  created_at: string;
}

export interface Sheet {
  id: string;
  building_id: string; // also the project_id semantically
  name: string;
  pdf_key: string;
  created_at: string;
  canvas_size: string | null;
}

export interface Task {
  id: string;
  sheet_id: string;
  name: string;
  description: string;
  x_coord: number;
  y_coord: number;
  color: string;
  created_at: string;
  status: string;
  created_by: string;
  assigned_to: string | null;
}

export interface Media {
  id: string;
  task_id: string;
  uploaded_by: string;
  file_key: string;
  original_name: string;
  media_type: string;
  url: string | null;
  created_at: string;
}

export async function addProject(projectName: string): Promise<boolean> {
  const { error } = await supabase
    .from("buildings")
    .insert([{ name: projectName }]);
  if (error) {
    console.error("Failed to add project:", error.message);
    return false;
  }
  return true;
}

export async function getProjects(user: User): Promise<Project[]> {
  const buildings = supabase.from("buildings");
  if (user.is_admin) {
    const { data, error } = await buildings.select("*").order("name");
    if (error) throw error;
    return data;
  }

  const { data: memberships, error: membershipError } = await supabase.from("building_memberships")
    .select("building_id").eq("user_id", user.id);
  if (membershipError) throw membershipError;
  if (memberships.length === 0) return [];

  const { data, error } = await buildings.select("*")
    .in("id", memberships.map(({ building_id }) => building_id)).order("name");
  if (error) throw error;
  return data;
}

export async function getSheetBuilding(sheetId: string): Promise<string | null> {
  const { data, error } = await supabase.from("sheets").select("building_id").eq("id", sheetId).maybeSingle();
  if (error) throw error;
  return data?.building_id ?? null;
}

export async function getTaskSheet(taskId: string): Promise<string | null> {
  const { data, error } = await supabase.from("tasks").select("sheet_id").eq("id", taskId).maybeSingle();
  if (error) throw error;
  return data?.sheet_id ?? null;
}

export async function getProject(projectId: string): Promise<Project | null> {
  const { data, error } = await supabase
    .from("buildings")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function getSheetsFromProject(buildingId: string): Promise<Sheet[]> {
  const { data, error } = await supabase
    .from("sheets")
    .select("*")
    .eq("building_id", buildingId);
  if (error || !data) return [];
  return data;
}

export const SHEET_BUCKET = "floor-plans";

let bucketReady: Promise<void> | null = null;
const ensureSheetBucket = () =>
  (bucketReady ??= (async () => {
    const { error } = await supabase.storage.createBucket(SHEET_BUCKET, {
      public: false,
    });
    if (error && !/already exists/i.test(error.message)) {
      console.error("Failed to create sheet bucket:", error.message);
    }
  })());

export async function uploadSheetPdf(
  buildingId: string,
  file: File,
): Promise<string | null> {
  await ensureSheetBucket();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `sheets/${buildingId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage
    .from(SHEET_BUCKET)
    .upload(key, file, { contentType: "application/pdf", upsert: false });
  if (error) {
    console.error("Failed to upload sheet PDF:", error.message);
    return null;
  }
  return key;
}

export async function addSheet(
  buildingId: string,
  sheet: { name: string; pdfKey: string; canvasSize: string | null },
): Promise<Sheet | null> {
  const { data, error } = await supabase
    .from("sheets")
    .insert([
      {
        building_id: buildingId,
        name: sheet.name,
        pdf_key: sheet.pdfKey,
        canvas_size: sheet.canvasSize,
      },
    ])
    .select("*")
    .single();
  if (error || !data) {
    console.error("Failed to add sheet:", error?.message);
    return null;
  }
  return data;
}

export async function getSheetPdfUrl(pdfKey: string): Promise<string | null> {
  if (!pdfKey) return null;
  const { data, error } = await supabase.storage
    .from(SHEET_BUCKET)
    .createSignedUrl(pdfKey, 5 * 60);
  if (error || !data) return null;
  return data.signedUrl;
}

export async function getTasksFromSheet(sheetId: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("sheet_id", sheetId);
  if (error || !data) return [];
  return data;
}

export async function addTask(sheetId: string, task: Omit<Task, "id" | "created_at" | "sheet_id">): Promise<boolean> {
  const { error } = await supabase
    .from("tasks")
    .insert([{ sheet_id: sheetId, ...task }]);
  return !error;
}

export async function createTask(
  sheetId: string,
  task: Omit<Task, "id" | "created_at" | "sheet_id">,
): Promise<Task | null> {
  const { data, error } = await supabase
    .from("tasks")
    .insert([{ sheet_id: sheetId, ...task }])
    .select("*")
    .single();
  if (error || !data) {
    console.error("Failed to create task:", error?.message);
    return null;
  }
  return data;
}

export async function updateTask(
  taskId: string,
  task: Pick<Task, "name" | "description" | "color" | "status" | "assigned_to">,
): Promise<Task | null> {
  const { data, error } = await supabase
    .from("tasks")
    .update(task)
    .eq("id", taskId)
    .select("*")
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export const MEDIA_BUCKET = "task-media";

export async function ensureMediaBucket() {
  const { data: bucket, error } = await supabase.storage.getBucket(MEDIA_BUCKET);
  if (bucket) {
    if (bucket.public) throw new Error("Apply the permissions migration to make task-media private.");
    return;
  }
  if (error && !/not found/i.test(error.message)) throw error;
  const { error: createError } = await supabase.storage.createBucket(MEDIA_BUCKET, { public: false });
  if (createError && !/already exists/i.test(createError.message)) throw createError;
}

async function signMedia(media: Omit<Media, "url">): Promise<Media> {
  const { data } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(media.file_key, 5 * 60);
  return { ...media, url: data?.signedUrl ?? null };
}

export async function addMedia(attachment: {
  taskId: string;
  uploadedBy: string;
  fileKey: string;
  originalName: string;
  mediaType: string;
}): Promise<Media | null> {
  const { data, error } = await supabase
    .from("attachments")
    .insert([
      {
        task_id: attachment.taskId,
        uploaded_by: attachment.uploadedBy,
        file_key: attachment.fileKey,
        original_name: attachment.originalName,
        media_type: attachment.mediaType,
      },
    ])
    .select("*")
    .single();

  if (error || !data) return null;

  return signMedia(data);
}

export async function getMediaFromTask(taskId: string): Promise<Media[]> {
  const { data, error } = await supabase
    .from("attachments")
    .select("*")
    .eq("task_id", taskId);

  if (error || !data) return[];

  if (data.length) await ensureMediaBucket();
  return Promise.all(data.map(signMedia));
}

export async function removeFiles(bucket: string, keys: string[]): Promise<boolean> {
  if (keys.length === 0) return true;
  const { error } = await supabase.storage.from(bucket).remove(keys);
  if (error) console.error(`Failed to remove files from ${bucket}:`, error.message);
  return !error;
}

async function removeTaskMedia(taskIds: string[]): Promise<boolean> {
  if (taskIds.length === 0) return true;
  const { data, error } = await supabase
    .from("attachments")
    .select("file_key")
    .in("task_id", taskIds);
  if (error) return false;
  return removeFiles(MEDIA_BUCKET, data.map((attachment) => attachment.file_key));
}

// Removes the stored files (task media + floor plan PDFs) for these sheets.
// The rows themselves cascade in the database, see supabase/schema.sql.
async function removeSheetFiles(sheets: Pick<Sheet, "id" | "pdf_key">[]): Promise<boolean> {
  if (sheets.length === 0) return true;
  const { data: tasks, error } = await supabase
    .from("tasks")
    .select("id")
    .in("sheet_id", sheets.map((sheet) => sheet.id));
  if (error) return false;
  if (!(await removeTaskMedia(tasks.map((task) => task.id)))) return false;
  return removeFiles(SHEET_BUCKET, sheets.map((sheet) => sheet.pdf_key).filter(Boolean));
}

export async function deleteTaskWithAttachments(taskId: string): Promise<boolean> {
  if (!(await removeTaskMedia([taskId]))) return false;

  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", taskId)
    .select("id")
    .maybeSingle();
  return !error && !!data;
}

export async function deleteSheet(sheetId: string): Promise<boolean> {
  const { data: sheet, error: sheetError } = await supabase
    .from("sheets")
    .select("id, pdf_key")
    .eq("id", sheetId)
    .maybeSingle();
  if (sheetError || !sheet) return false;
  if (!(await removeSheetFiles([sheet]))) return false;

  const { data, error } = await supabase
    .from("sheets")
    .delete()
    .eq("id", sheetId)
    .select("id")
    .maybeSingle();
  return !error && !!data;
}

export async function deleteProject(projectId: string): Promise<boolean> {
  const project = await getProject(projectId);
  if (!project) return false;
  if (!(await removeSheetFiles(await getSheetsFromProject(projectId)))) return false;

  const { data, error } = await supabase
    .from("buildings")
    .delete()
    .eq("id", projectId)
    .select("id")
    .maybeSingle();
  return !error && !!data;
}
