// ─────────────────────────────────────────────────────────────
// RivalHQ — Auth Middleware (with Demo Bypass)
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

// Set by server.ts during bootstrap
let _defaultOrgId = "";
let _defaultUserId = "";

export function setDemoOrg(orgId: string, userId: string) {
  _defaultOrgId = orgId;
  _defaultUserId = userId;
}

export function getDemoOrg(): { orgId: string; userId: string } | null {
  return _defaultOrgId ? { orgId: _defaultOrgId, userId: _defaultUserId } : null;
}

export async function requireAuth(c: Context, next: Next) {
  // Demo mode: bypass auth, use default org
  if (_defaultOrgId) {
    c.set("userId", _defaultUserId);
    c.set("orgId", _defaultOrgId);
    return next();
  }

  // Full auth mode (when demo org not set)
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session?.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const membership = await db
    .select()
    .from(orgMembers)
    .where(eq(orgMembers.userId, session.user.id))
    .limit(1);

  if (!membership[0]) {
    return c.json({ error: "No organization found" }, 403);
  }

  c.set("userId", session.user.id);
  c.set("orgId", membership[0].orgId);
  return next();
}
