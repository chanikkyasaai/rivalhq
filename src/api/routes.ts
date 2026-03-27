// ─────────────────────────────────────────────────────────────
// RivalHQ — Scan API Routes
// ─────────────────────────────────────────────────────────────

import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import {
  createScan,
  getScan,
  listScans,
  deleteScan,
  getUserCompany,
  updateScanResult,
  appendScanLog,
  getLatestScan,
} from "../storage/index.js";
import { addScanJob, getQueueStats } from "../queue/index.js";
import { checkDbHealth } from "../storage/index.js";
import { subscribe, emit, formatSSE } from "../utils/sse.js";
import { logger } from "../utils/logger.js";
import { synthesizeWithClaude } from "../agent/synthesis.js";
import { generateDepartmentBriefs } from "../agent/departmentBriefs.js";
import { generatePositioningMatrix } from "../agent/icpPositioning.js";
import type { CompetitorAnalysis, AgentLogEntry } from "../types/index.js";
import { generateId } from "../utils/helpers.js";
import { db } from "../db/index.js";
import { userFlowLogs } from "../db/schema.js";

export const api = new Hono();

// ── Health ────────────────────────────────────────────────────

api.get("/health", async (c) => {
  const dbOk = await checkDbHealth();
  const queueStats = getQueueStats();
  const status = dbOk ? "ok" : "degraded";
  return c.json({
    status,
    db: dbOk ? "ok" : "error",
    queue: queueStats,
    timestamp: new Date().toISOString(),
  }, dbOk ? 200 : 503);
});

// ── Scans ─────────────────────────────────────────────────────

const CreateScanSchema = z.object({
  competitor_id: z.string().min(1, "competitor_id is required"),
});

api.post("/scans", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = CreateScanSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten().fieldErrors }, 400);
  }

  const orgId = c.get("orgId") as string;
  const { competitor_id } = parsed.data;

  try {
    // Dedup: if a scan is already queued or running, return it instead of creating another
    const existing = await getLatestScan(competitor_id, orgId);
    if (existing && (existing.status === "queued" || existing.status === "running")) {
      logger.info("Scan already active — returning existing", { scanId: existing.id, competitorId: competitor_id });
      return c.json({ scan_id: existing.id, competitor_id, status: existing.status }, 200);
    }

    const scan = await createScan(competitor_id, orgId);
    await addScanJob(scan.id, competitor_id, orgId);

    logger.info("Scan queued", { scanId: scan.id, competitorId: competitor_id });

    return c.json({
      scan_id: scan.id,
      competitor_id,
      status: scan.status,
    }, 201);
  } catch (err) {
    logger.error("Failed to create scan", { error: String(err) });
    return c.json({ error: "Failed to create scan" }, 500);
  }
});

api.get("/scans", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const scans = await listScans(orgId);
  return c.json({ scans });
});

api.get("/scans/:id", requireAuth, async (c) => {
  const scan = await getScan((c.req.param("id") as string));
  if (!scan || scan.org_id !== (c.get("orgId") as string)) {
    return c.json({ error: "Not found" }, 404);
  }
  return c.json({ scan });
});

