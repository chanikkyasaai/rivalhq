// ─────────────────────────────────────────────────────────────
// RivalHQ — SQLite Schema (Drizzle)
// ─────────────────────────────────────────────────────────────

import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const now = sql`(strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`;

// ── Users ──────────────────────────────────────────────────────
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: text("access_token_expires_at"),
  refreshTokenExpiresAt: text("refresh_token_expires_at"),
  scope: text("scope"),
  tokenType: text("token_type"),
  expiresAt: text("expires_at"),
  password: text("password"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull().default(now),
});

export const orgMembers = sqliteTable("org_members", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "admin", "member"] }).notNull().default("member"),
});

export const userCompanies = sqliteTable("user_companies", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  description: text("description").notNull().default(""),
  targetMarket: text("target_market").notNull().default(""),
  keyStrengths: text("key_strengths", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
  marketAnalysis: text("market_analysis", { mode: "json" }).$type<unknown>(),
  marketAnalysisAt: text("market_analysis_at"),
  selfAnalysis: text("self_analysis", { mode: "json" }).$type<unknown>(),
  selfAnalysisAt: text("self_analysis_at"),
  emailDigestEnabled: integer("email_digest_enabled", { mode: "boolean" }).default(false),
  emailDigestFrequency: text("email_digest_frequency").default("weekly"),
  emailDigestLastSentAt: text("email_digest_last_sent_at"),
  slackWebhookUrl: text("slack_webhook_url"),
  slackAlertsEnabled: integer("slack_alerts_enabled", { mode: "boolean" }).default(false),
  geography: text("geography").default("global"),
  geographyLocation: text("geography_location"),
});

export const competitors = sqliteTable("competitors", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  companyName: text("company_name").notNull(),
  baseUrl: text("base_url").notNull(),
  sources: text("sources", { mode: "json" }).$type<string[]>().notNull().default([]),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  isOwnCompany: integer("is_own_company", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(now),
  urlMap: text("url_map", { mode: "json" }).$type<unknown>(),
  companyType: text("company_type").default("unknown"),
});

export const scans = sqliteTable("scans", {
  id: text("id").primaryKey(),
  competitorId: text("competitor_id").notNull().references(() => competitors.id, { onDelete: "cascade" }),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["queued", "running", "complete", "error"] }).notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  log: text("log", { mode: "json" }).$type<unknown[]>().notNull().default([]),
  result: text("result", { mode: "json" }).$type<unknown>(),
  error: text("error"),
  completenessScore: integer("completeness_score"),
  completenessTier: text("completeness_tier", { enum: ["sufficient", "partial", "insufficient"] }),
  prevScanId: text("prev_scan_id"),
  changeScore: integer("change_score"),
  hasSignificantChanges: integer("has_significant_changes", { mode: "boolean" }),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const scanSchedules = sqliteTable("scan_schedules", {
  id: text("id").primaryKey(),
  competitorId: text("competitor_id").notNull().references(() => competitors.id, { onDelete: "cascade" }),
  frequency: text("frequency", { enum: ["daily", "weekly", "manual"] }).notNull().default("manual"),
  nextRunAt: text("next_run_at"),
  lastRunAt: text("last_run_at"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

export const discoverySessions = sqliteTable("discovery_sessions", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  companyDescription: text("company_description").notNull(),
  geography: text("geography").notNull().default("national"),
  contextText: text("context_text"),
  candidates: text("candidates", { mode: "json" }).$type<unknown[]>().notNull().default([]),
  assessment: text("assessment", { mode: "json" }).$type<unknown>(),
  completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(now),
});

export const knowledgeEntries = sqliteTable("knowledge_entries", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  competitorId: text("competitor_id").notNull().references(() => competitors.id, { onDelete: "cascade" }),
  scanId: text("scan_id"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  entryType: text("entry_type", { enum: ["insight", "pattern", "opportunity", "risk", "deal_note"] }).notNull(),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
  createdAt: text("created_at").notNull().default(now),
});

export const userFlowLogs = sqliteTable("user_flow_logs", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  level: text("level", { enum: ["info", "warn", "error"] }).notNull().default("info"),
  category: text("category").notNull().default("ui"),
  route: text("route"),
  message: text("message").notNull(),
  payload: text("payload", { mode: "json" }).$type<unknown>(),
  userAgent: text("user_agent"),
  createdAt: text("created_at").notNull().default(now),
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
