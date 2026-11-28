import { Elysia, t } from "elysia";
import * as elements from "typed-html";
import { currentUser, endSession, startSession } from "./auth";
import { BaseHtml } from "./layout";
import * as sql from "./sql";

export const AccountPage = ({
  register = false,
  username = "",
  message = "",
}: { register?: boolean; username?: string; message?: string } = {}) => {
  const title = register ? "Create account" : "Log in";

  return (
    <BaseHtml title={title}>
      <body class="flex min-h-screen items-center justify-center p-6">
        <form method="post" action={register ? "/register" : "/login"} class="card flex w-full max-w-sm flex-col gap-4 p-6 sm:p-8">
          <div>
            <p class="muted">StudentsPlangrid</p>
            <h1 class="mt-1 text-2xl font-semibold">{title}</h1>
          </div>
          <label class="flex flex-col gap-1.5">
            <span class="label">Username</span>
            <input class="input" type="text" name="username" value={username} autocomplete="username" required />
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="label">Password</span>
            <input class="input" type="password" name="password" autocomplete={register ? "new-password" : "current-password"} required />
          </label>
          {message ? <p role="alert" class="text-sm text-red-400">{message}</p> : ""}
          <button type="submit" class="btn btn-primary">{title}</button>
          <a class="btn" href={register ? "/" : "/register"}>{register ? "Back to log in" : "Create account"}</a>
        </form>
      </body>
    </BaseHtml>
  );
};

const credentials = {
  body: t.Object({
    username: t.String(),
    password: t.String(),
  }),
};

export const loginRoutes = new Elysia()
  .get("/", async ({ cookie: { session }, redirect }) =>
    await currentUser(session?.value) ? redirect("/projects") : <AccountPage />)
  .get("/register", () => <AccountPage register={true} />)
  .post("/register", async ({ body, cookie: { session }, request, redirect, set }) => {
    const username = body.username.trim();
    if (!username || username.length > 80 || /[\r\n]/.test(username)) {
      set.status = 400;
      return <AccountPage register={true} username={username} message="Enter a username of 1 to 80 characters." />;
    }
    if (body.password.length < 8 || body.password.length > 128) {
      set.status = 400;
      return <AccountPage register={true} username={username} message="Use 8 to 128 characters for your password." />;
    }

    const user = await sql.createUser(username, await Bun.password.hash(body.password));
    if (!user) {
      set.status = 409;
      return <AccountPage register={true} username={username} message="That username is already taken." />;
    }

    session?.set(await startSession(user.id, request));
    return redirect("/projects", 303);
  }, credentials)
  .post("/login", async ({ body, cookie: { session }, request, redirect, set }) => {
    const username = body.username.trim();
    const user = await sql.getUserCredentials(username);
    if (!user || !(await Bun.password.verify(body.password, user.password_hash))) {
      set.status = 401;
      return <AccountPage username={username} message="Invalid username or password." />;
    }

    session?.set(await startSession(user.id, request));
    return redirect("/projects", 303);
  }, credentials)
  .post("/logout", async ({ cookie: { session }, redirect }) => {
    await endSession(session?.value);
    session?.set({ value: "", path: "/", maxAge: 0 });
    return redirect("/", 303);
  });
