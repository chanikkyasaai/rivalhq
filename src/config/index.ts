// ─────────────────────────────────────────────────────────────
// RivalHQ — Configuration
// All config flows through here. Change env vars, not code.
// ─────────────────────────────────────────────────────────────

import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const EnvSchema = z.object({
  TINYFISH_API_KEY: z.string().min(1, "TINYFISH_API_KEY is required"),
  GROQ_API_KEY: z.string().min(1, "GROQ_API_KEY is required"),
  OPENROUTER_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid PostgreSQL connection string"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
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

// TinyFish single SSE endpoint
export const TINYFISH_API_URL = "https://agent.tinyfish.ai/v1/automation/run-sse";

export const TINYFISH_HEADERS = {
  "Content-Type": "application/json",
  "X-API-Key": config.TINYFISH_API_KEY,
} as const;

// Timeouts
export const TIMEOUTS = {
  AGENT_MS: 120_000,     // 2 min per TinyFish call
  SYNTHESIS_MS: 60_000,  // 1 min for Claude synthesis
  TOTAL_SCAN_MS: 600_000, // 10 min per full scan
} as const;
