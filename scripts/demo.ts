// Local sample data for the REST and Storage calls this app uses.
type Row = Record<string, unknown>;
const tables = new Map<string, Row[]>(
  ["app_users", "app_sessions", "building_memberships", "buildings", "sheets", "tasks", "attachments"]
    .map((name) => [name, []]),
);
const children = new Map<string, [table: string, foreignKey: string][]>([
  ["buildings", [["sheets", "building_id"], ["building_memberships", "building_id"]]],
  ["sheets", [["tasks", "sheet_id"]]],
  ["tasks", [["attachments", "task_id"]]],
]);
const buckets = new Map<string, Map<string, Blob>>();
const links = new Map<string, { path: string; expiresAt: number }>();
const key = crypto.randomUUID();
const host = "127.0.0.1";
const port = Number(process.env.PORT) || 3000;
const origin = `http://${host}:${port}`;

function insert(rows: Row[], values: Row) {
  const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...values };
  rows.push(row);
  return row;
}

function deleteRows(table: string, rows: Row[]) {
  const remaining = tables.get(table)?.filter((row) => !rows.includes(row)) ?? [];
  tables.set(table, remaining);
  const ids = new Set(rows.map(({ id }) => id));
  for (const [child, foreignKey] of children.get(table) ?? []) {
    const matches = tables.get(child)?.filter((row) => ids.has(row[foreignKey])) ?? [];
    deleteRows(child, matches);
  }
}

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function rest(request: Request, url: URL, table: string) {
  const rows = tables.get(table);
  if (!rows) return Response.json({ message: "Unknown demo table" }, { status: 404 });

  let matches = rows.filter((row) => [...url.searchParams].every(([field, filter]) => {
    if (filter.startsWith("eq.")) return String(row[field]) === filter.slice(3);
    if (filter.startsWith("gt.")) return String(row[field]) > filter.slice(3);
    if (filter.startsWith("in.(")) return filter.slice(4, -1).split(",").includes(String(row[field]));
    return true;
  }));
  const prefer = request.headers.get("prefer") ?? "";

  if (request.method === "POST" || request.method === "PATCH") {
    const input: unknown = await request.json();
    const records: unknown[] = Array.isArray(input) ? input : [input];
    if (!records.every(isRow)) return Response.json({ message: "Invalid row" }, { status: 400 });

    if (request.method === "PATCH") {
      for (const row of matches) Object.assign(row, records[0]);
    } else {
      matches = [];
      const conflict = url.searchParams.get("on_conflict") ?? (table === "app_users" ? "username" : "");
      for (const record of records) {
        const existing = conflict && rows.find((row) => conflict.split(",").every((field) => row[field] === record[field]));
        if (existing) {
          if (prefer.includes("ignore-duplicates")) continue;
          if (!prefer.includes("merge-duplicates")) {
            return Response.json({ code: "23505", message: "Account already exists" }, { status: 409 });
          }
          matches.push(Object.assign(existing, record));
        } else {
          matches.push(insert(rows, table === "app_users" ? { is_admin: false, ...record } : record));
        }
      }
    }
  } else if (request.method === "DELETE") {
    deleteRows(table, matches);
  }

  if (request.method !== "GET" && !prefer.includes("return=representation")) {
    return new Response(null, { status: 204 });
  }
  const order = url.searchParams.get("order")?.split(".")[0];
  if (order) matches.sort((left, right) => String(left[order]).localeCompare(String(right[order])));
  const columns = url.searchParams.get("select");
  const data = columns && columns !== "*" ? matches.map((row) =>
    Object.fromEntries(columns.split(",").map((column) => [column, row[column]]))) : matches;
  if (request.headers.get("accept")?.includes("vnd.pgrst.object") && data.length === 1) {
    return Response.json(data[0]);
  }
  return Response.json(data);
}

async function uploadForm(request: Request) {
  // The SDK sends its file under an empty field name, which Bun's parser skips.
  const bytes = Buffer.from(await request.arrayBuffer());
  const header = '\r\nContent-Disposition: form-data; name=""; filename=';
  const position = bytes.indexOf(header);
  const body = position < 0 ? bytes : Buffer.concat([
    bytes.subarray(0, position),
    Buffer.from(header.replace('name=""', 'name="file"')),
    bytes.subarray(position + header.length),
  ]);
  return new Response(body, { headers: request.headers }).formData();
}

