// ─────────────────────────────────────────────────────────────
// RivalHQ — Admin API
// Protected by ADMIN_SECRET header token
// ─────────────────────────────────────────────────────────────

import { Hono } from "hono";
import { db } from "../db/index.js";
import { users, organizations, competitors, scans, userFlowLogs, orgMembers } from "../db/schema.js";
import { desc, sql, eq, and } from "drizzle-orm";
import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";

export const adminApi = new Hono();

// ── Require Admin Token ───────────────────────────────────────

function requireAdmin(token: string | undefined): boolean {
  const secret = config.ADMIN_SECRET;
  if (!secret || secret.length < 8) return false;
  return token === secret;
}

adminApi.use("/*", async (c, next) => {
  const token =
    c.req.header("x-admin-token") ??
    c.req.query("token");

  if (!requireAdmin(token)) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
});

// ── GET /api/admin/overview ───────────────────────────────────

adminApi.get("/overview", async (c) => {
  try {
    const [userCount, orgCount, competitorCount, scanCount] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(organizations),
      db.select({ count: sql<number>`count(*)::int` }).from(competitors),
      db.select({ count: sql<number>`count(*)::int` }).from(scans),
    ]);

    return c.json({
      users: userCount[0]?.count ?? 0,
      organizations: orgCount[0]?.count ?? 0,
      competitors: competitorCount[0]?.count ?? 0,
      scans: scanCount[0]?.count ?? 0,
    });
  } catch (err) {
    logger.error("Admin overview error", { error: String(err) });
    return c.json({ error: "Database error" }, 500);
  }
});

// ── GET /api/admin/users ──────────────────────────────────────

adminApi.get("/users", async (c) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(100);

    return c.json({ users: rows });
  } catch (err) {
    logger.error("Admin users error", { error: String(err) });
    return c.json({ error: "Database error" }, 500);
  }
});

// ── GET /api/admin/users/:id/detail ──────────────────────────

adminApi.get("/users/:id/detail", async (c) => {
  const userId = c.req.param("id") as string;
  try {
    const user = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        createdAt: users.createdAt,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user[0]) return c.json({ error: "User not found" }, 404);

    const membership = await db
      .select({ orgId: orgMembers.orgId, role: orgMembers.role })
      .from(orgMembers)
      .where(eq(orgMembers.userId, userId))
      .limit(1);

    const orgId = membership[0]?.orgId;
    if (!orgId) {
      return c.json({ user: user[0], org: null, usage: null, recent_logs: [] });
    }

    const [scanCount, competitorCount, flowCount, errorCount, recentLogs] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(scans)
        .where(eq(scans.orgId, orgId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(competitors)
        .where(and(eq(competitors.orgId, orgId), eq(competitors.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(userFlowLogs)
        .where(eq(userFlowLogs.userId, userId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(userFlowLogs)
        .where(and(eq(userFlowLogs.userId, userId), eq(userFlowLogs.level, "error"))),
      db
        .select({
          id: userFlowLogs.id,
          level: userFlowLogs.level,
          category: userFlowLogs.category,
          route: userFlowLogs.route,
          message: userFlowLogs.message,
          createdAt: userFlowLogs.createdAt,
        })
        .from(userFlowLogs)
        .where(eq(userFlowLogs.userId, userId))
        .orderBy(desc(userFlowLogs.createdAt))
        .limit(25),
    ]);

    return c.json({
      user: user[0],
      org: {
        id: orgId,
        role: membership[0]?.role ?? "member",
      },
      usage: {
        scans: scanCount[0]?.count ?? 0,
        active_competitors: competitorCount[0]?.count ?? 0,
        flow_events: flowCount[0]?.count ?? 0,
        error_events: errorCount[0]?.count ?? 0,
      },
      recent_logs: recentLogs,
    });
  } catch (err) {
    logger.error("Admin user detail error", { error: String(err), userId });
    return c.json({ error: "Database error" }, 500);
  }
});

// ── DELETE /api/admin/users/:id ───────────────────────────────

adminApi.delete("/users/:id", async (c) => {
  const id = c.req.param("id") as string;
  try {
    await db.delete(users).where(sql`${users.id} = ${id}`);
    return c.json({ ok: true });
  } catch (err) {
    logger.error("Admin delete user error", { error: String(err) });
    return c.json({ error: "Database error" }, 500);
  }
});

// ── GET /api/admin/scans ──────────────────────────────────────

adminApi.get("/scans", async (c) => {
  try {
    const rows = await db
      .select({
        id: scans.id,
        competitorId: scans.competitorId,
        status: scans.status,
        progress: scans.progress,
        error: scans.error,
        createdAt: scans.createdAt,
        updatedAt: scans.updatedAt,
      })
      .from(scans)
      .orderBy(desc(scans.createdAt))
      .limit(100);

    return c.json({ scans: rows });
  } catch (err) {
    logger.error("Admin scans error", { error: String(err) });
    return c.json({ error: "Database error" }, 500);
  }
});

// ── GET /api/admin/system ─────────────────────────────────────

adminApi.get("/system", async (c) => {
  const mem = process.memoryUsage();
  return c.json({
    uptime_s: Math.floor(process.uptime()),
    memory: {
      rss_mb: Math.round(mem.rss / 1_048_576),
      heap_used_mb: Math.round(mem.heapUsed / 1_048_576),
      heap_total_mb: Math.round(mem.heapTotal / 1_048_576),
    },
    node_version: process.version,
    env: config.NODE_ENV,
  });
});

// ── GET /api/admin/logs ───────────────────────────────────────

adminApi.get("/logs", async (c) => {
  try {
    const userId = c.req.query("user_id");

    const rows = userId
      ? await db
          .select({
            id: userFlowLogs.id,
            orgId: userFlowLogs.orgId,
            userId: userFlowLogs.userId,
            level: userFlowLogs.level,
            category: userFlowLogs.category,
            route: userFlowLogs.route,
            message: userFlowLogs.message,
            payload: userFlowLogs.payload,
            userAgent: userFlowLogs.userAgent,
            createdAt: userFlowLogs.createdAt,
          })
          .from(userFlowLogs)
          .where(eq(userFlowLogs.userId, userId))
          .orderBy(desc(userFlowLogs.createdAt))
          .limit(300)
      : await db
          .select({
            id: userFlowLogs.id,
            orgId: userFlowLogs.orgId,
            userId: userFlowLogs.userId,
            level: userFlowLogs.level,
            category: userFlowLogs.category,
            route: userFlowLogs.route,
            message: userFlowLogs.message,
            payload: userFlowLogs.payload,
            userAgent: userFlowLogs.userAgent,
            createdAt: userFlowLogs.createdAt,
          })
          .from(userFlowLogs)
          .orderBy(desc(userFlowLogs.createdAt))
          .limit(500);

    const groupedByUser = rows.reduce<Record<string, { total: number; errors: number }>>((acc, row) => {
      const key = row.userId;
      if (!acc[key]) acc[key] = { total: 0, errors: 0 };
      acc[key].total += 1;
      if (row.level === "error") acc[key].errors += 1;
      return acc;
    }, {});

    return c.json({
      logs: rows,
      grouped_by_user: groupedByUser,
      total: rows.length,
    });
  } catch (err) {
    logger.error("Admin logs error", { error: String(err) });
    return c.json({ error: "Database error" }, 500);
  }
});