api.delete("/scans/:id", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const deleted = await deleteScan((c.req.param("id") as string), orgId);
  if (!deleted) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

api.post("/scans/:id/retry-synthesis", requireAuth, async (c) => {
  const scanId = c.req.param("id") as string;
  const orgId = c.get("orgId") as string;

  const scan = await getScan(scanId);
  if (!scan || scan.org_id !== orgId) {
    return c.json({ error: "Not found" }, 404);
  }

  if (!scan.result?.intelligence) {
    return c.json({ error: "No raw intelligence available for synthesis retry" }, 400);
  }

  const userCompany = await getUserCompany(orgId);
  if (!userCompany) {
    return c.json({ error: "Company profile not found" }, 400);
  }

  const startedAt = Date.now();
  const startLog: AgentLogEntry = {
    id: generateId("log"),
    timestamp: new Date().toISOString(),
    elapsed_ms: 0,
    source: "synthesis",
    type: "navigate",
    message: "Manual AI review retry started",
  };
  await appendScanLog(scanId, startLog);

  const prior = scan.result as CompetitorAnalysis;
  const synthesis = await synthesizeWithClaude(prior.intelligence, userCompany, {
    maxAttempts: 3,
    retryDelayMs: 10_000,
  });

  const updated: CompetitorAnalysis = {
    ...prior,
    signals: synthesis.signals,
    summary: synthesis.summary,
    battle_card: synthesis.battle_card,
    synthesis_failed: !synthesis.ok,
    synthesis_attempts: synthesis.attempts,
    ...(synthesis.error ? { synthesis_error: synthesis.error } : {}),
  };

  await updateScanResult(scanId, updated);

  const doneLog: AgentLogEntry = {
    id: generateId("log"),
    timestamp: new Date().toISOString(),
    elapsed_ms: Date.now() - startedAt,
    source: "synthesis",
    type: synthesis.ok ? "complete" : "error",
    message: synthesis.ok
      ? `Manual AI review retry succeeded (${synthesis.attempts} attempt${synthesis.attempts > 1 ? "s" : ""})`
      : `Manual AI review retry failed after ${synthesis.attempts} attempts: ${synthesis.error ?? "Unknown error"}`,
  };
  await appendScanLog(scanId, doneLog);

  return c.json({
    ok: synthesis.ok,
    scan_id: scanId,
    result: updated,
    synthesis_error: synthesis.error,
    attempts: synthesis.attempts,
  });
});

api.post("/scans/:id/briefs", requireAuth, async (c) => {
  const scanId = c.req.param("id") as string;
  const orgId = c.get("orgId") as string;

  const scan = await getScan(scanId);
  if (!scan || scan.org_id !== orgId) {
    return c.json({ error: "Not found" }, 404);
  }

  if (!scan.result) {
    return c.json({ error: "No scan result available — run a scan first" }, 400);
  }

  const userCompany = await getUserCompany(orgId);
  if (!userCompany) {
    return c.json({ error: "Company profile not found" }, 400);
  }

  const result = scan.result as CompetitorAnalysis;
  const briefs = await generateDepartmentBriefs(result, userCompany);
  if (!briefs) {
    return c.json({ ok: false, reason: "Claude failed to generate briefs" }, 500);
  }

  const updated: CompetitorAnalysis = { ...result, department_briefs: briefs };
  await updateScanResult(scanId, updated);

  return c.json({ ok: true, department_briefs: briefs });
});

api.post("/scans/:id/positioning", requireAuth, async (c) => {
  const scanId = c.req.param("id") as string;
  const orgId = c.get("orgId") as string;

  const scan = await getScan(scanId);
  if (!scan || scan.org_id !== orgId) {
    return c.json({ error: "Not found" }, 404);
  }

  if (!scan.result) {
    return c.json({ error: "No scan result available — run a scan first" }, 400);
  }

  const userCompany = await getUserCompany(orgId);
  if (!userCompany) {
    return c.json({ error: "Company profile not found" }, 400);
  }

  const result = scan.result as CompetitorAnalysis;
  const matrix = await generatePositioningMatrix(result, userCompany);
  if (!matrix) {
    return c.json({ ok: false, reason: "Claude failed to generate positioning matrix" }, 500);
  }

  const updated: CompetitorAnalysis = { ...result, positioning_matrix: matrix };
  await updateScanResult(scanId, updated);

  return c.json({ ok: true, positioning_matrix: matrix });
});

const ClientLogSchema = z.object({
  level: z.enum(["info", "warn", "error"]).default("info"),
  category: z.string().min(1).max(50).default("ui"),
  route: z.string().max(200).optional(),
  message: z.string().min(1).max(1000),
  payload: z.unknown().optional(),
});

api.post("/client-logs", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ClientLogSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.flatten().fieldErrors }, 400);
  }

  const orgId = c.get("orgId") as string;
  const userId = c.get("userId") as string;
  const userAgent = c.req.header("user-agent") ?? null;

  await db.insert(userFlowLogs).values({
    id: generateId("log"),
    orgId,
    userId,
    level: parsed.data.level,
    category: parsed.data.category,
    route: parsed.data.route ?? null,
    message: parsed.data.message,
    payload: parsed.data.payload,
    userAgent,
  });

  return c.json({ ok: true });
});

// ── SSE Stream ────────────────────────────────────────────────

api.get("/scans/:id/stream", requireAuth, async (c) => {
  const scanId = (c.req.param("id") as string);
  const orgId = c.get("orgId") as string;

  const scan = await getScan(scanId);
  if (!scan || scan.org_id !== orgId) {
    return c.json({ error: "Not found" }, 404);
  }

  // For completed/errored scans, replay log immediately then close
  if (scan.status === "complete" || scan.status === "error") {
    const chunks: string[] = [];

    for (const entry of scan.log) {
      chunks.push(formatSSE({ type: "log", scan_id: scanId, payload: entry }));
    }

    if (scan.status === "complete" && scan.result) {
      chunks.push(formatSSE({ type: "result", scan_id: scanId, payload: scan.result }));
    }

    if (scan.status === "error" && scan.error) {
      chunks.push(formatSSE({ type: "error", scan_id: scanId, payload: scan.error }));
    }

    chunks.push(formatSSE({ type: "done", scan_id: scanId, payload: null }));

    return new Response(chunks.join(""), {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  }

  // Live scan — stream events in real time
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;

  // Replay historical log first
  const historicalChunks = scan.log.map((entry) =>
    formatSSE({ type: "log", scan_id: scanId, payload: entry })
  ).join("");

  const stream = new ReadableStream({
    start(controller) {
      // Send historical entries immediately
      if (historicalChunks) {
        controller.enqueue(encoder.encode(historicalChunks));
      }

      unsubscribe = subscribe(scanId, (event) => {
        try {
          controller.enqueue(encoder.encode(formatSSE(event)));
          if (event.type === "done") {
            controller.close();
          }
        } catch {
          // Client disconnected
        }
      });

      // Heartbeat every 15s
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15_000);
    },
    cancel() {
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});

// Emit helper exposed for worker
export { emit };
