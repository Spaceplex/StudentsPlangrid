import { supabase } from "../src/db";

const [action, argument] = Bun.argv.slice(2);

if (action === "import" && argument) {
  const rows = new Map<string, string>();
  const csv = (await Bun.file(argument).text()).replace(/^\uFEFF/, "").trimEnd();
  const record = /(?:("(?:[^"]|"")*"|[^",\r\n]+),(\$(?:argon2(?:id|i|d)|2[aby])\$[^\r\n]+))?\r?(?:\n|$)/y;
  while (record.lastIndex < csv.length) {
    const row = record.exec(csv);
    if (!row?.[0]) throw new Error("Invalid legacy account CSV. No accounts were imported.");
    const [, name, hash] = row;
    if (name && hash) {
      const username = name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name;
      if (!username.trim()) throw new Error("The legacy CSV contains an empty username.");
      rows.set(username, hash);
    }
  }

  if (rows.size) {
    const { error } = await supabase.from("app_users").upsert(
      Array.from(rows, ([username, password_hash]) => ({ username, password_hash })),
      { onConflict: "username", ignoreDuplicates: true },
    );
    if (error) throw new Error("Account import failed: " + error.message);
  }
  console.log(`Processed ${rows.size} legacy accounts. Existing accounts were kept.`);
} else if (action === "promote" && argument) {
  const { data, error } = await supabase.from("app_users").update({ is_admin: true })
    .eq("username", argument).select("id").maybeSingle();
  if (error) throw new Error("Admin setup failed: " + error.message);
  if (!data) throw new Error("Register or import the account before promoting it.");
  console.log("Admin access granted.");
} else {
  console.error("Usage: bun scripts/accounts.ts import <users.csv> | promote <username>");
  process.exitCode = 1;
}
