import { Elysia, t } from "elysia";
import * as elements from "typed-html";
import { BaseHtml, UserChip, escapeHtml } from "./layout";
import * as sql from "./sql";

export const ProjectList = ({
  projects,
  isAdmin,
}: {
  projects: sql.Project[];
  isAdmin: boolean;
}) => (
  <div id="project-list" class="mt-4 grid gap-3 sm:grid-cols-2">
    {projects.length === 0 ? (
      <p class="muted col-span-full rounded-xl border border-dashed border-zinc-800 p-8 text-center">
        No buildings yet. Add one to get started.
      </p>
    ) : (
      projects.map((proj) => (
        <div class="card flex items-center gap-1 px-2 py-1 transition-colors duration-150 hover:border-zinc-600">
          {isAdmin ? (
            <button
              type="button"
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg leading-none text-zinc-400 transition-colors duration-150 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label={`Manage access to ${escapeHtml(proj.name)}`}
              title="Manage access"
              hx-get={`/projects/${proj.id}/members`}
              hx-target="#member-dialog"
              hx-swap="innerHTML"
            >
              ⋮
            </button>
          ) : (
            ""
          )}
          <a
            href={`/projects/${proj.id}`}
            class="group flex flex-1 items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition-colors duration-150 hover:bg-zinc-800/60"
          >
            <span class="truncate font-medium">{escapeHtml(proj.name)}</span>
            <span class="text-zinc-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent">
              →
            </span>
          </a>
        </div>
      ))
    )}
  </div>
);

const UnclaimedList = ({ projects }: { projects: sql.Project[] }) =>
  projects.length === 0 ? (
    ""
  ) : (
    <div class="mt-8">
      <h2 class="section-title">Unassigned buildings</h2>
      <p class="muted mt-1">
        No admin has been added to these yet. Claim one to open it and manage who can see it.
      </p>
      <div class="mt-3 grid gap-3 sm:grid-cols-2">
        {projects.map((proj) => (
          <div class="card flex items-center justify-between gap-2 px-4 py-2.5">
            <span class="truncate text-zinc-400">{escapeHtml(proj.name)}</span>
            <button
              type="button"
              class="btn btn-sm"
              hx-post={`/projects/${proj.id}/claim`}
              hx-target="#project-section"
              hx-swap="outerHTML"
            >
              Claim
            </button>
          </div>
        ))}
      </div>
    </div>
  );

const ProjectSection = async ({
  user,
  error = "",
  oob = false,
}: {
  user: sql.User;
  error?: string;
  oob?: boolean;
}) => {
  const isAdmin = user.role === "admin";
  const content = [
    isAdmin ? <NewProjectButton /> : "",
    error ? <p class="mt-3 text-sm text-red-400">{error}</p> : "",
    <ProjectList projects={await sql.getProjectsForUser(user)} isAdmin={isAdmin} />,
    isAdmin ? <UnclaimedList projects={await sql.getUnclaimedProjects()} /> : "",
  ].join("");
  // After a delete from the member dialog, htmx swaps this in out of band.
  return oob ? (
    <div id="project-section" hx-swap-oob="true">{content}</div>
  ) : (
    <div id="project-section">{content}</div>
  );
};

