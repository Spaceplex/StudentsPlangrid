import { Elysia, t } from "elysia";
import * as elements from "typed-html";
import { BaseHtml } from "./layout";
import * as sql from "./sql";

export const LoginContainer = ({ error = "" }: { error?: string } = {}) => (
  <form id="auth-card" class="card flex w-full max-w-sm flex-col gap-4 p-8">
    <div class="mb-2">
      <h1 class="text-2xl font-semibold">StudentsPlangrid</h1>
      <p class="muted mt-1">Sign in to see your buildings and plans.</p>
    </div>
    <label class="flex flex-col gap-1.5">
      <span class="label">Email or UMBC ID</span>
      <input class="input" type="text" name="username" id="LoginUsername" autocomplete="username" />
    </label>
    <label class="flex flex-col gap-1.5">
      <span class="label">Password</span>
      <input class="input" type="password" name="password" id="LoginPassword" autocomplete="current-password" />
    </label>
    {/* htmx 4 doesn't pass hx-target down from the form, so each button sets it */}
    <button type="submit" hx-post="/login" hx-target="#auth-card" hx-swap="outerHTML" class="btn btn-primary mt-2">Log in</button>
    <button type="button" hx-get="/register" hx-target="#auth-card" hx-swap="outerHTML" class="btn">Create account</button>
    {error ? <p class="text-sm text-red-400">{error}</p> : <div class="text-sm"></div>}
  </form>
);

export const RegisterContainer = ({ error = "" }: { error?: string } = {}) => (
  <form id="auth-card" class="card flex w-full max-w-sm flex-col gap-4 p-8">
    <div class="mb-2">
      <h1 class="text-2xl font-semibold">Create account</h1>
      <p class="muted mt-1">Set up your StudentsPlangrid account.</p>
    </div>
    <label class="flex flex-col gap-1.5">
      <span class="label">UMBC ID</span>
      <input class="input" type="text" name="umbcId" id="RegisterUmbcId" placeholder="ab12345" required autofocus />
    </label>
    <label class="flex flex-col gap-1.5">
      <span class="label">Name</span>
      <input class="input" type="text" name="name" id="RegisterName" autocomplete="name" required />
    </label>
    <label class="flex flex-col gap-1.5">
      <span class="label">Email</span>
      <input class="input" type="email" name="email" id="RegisterEmail" autocomplete="email" required />
    </label>
    <label class="flex flex-col gap-1.5">
      <span class="label">Password</span>
      <input class="input" type="password" name="password" id="RegisterPassword" autocomplete="new-password" required />
    </label>
    <label class="flex flex-col gap-1.5">
      <span class="label">Role</span>
      <select class="input" name="role" id="RegisterRole">
        <option value="contractor">Contractor</option>
        <option value="admin">Admin</option>
      </select>
    </label>
    <button type="submit" hx-post="/register" hx-target="#auth-card" hx-swap="outerHTML" class="btn btn-primary mt-2">Create account</button>
    <button type="button" hx-get="/login-form" hx-target="#auth-card" hx-swap="outerHTML" class="btn">Back to log in</button>
    {error ? <p class="text-sm text-red-400">{error}</p> : <div class="text-sm"></div>}
  </form>
);

export const LoginPage = () => (
  <BaseHtml title="Log in">
    <body class="flex min-h-screen items-center justify-center p-6">
      <LoginContainer />
    </body>
  </BaseHtml>
);

const credentials = {
  body: t.Object({
    username: t.String(),
    password: t.String(),
  }),
};

const registration = {
  body: t.Object({
    umbcId: t.String(),
    name: t.String(),
    email: t.String(),
    password: t.String(),
    role: t.String(),
  }),
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const loginRoutes = new Elysia()
  .get("/register", () => <RegisterContainer />)
  .get("/login-form", () => <LoginContainer />)
  .post(
    "/register",
    async ({ body, set, cookie: { auth_user } }) => {
      const umbcId = body.umbcId.trim();
      const name = body.name.trim();
      const email = body.email.trim().toLowerCase();
      const role = body.role === "admin" ? "admin" : "contractor";

      if (!umbcId || !name || !email || !body.password) {
        return <RegisterContainer error="All fields are required." />;
      }
      if (!emailPattern.test(email)) {
        return <RegisterContainer error="Enter a valid email address." />;
      }
      if (body.password.length < 8) {
        return <RegisterContainer error="Password must be at least 8 characters." />;
      }
      if (await sql.findUserByLogin(email)) {
        return <RegisterContainer error="An account with that email or UMBC ID already exists." />;
      }

      const hash = await Bun.password.hash(body.password);
      const result = await sql.addUser({
        umbcId,
        name,
        email,
        passwordHash: hash,
        role,
      });
      if (!result.user) {
        return <RegisterContainer error={result.error ?? "Could not create account."} />;
      }

      // Create a session
      if (auth_user) {
        auth_user.value = result.user.id;
        auth_user.httpOnly = true;
        auth_user.path = "/";
      }

      set.headers["HX-Redirect"] = "/projects";
      return "";
    },
    registration
  )
  .post(
    "/login",
    async ({ body, set, cookie: { auth_user } }) => {
      const user = await sql.findUserByLogin(body.username);
      if (!user || !(await Bun.password.verify(body.password, user.password_hash))) {
        return <LoginContainer error="Invalid email, UMBC ID, or password." />;
      }

      // Create a session
      if (auth_user) {
        auth_user.value = user.id;
        auth_user.httpOnly = true;
        auth_user.path = "/";
      }

      set.headers["HX-Redirect"] = "/projects";
      return "";
    },
    credentials
  )
  .post("/logout", ({ request, set, cookie: { auth_user }, redirect }) => {
    auth_user?.remove();
    if (request.headers.get("HX-Request")) {
      set.headers["HX-Redirect"] = "/";
      return "";
    }
    return redirect("/");
  });
