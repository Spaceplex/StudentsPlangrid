import { createClient } from "@supabase/supabase-js";

const rawUrl = process.env.SUPABASE_URL?.trim();
const supabaseKey = process.env.SUPABASE_KEY?.trim();

if (!rawUrl || !supabaseKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_KEY for hosted data, or run bun run demo.");
}

// Accept URLs that include the REST path or a trailing slash.
const supabaseUrl = rawUrl.replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");

export const supabase = createClient(supabaseUrl, supabaseKey);
