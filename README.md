# StudentsPlangrid

## Run the local demo

```bash
bun install
bun run demo
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Sign in as `admin` or `viewer`
with `demo-password`. The demo includes buildings, a floor plan, a task, and an
attachment. Use **Manage access** as `admin` to try changing the viewer's role.
The demo runs on your machine without Supabase. Changes reset when you stop it.

## Connect Supabase

For an existing deployment, stop the old app before the switch. Save its
`users.csv` if you want to keep the old accounts.

1. Run `supabase/schema.sql` in the Supabase SQL Editor for a new project.
2. Run `supabase/permissions.sql` for both new and existing projects. This makes
   floor plans and task media private.
3. Copy `.env.example` to `.env`. Set `SUPABASE_URL` to the project URL and
   `SUPABASE_KEY` to the server's secret or service-role key.
4. Run `bun install`. To keep legacy users, run
   `bun scripts/accounts.ts import /path/to/users.csv`.
5. Run `bun run start`. On a hosting service, set the same
   environment variables and run `bun run start` with `NODE_ENV=production`
   so session cookies require HTTPS.
6. Register an account if you have none. Run
   `bun scripts/accounts.ts promote <username>` to grant admin access.
   Open **Manage access** as the admin to assign Viewer or Editor access.

## Styles

The UI uses Tailwind, built ahead of time into `public/app.css` (no CDN script).
Shared classes like `.btn`, `.card`, `.input` and `.badge` live in `src/styles.css`.

After changing classes in any page or client script, rebuild the CSS:

```bash
bun run css         # one-off build
bun run css:watch   # rebuild on save
bun run dev         # build css, then run the server with --watch
```

`public/app.css` is committed so the Docker build works without the Tailwind CLI.
