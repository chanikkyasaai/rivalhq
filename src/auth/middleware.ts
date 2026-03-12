// ─────────────────────────────────────────────────────────────
// RivalHQ — Auth Middleware
// ─────────────────────────────────────────────────────────────

import type { Context, Next } from "hono";
import { auth } from "./index.js";
import { db } from "../db/index.js";
import { orgMembers } from "../db/schema.js";
import { eq } from "drizzle-orm";

// Augment Hono context variables
declare module "hono" {
  interface ContextVariableMap {
    userId: string;
    orgId: string;
  }
}

export async function requireAuth(c: Context, next: Next) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });

  if (!session?.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  // Look up which org this user belongs to
  const membership = await db
    .select()
    .from(orgMembers)
    .where(eq(orgMembers.userId, session.user.id))
    .limit(1);

  if (!membership[0]) {
    return c.json({ error: "No organization found — complete setup first" }, 403);
  }

  c.set("userId", session.user.id);
  c.set("orgId", membership[0].orgId);

  return next();
}
