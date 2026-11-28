import { Elysia, t } from "elysia";
import * as elements from "typed-html";
import { currentUser, requireAdmin } from "./auth";
import { BaseHtml, SignOut, UserChip, escapeHtml } from "./layout";
import * as sql from "./sql";

const ProjectList = async ({ user }: { user: sql.User }) => {
  const projects = await sql.getProjects(user);

  return (
    <div id="project-list" class="mt-4 grid gap-3 sm:grid-cols-2">
      {projects.length === 0 ? (
        <p class="muted col-span-full rounded-xl border border-dashed border-zinc-800 p-8 text-center">
          {user.is_admin ? "No buildings yet. Add one to get started." : "You haven't been given access to a building yet."}
        </p>
      ) : (
        projects
          .map((proj) => (
            <a
              href={`/projects/${proj.id}`}
              class="card group flex items-center justify-between px-5 py-4 transition-colors duration-150 hover:border-zinc-600 hover:bg-zinc-800/60"
            >
              <span class="truncate font-medium">{escapeHtml(proj.name)}</span>
              <span class="text-zinc-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent">
                →
              </span>
            </a>
          ))
      )}
    </div>
  );
};

const NewProjectButton = () => (
  <div id="new-project-container" class="flex justify-end">
    <button
      class="btn btn-primary"
      hx-get="/projects/new-form"
      hx-target="#new-project-container"
      hx-swap="outerHTML"
    >
      + New building
    </button>
  </div>
);

const ProjectSection = async ({ user, errorMessage = "" }: { user: sql.User; errorMessage?: string }) => (
  <div id="project-section">
    {user.is_admin ? <NewProjectButton /> : ""}
    {errorMessage && <p class="mt-3 text-sm text-red-400">{errorMessage}</p>}
    {await ProjectList({ user })}
  </div>
);

const ProjectSelectPage = async ({ user }: { user: sql.User }) => (
  <BaseHtml title="Buildings">
    <body class="min-h-screen">
      <header class="border-b border-zinc-800 bg-zinc-900/60">
        <div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-6 py-4">
          <span class="font-semibold">StudentsPlangrid</span>
          <div class="flex items-center gap-2">
            {user.is_admin ? <a class="btn btn-sm" href="/admin/access">Manage access</a> : ""}
            <UserChip name={user.username} />
            <SignOut />
          </div>
        </div>
      </header>

      <main class="mx-auto max-w-4xl px-6 py-10">
        <div class="mb-6">
          <h1 class="text-2xl font-semibold">Buildings</h1>
          <p class="muted mt-1">Pick a building to open its floor plans and tasks.</p>
        </div>

        {await ProjectSection({ user })}
      </main>
    </body>
  </BaseHtml>
);

export const projectRoutes = new Elysia()
  .get("/projects", async ({ cookie: { session }, redirect }) => {
    const user = await currentUser(session?.value);
    if (!user) return redirect("/");

    return ProjectSelectPage({ user });
  })

  .get("/projects/new-form", async ({ cookie: { session } }) => {
    await requireAdmin(session?.value);
    return (
      <form
        id="new-project-container"
        class="flex items-center justify-end gap-2"
        hx-post="/projects"
        hx-target="#project-section"
        hx-swap="outerHTML"
      >
        <input type="text" name="name" placeholder="Building name" class="input max-w-xs" required />
        <button type="submit" class="btn btn-primary">Save</button>
      </form>
    );
  })

  .post(
    "/projects",
    async ({ body, cookie: { session } }) => {
      const user = await requireAdmin(session?.value);
      const projectName = body.name.trim();
      if (!projectName) return ProjectSection({ user, errorMessage: "Enter a building name." });
      const saved = await sql.addProject(projectName);
      return ProjectSection({ user, errorMessage: saved ? "" : "Could not save project. Please try again." });
    },
    {
      body: t.Object({
        name: t.String(),
      }),
    }
  );
