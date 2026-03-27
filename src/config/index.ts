// ─────────────────────────────────────────────────────────────
// RivalHQ — Configuration
// All config flows through here. Change env vars, not code.
// ─────────────────────────────────────────────────────────────

import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const EnvSchema = z.object({
  TINYFISH_API_KEY: z.string().optional().default(""),
  GROQ_API_KEY: z.string().optional().default(""),
  GEMINI_API_KEY: z.string().optional().default(""),
  AICREDITS_API_KEY: z.string().optional().default(""),
  OPENROUTER_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  DATABASE_URL: z.string().optional().default(""),
  REDIS_URL: z.string().optional().default(""),
  BETTER_AUTH_SECRET: z.string().optional().default("demo-secret-not-used-in-demo-mode-32chars"),
  BETTER_AUTH_URL: z.string().optional().default("http://localhost:3000"),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  // Optional: Google OAuth
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Optional: Admin dashboard secret
  ADMIN_SECRET: z.string().optional(),
  // Optional: Plausible analytics
  PLAUSIBLE_DOMAIN: z.string().optional(),
  // Optional: Email digest (Resend)
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  // Optional: Slack integration
  SLACK_WEBHOOK_URL: z.string().optional(),
  // Demo mode — bypasses auth, uses SQLite, no Redis
  DEMO_MODE: z.string().optional().default("true"),
  // SQLite DB path
  DB_PATH: z.string().optional(),
});

function loadConfig() {
  const result = EnvSchema.safeParse(process.env);

  if (!result.success) {
    const missing = result.error.issues
      .map((i) => `  • ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    process.stderr.write(`\nConfiguration error. Check your .env file:\n${missing}\n\n`);
    process.exit(1);
  }

  return result.data;
}

export const config = loadConfig();

export const IS_DEV = config.NODE_ENV === "development";

// Demo mode: true when DEMO_MODE is not explicitly "false"
export const IS_DEMO = config.DEMO_MODE !== "false";

// TinyFish single SSE endpoint
export const TINYFISH_API_URL = "https://agent.tinyfish.ai/v1/automation/run-sse";

export const TINYFISH_HEADERS = {
  "Content-Type": "application/json",
  "X-API-Key": config.TINYFISH_API_KEY,
} as const;

// Timeouts
export const TIMEOUTS = {
  AGENT_MS: 120_000,     // 2 min per TinyFish call (enough for complex SPAs)
  SYNTHESIS_MS: 60_000,  // 1 min for Claude synthesis
  TOTAL_SCAN_MS: 900_000, // 15 min per full scan
} as const;
