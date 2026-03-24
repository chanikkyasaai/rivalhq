// ─────────────────────────────────────────────────────────────
// RivalHQ — SQLite Database (better-sqlite3 + Drizzle)
// ─────────────────────────────────────────────────────────────

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { logger } from "../utils/logger.js";
import path from "path";

const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), "rivalhq.db");

let sqlite: InstanceType<typeof Database>;
try {
  sqlite = new Database(DB_PATH);
  // Enable WAL mode for better concurrent read performance
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  logger.info("SQLite database opened", { path: DB_PATH });
} catch (err) {
  logger.error("Failed to open SQLite database", { path: DB_PATH, error: String(err) });
  throw err;
}

export const db = drizzle(sqlite, { schema });
export { sqlite };
