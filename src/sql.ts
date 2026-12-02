import { supabase } from "./db";
import { Buffer } from "buffer";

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
  public_url: string;
  created_at: string;
}

export type UserRole = "admin" | "contractor";

export interface User {
  id: string;
  umbc_id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export interface UserWithPassword extends User {
  password_hash: string;
}

export async function findUserByLogin(
  login: string,
): Promise<UserWithPassword | null> {
  const cleaned = login.trim();
  if (!cleaned) return null;

  const byEmail = await supabase
    .from("users")
    .select("*")
    .eq("email", cleaned.toLowerCase())
    .maybeSingle();
  if (byEmail.error) {
    console.error("Failed to look up user by email:", byEmail.error.message);
    return null;
  }
  if (byEmail.data) return byEmail.data;

  const byUmbcId = await supabase
    .from("users")
    .select("*")
    .eq("umbc_id", cleaned)
    .maybeSingle();
  if (byUmbcId.error) {
    console.error("Failed to look up user by UMBC ID:", byUmbcId.error.message);
    return null;
  }
  return byUmbcId.data ?? null;
}

export async function addUser(user: {
  umbcId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}): Promise<{ user?: User; error?: string }> {
  const { data, error } = await supabase
    .from("users")
    .insert([
      {
        umbc_id: user.umbcId,
        name: user.name,
        email: user.email,
        password_hash: user.passwordHash,
        role: user.role,
      },
    ])
    .select("id, umbc_id, name, email, role, created_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      return { error: "An account with that email or UMBC ID already exists." };
    }
    console.error("Failed to create user:", error?.message);
    return { error: "Could not create account. Please try again." };
  }
  return { user: data };
}

export async function getUserById(id: string): Promise<User | null> {
  if (!id) return null;
  const { data, error } = await supabase
    .from("users")
    .select("id, umbc_id, name, email, role, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function getUsersByRole(role: UserRole): Promise<User[]> {
  const { data, error } = await supabase
    .from("users")
    .select("id, umbc_id, name, email, role, created_at")
    .eq("role", role)
    .order("name");
  if (error || !data) return [];
  return data;
}

export interface ProjectMember {
  id: string;
  project_id: string;
  user_id: string;
  umbc_id: string;
  name: string;
  email: string;
}

export async function getProjectMembers(
  projectId: string,
): Promise<ProjectMember[]> {
  const { data, error } = await supabase
    .from("project_members")
    .select("id, project_id, user_id")
    .eq("project_id", projectId);
  if (error || !data || data.length === 0) return [];

  const userIds = data.map((member) => member.user_id);
  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, umbc_id, name, email")
    .in("id", userIds);
  if (usersError || !users) return [];

  const usersById = new Map(users.map((user) => [user.id, user]));
  return data.flatMap((member) => {
    const user = usersById.get(member.user_id);
    if (!user) return [];
    return [
      {
        id: member.id,
        project_id: member.project_id,
        user_id: member.user_id,
        umbc_id: user.umbc_id,
        name: user.name,
        email: user.email,
      },
    ];
  });
}

export async function addProjectMember(
  projectId: string,
  userId: string,
): Promise<boolean> {
  const { error } = await supabase
    .from("project_members")
    .upsert([{ project_id: projectId, user_id: userId }], {
      onConflict: "project_id,user_id",
      ignoreDuplicates: true,
    });
  if (error) {
    console.error("Failed to add project member:", error.message);
    return false;
  }
  return true;
}

// Everyone, admins included, only sees the projects they were added to.
export async function getProjectsForUser(user: User): Promise<Project[]> {
  const [projects, { data: members }] = await Promise.all([
    getProjects(),
    supabase.from("project_members").select("project_id").eq("user_id", user.id),
  ]);
  const mine = new Set((members ?? []).map((member) => member.project_id));
  return projects.filter((project) => mine.has(project.id));
}

// Older projects that no admin has been added to yet. Admins can see their
// names and claim them, but can't open them until they do.
export async function getUnclaimedProjects(): Promise<Project[]> {
  const [projects, admins, { data: members }] = await Promise.all([
    getProjects(),
    getUsersByRole("admin"),
    supabase.from("project_members").select("project_id, user_id"),
  ]);
  const adminIds = new Set(admins.map((admin) => admin.id));
  const claimed = new Set(
    (members ?? [])
      .filter((member) => adminIds.has(member.user_id))
      .map((member) => member.project_id),
  );
  return projects.filter((project) => !claimed.has(project.id));
}

export async function canAccessProject(user: User, projectId: string): Promise<boolean> {
  const projects = await getProjectsForUser(user);
  return projects.some((project) => project.id === projectId);
}

export async function getTaskProjectId(taskId: string): Promise<string | null> {
  const { data: task } = await supabase
    .from("tasks")
    .select("sheet_id")
    .eq("id", taskId)
    .maybeSingle();
  if (!task) return null;
  const sheet = await getSheetById(task.sheet_id);
  return sheet?.building_id ?? null;
}

export async function addProject(projectName: string): Promise<Project | null> {
  const { data, error } = await supabase
    .from("buildings")
    .insert([{ name: projectName }])
    .select("*")
    .single();
  if (error || !data) {
    console.error("Failed to add project:", error?.message);
    return null;
  }
  return data;
}

export async function getProjects(): Promise<Project[]> {
  const { data, error } = await supabase
    .from("buildings")
    .select("*");
  if (error || !data) return [];
  return data;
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

export async function getSheetById(sheetId: string): Promise<Sheet | null> {
  const { data, error } = await supabase
    .from("sheets")
    .select("*")
    .eq("id", sheetId)
    .maybeSingle();
  if (error || !data) return null;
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
    .createSignedUrl(pdfKey, 60 * 60);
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
const MEDIA_URL_TTL = 60 * 60;

const mediaUrl = async (fileKey: string): Promise<string> => {
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrl(fileKey, MEDIA_URL_TTL);
  if (data?.signedUrl) return data.signedUrl;
  if (error) console.error("Failed to sign media URL:", error.message);
  const { data: publicData } = supabase.storage
    .from(MEDIA_BUCKET)
    .getPublicUrl(fileKey);
  return publicData.publicUrl;
};

let mediaBucketReady: Promise<void> | null = null;
export const ensureMediaBucket = () =>
  (mediaBucketReady ??= (async () => {
    const { error } = await supabase.storage.getBucket(MEDIA_BUCKET);
    if (!error) return;
    const { error: createError } = await supabase.storage.createBucket(
      MEDIA_BUCKET,
      { public: true },
    );
    if (createError && !/already exists/i.test(createError.message)) {
      console.error("Failed to create media bucket:", createError.message);
    }
  })());

// Prototype function kinda
export async function addMedia(attachment: {
  taskId: string;
  uploadedBy: string;
  fileKey: string;
  originalName: string;
  mediaType: string;
}): Promise<Media | null> {
  await ensureMediaBucket();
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

  return {
    ...data,
    public_url: await mediaUrl(attachment.fileKey),
  };
}
export async function getMediaFromTask(taskId: string): Promise<Media[]> {
  await ensureMediaBucket();
  const { data, error } = await supabase
    .from("attachments")
    .select("*")
    .eq("task_id", taskId);

  if (error || !data) return [];

  return Promise.all(
    data.map(async (item) => ({
      ...item,
      public_url: await mediaUrl(item.file_key),
    })),
  );
}

async function removeFiles(bucket: string, keys: string[]): Promise<boolean> {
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
