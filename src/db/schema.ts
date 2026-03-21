// ─────────────────────────────────────────────────────────────
// RivalHQ — Drizzle Schema
// ─────────────────────────────────────────────────────────────

import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";

// ── Users ──────────────────────────────────────────────────────

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ── Sessions (better-auth managed) ────────────────────────────

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ── Accounts (better-auth managed) ────────────────────────────

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  tokenType: text("token_type"),
  expiresAt: timestamp("expires_at"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ── Verifications (better-auth managed) ───────────────────────

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ── Organizations ─────────────────────────────────────────────

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ── Org Members ───────────────────────────────────────────────

export const orgMembers = pgTable("org_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "admin", "member"] })
    .notNull()
    .default("member"),
});

// ── User Companies ────────────────────────────────────────────

export const userCompanies = pgTable("user_companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  description: text("description").notNull().default(""),
  targetMarket: text("target_market").notNull().default(""),
  keyStrengths: jsonb("key_strengths").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  // Cross-competitor market analysis (refreshed after each scan)
  marketAnalysis: jsonb("market_analysis").$type<unknown>(),
  marketAnalysisAt: timestamp("market_analysis_at"),
  // Mirror intelligence — how the market sees this company (from self-scan)
  selfAnalysis: jsonb("self_analysis").$type<unknown>(),
  selfAnalysisAt: timestamp("self_analysis_at"),
  // Email digest preferences
  emailDigestEnabled: boolean("email_digest_enabled").default(false),
  emailDigestFrequency: text("email_digest_frequency").default("weekly"),
  emailDigestLastSentAt: timestamp("email_digest_last_sent_at"),
  // Geography — scope + specific location (e.g. "national" + "India")
  geography: text("geography").default("global"),
  geographyLocation: text("geography_location"),
});

// ── Competitors ───────────────────────────────────────────────

export const competitors = pgTable("competitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  companyName: text("company_name").notNull(),
  baseUrl: text("base_url").notNull(),
  sources: jsonb("sources")
    .$type<string[]>()
    .notNull()
    .default(["pricing", "jobs", "changelog"]),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Recon cache — discovered URLs + company classification
  urlMap: jsonb("url_map").$type<unknown>(),
  companyType: text("company_type").default("unknown"),
});

// ── Scans ─────────────────────────────────────────────────────

export const scans = pgTable("scans", {
  id: uuid("id").primaryKey().defaultRandom(),
  competitorId: uuid("competitor_id")
    .notNull()
    .references(() => competitors.id, { onDelete: "cascade" }),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["queued", "running", "complete", "error"],
  })
    .notNull()
    .default("queued"),
  progress: integer("progress").notNull().default(0),
  log: jsonb("log").$type<unknown[]>().notNull().default([]),
  result: jsonb("result").$type<unknown>(),
  error: text("error"),
  // Denormalized quality metrics — queryable without JSON extraction
  completenessScore: integer("completeness_score"),
  completenessTier: text("completeness_tier", {
    enum: ["sufficient", "partial", "insufficient"],
  }),
  // Change detection — ID of the prior completed scan this was diffed against
  prevScanId: uuid("prev_scan_id"),
  // Denormalized change metrics — queryable without JSONB extraction
  changeScore: integer("change_score"),
  hasSignificantChanges: boolean("has_significant_changes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ── Scan Schedules ────────────────────────────────────────────

export const scanSchedules = pgTable("scan_schedules", {
  id: uuid("id").primaryKey().defaultRandom(),
  competitorId: uuid("competitor_id")
    .notNull()
    .references(() => competitors.id, { onDelete: "cascade" }),
  frequency: text("frequency", { enum: ["daily", "weekly", "manual"] })
    .notNull()
    .default("manual"),
  nextRunAt: timestamp("next_run_at"),
  lastRunAt: timestamp("last_run_at"),
  isActive: boolean("is_active").notNull().default(true),
});

// ── Discovery Sessions ────────────────────────────────────────

export const discoverySessions = pgTable("discovery_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  companyDescription: text("company_description").notNull(),
  geography: text("geography").notNull().default("national"),
  contextText: text("context_text"),
  candidates: jsonb("candidates").$type<unknown[]>().notNull().default([]),
  assessment: jsonb("assessment").$type<unknown>(),
  completed: boolean("completed").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ── Knowledge Entries ─────────────────────────────────────────
// Durable intelligence documents extracted after each competitor scan.
// scanId uses onDelete: "set null" — entries outlive their source scan.

export const knowledgeEntries = pgTable("knowledge_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  competitorId: uuid("competitor_id")
    .notNull()
    .references(() => competitors.id, { onDelete: "cascade" }),
  scanId: uuid("scan_id").references(() => scans.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  entryType: text("entry_type", {
    enum: ["insight", "pattern", "opportunity", "risk"],
  }).notNull(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ── User Flow Logs ───────────────────────────────────────────
// Frontend telemetry + client errors, grouped by user/org for debugging.

export const userFlowLogs = pgTable("user_flow_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  level: text("level", { enum: ["info", "warn", "error"] }).notNull().default("info"),
  category: text("category").notNull().default("ui"),
  route: text("route"),
  message: text("message").notNull(),
  payload: jsonb("payload").$type<unknown>(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ── Inferred types ────────────────────────────────────────────

export type DbUser = typeof users.$inferSelect;
export type DbSession = typeof sessions.$inferSelect;
export type DbOrganization = typeof organizations.$inferSelect;
export type DbOrgMember = typeof orgMembers.$inferSelect;
export type DbUserCompany = typeof userCompanies.$inferSelect;
export type DbCompetitor = typeof competitors.$inferSelect;
export type DbScan = typeof scans.$inferSelect;
export type DbScanSchedule = typeof scanSchedules.$inferSelect;
export type DbDiscoverySession = typeof discoverySessions.$inferSelect;
export type DbKnowledgeEntry = typeof knowledgeEntries.$inferSelect;
export type DbUserFlowLog = typeof userFlowLogs.$inferSelect;
