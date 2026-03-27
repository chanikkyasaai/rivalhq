// ─────────────────────────────────────────────────────────────
// RivalHQ — Server Entry Point
// ─────────────────────────────────────────────────────────────

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { api } from "./api/routes.js";
import { orgApi } from "./api/org.js";
import { adminApi } from "./api/admin.js";
import { auth } from "./auth/index.js";
import { setDemoOrg } from "./auth/middleware.js";
import { startWorker } from "./queue/worker.js";
import { startScheduler } from "./queue/scheduler.js";
import { config, IS_DEV } from "./config/index.js";
import { logger } from "./utils/logger.js";
import { rateLimit } from "./utils/rateLimit.js";
import { bootstrapDemoData } from "./storage/index.js";
import {
  DEMO_COMPANY,
  DEMO_COMPETITORS,
  DEMO_SCAN_RESULTS,
  DEMO_WARROOM,
  DEMO_ASSESSMENT,
  DEMO_SCAN_LOGS,
  DEMO_RIPPLING_KNOWLEDGE,
} from "./demo/seed.js";

const app = new Hono();

// ── Security Headers ──────────────────────────────────────────

app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("X-XSS-Protection", "1; mode=block");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  if (!IS_DEV) {
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com https://plausible.io; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://plausible.io;"
    );
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  await next();
});

// ── Rate Limiting (API routes) ────────────────────────────────

app.use("/api/*", async (c, next) => {
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  // Allow 120 requests per minute per IP on API endpoints
  if (!rateLimit(`api:${ip}`, 120, 60_000)) {
    return c.json({ error: "Too many requests" }, 429);
  }
  await next();
});

// ── CORS ──────────────────────────────────────────────────────

