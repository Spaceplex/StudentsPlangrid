import { createHash, randomBytes } from "node:crypto";
import * as sql from "./sql";

const SESSION_SECONDS = 60 * 60 * 24 * 7;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function sessionHash(token: unknown) {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token)
    ? hashToken(token)
    : null;
}

export class RouteError extends Error {
  constructor(readonly status: 401 | 403 | 404, message: string) {
    super(message);
  }
}

export async function startSession(userId: string, request: Request) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  await sql.saveSession({ token_hash: hashToken(token), user_id: userId, expires_at: expiresAt });

  return {
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || new URL(request.url).protocol === "https:",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_SECONDS,
  };
}

export async function endSession(token: unknown) {
  const hash = sessionHash(token);
  if (hash) await sql.deleteSession(hash);
}

export async function currentUser(token: unknown) {
  const hash = sessionHash(token);
  return hash ? sql.getSessionUser(hash) : null;
}

export async function requireUser(token: unknown) {
  const user = await currentUser(token);
  if (!user) throw new RouteError(401, "Sign in to continue.");
  return user;
}

export async function requireAdmin(token: unknown) {
  const user = await requireUser(token);
  if (!user.is_admin) throw new RouteError(403, "Admin access is required.");
  return user;
}
