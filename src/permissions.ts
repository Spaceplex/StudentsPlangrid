import { requireUser, RouteError } from "./auth";
import * as sql from "./sql";

export const isId = (value: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

type Resource = { kind: "building" | "sheet" | "task"; id: string };

async function getBuildingId({ kind, id }: Resource) {
  if (!isId(id)) return null;
  if (kind === "building") return id;
  const sheetId = kind === "sheet" ? id : await sql.getTaskSheet(id);
  return sheetId ? sql.getSheetBuilding(sheetId) : null;
}

export async function requireBuildingAccess(token: unknown, resource: Resource, action: "view" | "edit") {
  const user = await requireUser(token);
  const buildingId = await getBuildingId(resource);
  if (!buildingId) throw new RouteError(404, "Resource not found.");
  const role = user.is_admin ? "editor" : await sql.getBuildingRole(buildingId, user.id);
  if (!role) throw new RouteError(404, "Resource not found.");
  if (action === "edit" && role !== "editor") throw new RouteError(403, "Editing requires editor access.");
  return { user, canEdit: role === "editor" };
}