export const NewProjectButton = () => (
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

export const MemberDialog = ({
  project,
  members,
  people,
  message = "",
  error = "",
}: {
  project: sql.Project;
  members: sql.ProjectMember[];
  people: sql.User[];
  message?: string;
  error?: string;
}) => (
  <div
    class="fixed inset-0 z-[2000] flex items-center justify-center bg-zinc-950/80 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-labelledby="member-dialog-title"
  >
    <div class="card w-full max-w-md p-5">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 id="member-dialog-title" class="text-lg font-semibold">
            Project access
          </h2>
          <p class="muted mt-0.5">{escapeHtml(project.name)}</p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          aria-label="Close"
          hx-get="/projects/members/empty"
          hx-target="#member-dialog"
          hx-swap="innerHTML"
        >
          ✕
        </button>
      </div>

      <div class="mt-5">
        <h3 class="section-title">Members</h3>
        {members.length === 0 ? (
          <p class="muted mt-2">No one assigned yet.</p>
        ) : (
          <ul class="mt-2 flex flex-col gap-1.5">
            {members.map((member) => (
              <li class="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 px-3 py-2">
                <span class="truncate text-sm">{escapeHtml(member.name)}</span>
                <span class="badge">{escapeHtml(member.umbc_id)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        class="mt-5 flex flex-col gap-2"
        hx-post={`/projects/${project.id}/members`}
        hx-target="#member-dialog"
        hx-swap="innerHTML"
      >
        <label class="flex flex-col gap-1.5">
          <span class="label">Add member</span>
          <select class="input" name="userId" required>
            <option value="">Select a person</option>
            {people.map((person) => (
              <option value={person.id}>
                {escapeHtml(person.name)} ({person.role})
              </option>
            ))}
          </select>
        </label>
        {error ? <p class="text-sm text-red-400">{error}</p> : ""}
        {message ? <p class="text-sm text-emerald-400">{message}</p> : ""}
        {people.length === 0 ? (
          <p class="muted">No one else is available to add.</p>
        ) : (
          <button type="submit" class="btn btn-primary">
            Add to project
          </button>
        )}
      </form>

      <div class="mt-5 border-t border-zinc-800 pt-4">
        <h3 class="section-title">Danger zone</h3>
        <button
          type="button"
          class="btn btn-danger mt-2 w-full"
          hx-delete={`/projects/${project.id}/admin`}
          hx-target="#member-dialog"
          hx-swap="innerHTML"
          hx-confirm={`Delete "${escapeHtml(project.name)}"? Its floors, tasks and media will also be deleted.`}
        >
          Delete building
        </button>
      </div>
    </div>
  </div>
);

export const ProjectSelectPage = async ({ user }: { user: sql.User }) => (
  <BaseHtml title="Buildings">
    <body class="min-h-screen">
      <header class="border-b border-zinc-800 bg-zinc-900/60">
        <div class="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <span class="font-semibold">StudentsPlangrid</span>
          <UserChip name={user.name} />
        </div>
      </header>

      <main class="mx-auto max-w-4xl px-6 py-10">
        <div class="mb-6">
          <h1 class="text-2xl font-semibold">Buildings</h1>
          <p class="muted mt-1">Pick a building to open its floor plans and tasks.</p>
        </div>

        {await ProjectSection({ user })}
        <div id="member-dialog"></div>
      </main>
    </body>
  </BaseHtml>
);

const getSessionUser = async (cookieValue?: string) => {
  if (!cookieValue) return null;
  return await sql.getUserById(cookieValue);
};

const loadDialog = async (
  project: sql.Project,
  message = "",
  error = "",
) => {
  const members = await sql.getProjectMembers(project.id);
  const memberIds = new Set(members.map((member) => member.user_id));
  const everyone = [
    ...(await sql.getUsersByRole("admin")),
    ...(await sql.getUsersByRole("contractor")),
  ];
  const people = everyone.filter((person) => !memberIds.has(person.id));
  return (
    <MemberDialog
      project={project}
      members={members}
      people={people}
      message={message}
      error={error}
    />
  );
};

export const projectRoutes = new Elysia()
  .get("/projects", async ({ cookie: { auth_user }, redirect }) => {
    const user = await getSessionUser(auth_user?.value as string | undefined);
    if (!user) return redirect("/");

    return await ProjectSelectPage({ user });
  })

  .get("/projects/new-form", () => (
    <form
      id="new-project-container"
      class="flex items-center justify-end gap-2"
      hx-post="/projects"
      hx-target="#project-section"
      hx-swap="outerHTML"
    >
      <input
        type="text"
        name="name"
        placeholder="Building name"
        class="input max-w-xs"
        required
        autofocus
      />
      <button type="submit" class="btn btn-primary">
        Save
      </button>
    </form>
  ))

  .post(
    "/projects",
    async ({ body, cookie: { auth_user }, set }) => {
      const user = await getSessionUser(auth_user?.value as string | undefined);
      if (!user || user.role !== "admin") {
        set.status = 403;
        return "";
      }

      const projectName = body.name.trim();
      let errorMessage = "";
      if (projectName) {
        const project = await sql.addProject(projectName);
        if (!project) {
          errorMessage = "Could not save project. Please try again.";
        } else if (!(await sql.addProjectMember(project.id, user.id))) {
          errorMessage = "Building saved, but you could not be added to it. Please try again.";
        }
      }
      return await ProjectSection({ user, error: errorMessage });
    },
    {
      body: t.Object({
        name: t.String(),
      }),
    }
  )

  .post("/projects/:id/claim", async ({ params, cookie: { auth_user }, set }) => {
    const user = await getSessionUser(auth_user?.value as string | undefined);
    if (!user || user.role !== "admin") {
      set.status = 403;
      return "";
    }
    const unclaimed = await sql.getUnclaimedProjects();
    if (!unclaimed.some((project) => project.id === params.id)) {
      return await ProjectSection({ user, error: "Another admin already has that building." });
    }
    if (!(await sql.addProjectMember(params.id, user.id))) {
      return await ProjectSection({ user, error: "Could not claim the building. Please try again." });
    }
    return await ProjectSection({ user });
  })

  .get("/projects/members/empty", () => "")

  .get("/projects/:id/members", async ({ params, cookie: { auth_user }, set }) => {
    const user = await getSessionUser(auth_user?.value as string | undefined);
    if (!user || user.role !== "admin") {
      set.status = 403;
      return <p class="text-sm text-red-400">Only admins can manage project access.</p>;
    }

    const project = await sql.getProject(params.id);
    if (!project || !(await sql.canAccessProject(user, project.id))) {
      set.status = 404;
      return <p class="text-sm text-red-400">Project not found.</p>;
    }

    return await loadDialog(project);
  })

  .post(
    "/projects/:id/members",
    async ({ params, body, cookie: { auth_user }, set }) => {
      const user = await getSessionUser(auth_user?.value as string | undefined);
      if (!user || user.role !== "admin") {
        set.status = 403;
        return <p class="text-sm text-red-400">Only admins can manage project access.</p>;
      }

      const project = await sql.getProject(params.id);
      if (!project || !(await sql.canAccessProject(user, project.id))) {
        set.status = 404;
        return <p class="text-sm text-red-400">Project not found.</p>;
      }

      const person = await sql.getUserById(body.userId);
      if (!person) {
        return await loadDialog(project, "", "Select a valid person.");
      }

      if (!(await sql.addProjectMember(project.id, person.id))) {
        return await loadDialog(project, "", "Could not add them. Please try again.");
      }

      return await loadDialog(project, `${person.name} was added to the project.`);
    },
    {
      body: t.Object({
        userId: t.String(),
      }),
    }
  )

  .delete(
    "/projects/:id/admin",
    async ({ params, cookie: { auth_user }, set }) => {
      const user = await getSessionUser(auth_user?.value as string | undefined);
      if (!user || user.role !== "admin") {
        set.status = 403;
        return <p class="text-sm text-red-400">Only admins can delete buildings.</p>;
      }

      const project = await sql.getProject(params.id);
      if (!project || !(await sql.canAccessProject(user, project.id))) {
        set.status = 404;
        return <p class="text-sm text-red-400">Project not found.</p>;
      }

      if (!(await sql.deleteProject(project.id))) {
        set.status = 500;
        return <p class="text-sm text-red-400">Could not delete the building. Please try again.</p>;
      }

      return await ProjectSection({ user, oob: true });
    }
  );