app.use(
  "*",
  cors({
    origin: IS_DEV ? "*" : [config.BETTER_AUTH_URL],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);

// ── Auth (better-auth handles /api/auth/*) ────────────────────

app.all("/api/auth/*", (c) => auth.handler(c.req.raw));

// ── API Routes ────────────────────────────────────────────────

app.route("/api", api);
app.route("/api", orgApi);
app.route("/api/admin", adminApi);

// ── Landing Page ──────────────────────────────────────────────

app.get("/landing", async (c) => {
  const file = await import("fs/promises").then((fs) =>
    fs.readFile("./public/webstalker.html", "utf-8")
  );
  return c.html(file);
});

// ── Admin Dashboard ───────────────────────────────────────────

app.get("/admin", async (c) => {
  const file = await import("fs/promises").then((fs) =>
    fs.readFile("./public/admin.html", "utf-8")
  );
  return c.html(file);
});

// ── Demo Mode ─────────────────────────────────────────────────

app.get("/demo", async (c) => {
  const file = await import("fs/promises").then((fs) =>
    fs.readFile("./public/index.html", "utf-8")
  );
  return c.html(file);
});

// Demo API endpoints — no auth required
app.get("/api/demo/warroom", (c) => {
  return c.json({
    company: DEMO_COMPANY,
    competitors: DEMO_COMPETITORS,
    warroom: DEMO_WARROOM,
    assessment: DEMO_ASSESSMENT,
    scans: Object.fromEntries(
      DEMO_COMPETITORS.map((comp) => [
        comp.id,
        {
          id: `scan-${comp.id}`,
          competitor_id: comp.id,
          status: "complete",
          progress: 100,
          result: DEMO_SCAN_RESULTS[comp.id] ?? null,
          log: DEMO_SCAN_LOGS,
          created_at: "2025-03-07T10:00:00Z",
          updated_at: "2025-03-07T10:00:35Z",
        },
      ])
    ),
    // Knowledge trail pre-loaded for demo — avoids a second fetch
    knowledge: {
      "demo-rippling": DEMO_RIPPLING_KNOWLEDGE,
    },
  });
});

// Demo knowledge endpoint — matches real /api/competitors/:id/knowledge
app.get("/api/demo/competitors/:id/knowledge", (c) => {
  const id = c.req.param("id");
  if (id === "demo-rippling") return c.json({ entries: DEMO_RIPPLING_KNOWLEDGE });
  return c.json({ entries: [] });
});

// Demo CI chat — uses real Claude with demo seed data context
app.post("/api/demo/ci-chat", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const question = (body as { question?: string }).question;
  if (!question || typeof question !== "string") {
    return c.json({ ok: false, answer: "Question required.", sources: [] }, 400);
  }
  try {
    const { answerCIQuestion } = await import("./agent/ciChat.js");
    const { DEMO_COMPANY, DEMO_COMPETITORS, DEMO_SCAN_RESULTS } = await import("./demo/seed.js");
    const result = await answerCIQuestion(question, {
      competitors: DEMO_COMPETITORS.map((comp) => ({
        competitor: {
          id: comp.id,
          org_id: "demo",
          company_name: comp.company_name,
          base_url: comp.base_url,
          sources: comp.sources as import("./types/index.js").DataSource[],
          is_active: true,
          is_own_company: false,
          created_at: new Date().toISOString(),
        },
        latestAnalysis: DEMO_SCAN_RESULTS[comp.id] ?? null,
        knowledgeEntries: comp.id === "demo-rippling" ? DEMO_RIPPLING_KNOWLEDGE : [],
      })),
      userCompany: { ...DEMO_COMPANY, org_id: "demo" },
    });
    return c.json(result);
  } catch (err) {
    return c.json({ ok: false, answer: "Demo chat error.", sources: [] }, 500);
  }
});

// Demo scan stream — simulates live SSE with pre-recorded logs
app.get("/api/demo/scan/:id/stream", (c) => {
  return new Response(
    new ReadableStream({
      start(controller) {
        let idx = 0;
        const entries = DEMO_SCAN_LOGS;
        const interval = setInterval(() => {
          if (idx < entries.length) {
            const entry = entries[idx++];
            const payload = `event: log\ndata: ${JSON.stringify({ payload: entry })}\n\n`;
            controller.enqueue(new TextEncoder().encode(payload));
          } else {
            const done = `event: done\ndata: {}\n\n`;
            controller.enqueue(new TextEncoder().encode(done));
            clearInterval(interval);
            controller.close();
          }
        }, 400);
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    }
  );
});

// ── Static Files (SPA) ────────────────────────────────────────

app.use("/*", serveStatic({ root: "./public" }));

// ── 404 Fallback ──────────────────────────────────────────────

app.notFound((c) => {
  if (c.req.path.startsWith("/api")) {
    return c.json({ error: "Not found" }, 404);
  }
  return c.redirect("/");
});

// ── Error Handler ─────────────────────────────────────────────

app.onError((err, c) => {
  logger.error("Unhandled server error", { error: err.message, path: c.req.path });
  const status =
    err instanceof Error && "status" in err ? (err as { status: number }).status : 500;
  return c.json(
    {
      error: IS_DEV ? err.message : "Internal server error",
      ...(IS_DEV && { stack: err.stack }),
    },
    status as 500
  );
});

// ── Bootstrap + Start ─────────────────────────────────────────

async function main() {
  // Bootstrap demo org (creates SQLite DB tables + default user/org)
  try {
    const { orgId, userId } = await bootstrapDemoData();
    setDemoOrg(orgId, userId);
    logger.info("Demo org ready", { orgId, userId });
  } catch (err) {
    logger.error("Failed to bootstrap demo org", { error: String(err) });
    // Continue anyway — auth will fall back to session-based
  }

  // Start background worker (registers in-memory job handler)
  startWorker();

  // Start scheduler (cron-based scan scheduling)
  const scheduler = startScheduler();

  // Graceful shutdown
  async function shutdown(signal: string) {
    logger.info(`${signal} received — shutting down gracefully...`);
    scheduler.stop();
    process.exit(0);
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  serve({ fetch: app.fetch, port: config.PORT }, (info) => {
    logger.info("RivalHQ server started", {
      url: `http://localhost:${info.port}`,
      mode: config.NODE_ENV,
      api: `http://localhost:${info.port}/api/health`,
      warroom: `http://localhost:${info.port}/`,
      landing: `http://localhost:${info.port}/landing`,
    });
  });
}

void main();
