import { Elysia, t } from "elysia";
import * as elements from "typed-html";
import { requireAdmin, RouteError } from "./auth";
import { BaseHtml, SignOut, escapeHtml } from "./layout";
import { isId } from "./permissions";
import * as sql from "./sql";

const accessLabels: Record<sql.BuildingAccess, string> = {
  none: "No access",
  viewer: "Viewer",
  editor: "Editor",
};

async function AccessPage(admin: sql.User, buildingId: string | undefined, message = "") {
  const buildings = await sql.getProjects(admin);
  const building = buildingId ? buildings.find(({ id }) => id === buildingId) : buildings[0];
  if (buildingId && !building) throw new RouteError(404, "Building not found.");

  const [users, members] = building
    ? await Promise.all([sql.getUsers(), sql.getBuildingMembers(building.id)])
    : [[], []];
  const roles = new Map(members.map(({ user_id, role }) => [user_id, role]));
  const regularUsers = users.filter((user) => !user.is_admin);

  return (
    <BaseHtml title="Manage access">
      <body class="min-h-screen">
        <main class="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
          <header class="flex items-center justify-between">
            <a class="btn btn-ghost" href="/projects">Back to buildings</a>
            <SignOut />
          </header>
          <h1 class="text-2xl font-semibold">Manage building access</h1>
          {building ? (
            <div class="card space-y-5 p-4 sm:p-6">
              <form method="get" action="/admin/access" class="flex flex-wrap items-end gap-2">
                <label class="flex flex-1 flex-col gap-1">
                  <span class="label">Building</span>
                  <select class="input" name="building">
                    {buildings.map(({ id, name }) => (
                      <option value={id} selected={id === building.id}>{escapeHtml(name)}</option>
                    ))}
                  </select>
                </label>
                <button class="btn" type="submit">View users</button>
              </form>
              {message ? <p role="status" class="text-sm">{message}</p> : ""}
              {regularUsers.length ? (
                <form method="post" action="/admin/access" class="space-y-4">
                  <input type="hidden" name="buildingId" value={building.id} />
                  <fieldset class="divide-y divide-zinc-800">
                    <legend class="label mb-2">Select users</legend>
                    {regularUsers.map(({ id, username }) => (
                      <label class="flex items-center gap-3 py-3">
                        <input type="checkbox" name="userIds" value={id} />
                        <span class="min-w-0 flex-1 break-words">{escapeHtml(username)}</span>
                        <span class="badge">{accessLabels[roles.get(id) ?? "none"]}</span>
                      </label>
                    ))}
                  </fieldset>
                  <div class="flex flex-wrap items-end gap-2">
                    <label class="flex flex-1 flex-col gap-1">
                      <span class="label">New access</span>
                      <select class="input" name="access" required>
                        <option value="">Choose access</option>
                        {Object.entries(accessLabels).map(([value, label]) => <option value={value}>{label}</option>)}
                      </select>
                    </label>
                    <button class="btn btn-primary" type="submit">Apply to selected</button>
                  </div>
                </form>
              ) : <p class="muted">No users have registered yet.</p>}
            </div>
          ) : <p class="muted">Create a building to assign access.</p>}
        </main>
      </body>
    </BaseHtml>
  );
}

export const adminRoutes = new Elysia()
  .get("/admin/access", async ({ cookie: { session }, query }) =>
    AccessPage(await requireAdmin(session?.value), query.building, query.saved === "1" ? "Access updated." : ""))
  .post("/admin/access", async ({ cookie: { session }, body, redirect, set, status }) => {
    const admin = await requireAdmin(session?.value);
    const userIds = [...new Set([body.userIds ?? []].flat())];
    if (!isId(body.buildingId)) return status(400, { error: "Select a building." });
    if (userIds.length === 0 || !userIds.every(isId)) {
      set.status = 400;
      return AccessPage(admin, body.buildingId, "Select at least one user.");
    }

    const [building, users] = await Promise.all([sql.getProject(body.buildingId), sql.getUsers()]);
    if (!building) throw new RouteError(404, "Building not found.");
    const editableUsers = new Set(users.filter((user) => !user.is_admin).map(({ id }) => id));
    if (!userIds.every((id) => editableUsers.has(id))) {
      set.status = 400;
      return AccessPage(admin, body.buildingId, "Select existing users without app admin access.");
    }

    await sql.setBuildingAccess(building.id, userIds, body.access);
    return redirect(`/admin/access?building=${building.id}&saved=1`, 303);
  }, {
    body: t.Object({
      buildingId: t.String(),
      userIds: t.Optional(t.Union([t.String(), t.Array(t.String())])),
      access: t.Union([t.Literal("none"), t.Literal("viewer"), t.Literal("editor")]),
    }),
  });