async function storage(request: Request, path: string) {
  const [action, bucket, ...segments] = path.split("/");
  if (action === "bucket") {
    if (request.method === "GET" && bucket && buckets.has(bucket)) {
      return Response.json({ id: bucket, name: bucket, public: false });
    }
    if (request.method === "POST") {
      const input: unknown = await request.json();
      if (isRow(input) && typeof input.name === "string") {
        if (buckets.has(input.name)) return Response.json({ message: "Bucket already exists" }, { status: 409 });
        buckets.set(input.name, new Map());
        return Response.json({ name: input.name });
      }
    }
  }

  if (action === "object" && bucket === "sign" && request.method === "POST") {
    const token = crypto.randomUUID();
    const [name, ...file] = segments.map(decodeURIComponent);
    if (name && buckets.get(name)?.has(file.join("/"))) {
      links.set(token, { path, expiresAt: Date.now() + 5 * 60_000 });
      return Response.json({ signedURL: `/${path}?token=${token}` });
    }
  }
  if (action === "object" && bucket && buckets.has(bucket)) {
    const files = buckets.get(bucket);
    const filePath = decodeURIComponent(segments.join("/"));
    if (request.method === "POST" && filePath) {
      const form = await uploadForm(request);
      const file = [...form.values()].find((value) => value instanceof Blob);
      if (file instanceof Blob) {
        files?.set(filePath, file);
        return Response.json({ Key: `${bucket}/${filePath}`, Id: crypto.randomUUID() });
      }
    }
    if (request.method === "DELETE") {
      const input: unknown = await request.json();
      if (isRow(input) && Array.isArray(input.prefixes)) {
        const removed = input.prefixes.filter((name: unknown) => typeof name === "string" && files?.delete(name));
        return Response.json(removed.map((name) => ({ name })));
      }
    }
  }
  return Response.json({ message: "Object or bucket not found" }, { status: 404 });
}

function serveFile(path: string, token: string | null) {
  const link = token && links.get(token);
  if (!link || link.path !== path || link.expiresAt <= Date.now()) return new Response(null, { status: 404 });
  const [, , bucket, ...segments] = path.split("/").map(decodeURIComponent);
  const file = bucket && buckets.get(bucket)?.get(segments.join("/"));
  if (!file) return new Response(null, { status: 404 });
  return new Response(file, { headers: { "access-control-allow-origin": origin, "cache-control": "no-store" } });
}

const users = tables.get("app_users") ?? [];
const passwordHash = await Bun.password.hash("demo-password");
insert(users, { username: "admin", password_hash: passwordHash, is_admin: true });
const viewer = insert(users, { username: "viewer", password_hash: passwordHash, is_admin: false });
const building = insert(tables.get("buildings") ?? [], { name: "Engineering Building" });
insert(tables.get("buildings") ?? [], { name: "Library Annex" });
insert(tables.get("building_memberships") ?? [], { building_id: building.id, user_id: viewer.id, role: "viewer" });
const pdf = Bun.file(new URL("../src/sample_data/pdfs/floor.pdf", import.meta.url), { type: "application/pdf" });
const image = Bun.file(new URL("../src/sample_data/images/image.jpeg", import.meta.url), { type: "image/jpeg" });
buckets.set("floor-plans", new Map([["floor.pdf", pdf]]));
buckets.set("task-media", new Map([["hallway.jpeg", image]]));
const sheet = insert(tables.get("sheets") ?? [], { building_id: building.id, name: "Level 1", pdf_key: "floor.pdf" });
const task = insert(tables.get("tasks") ?? [], {
  sheet_id: sheet.id, name: "Replace hallway light", description: "Check the fixture on Level 1.",
  status: "open", x_coord: 160, y_coord: 140, color: "#ef4444", created_by: "admin", assigned_to: "viewer",
});
insert(tables.get("attachments") ?? [], {
  task_id: task.id, file_key: "hallway.jpeg", original_name: "hallway.jpeg", media_type: image.type, uploaded_by: "admin",
});

const demo = Bun.serve({
  hostname: host,
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/storage\/v1\//, "");
    if (request.method === "GET" && path.startsWith("object/sign/")) {
      return serveFile(path, url.searchParams.get("token"));
    }
    if (request.headers.get("apikey") !== key) return new Response(null, { status: 401 });
    if (url.pathname.startsWith("/rest/v1/")) return rest(request, url, url.pathname.slice(9));
    if (path !== url.pathname) return storage(request, path);
    return new Response(null, { status: 404 });
  },
});

process.env.SUPABASE_URL = demo.url.origin;
process.env.SUPABASE_KEY = key;
process.env.PLANGRID_HOST = host;
process.env.NODE_ENV = "development";
console.log(`Demo at ${origin}. Sign in as admin or viewer with demo-password. Data resets on restart.`);
await import("../src/index");
