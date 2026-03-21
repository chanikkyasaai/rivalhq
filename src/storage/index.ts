// ─────────────────────────────────────────────────────────────
// RivalHQ — Storage Layer (PostgreSQL via Drizzle)
// ─────────────────────────────────────────────────────────────

import { eq, desc, and, sql, ne, gt } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  scans,
  competitors,
  userCompanies,
  organizations,
  orgMembers,
  scanSchedules,
  knowledgeEntries,
  users,
} from "../db/schema.js";
import type {
  ScanJob,
  Competitor,
  UserCompany,
  CompetitorAnalysis,
  AgentLogEntry,
  ScanStatus,
  DataSource,
  UrlMap,
  CompanyType,
  CompletenessTier,
  MarketAnalysis,
  SelfAnalysis,
  KnowledgeEntry,
} from "../types/index.js";
import type { KBEntry } from "../agent/knowledgeExtractor.js";
import { logger } from "../utils/logger.js";

// ── Scans ─────────────────────────────────────────────────────

export async function createScan(
  competitorId: string,
  orgId: string
): Promise<ScanJob> {
  const [row] = await db
    .insert(scans)
    .values({ competitorId, orgId })
    .returning();

  if (!row) throw new Error("Failed to create scan");
  return rowToScan(row);
}

export async function getScan(id: string): Promise<ScanJob | null> {
  const row = await db.query.scans.findFirst({ where: eq(scans.id, id) });
  return row ? rowToScan(row) : null;
}

export async function listScans(orgId: string): Promise<ScanJob[]> {
  const rows = await db
    .select()
    .from(scans)
    .where(eq(scans.orgId, orgId))
    .orderBy(desc(scans.createdAt));
  return rows.map(rowToScan);
}

export async function updateScanStatus(
  id: string,
  status: ScanStatus,
  progress?: number,
  error?: string
): Promise<void> {
  await db
    .update(scans)
    .set({
      status,
      ...(progress !== undefined ? { progress } : {}),
      ...(error !== undefined ? { error } : {}),
      updatedAt: new Date(),
    })
    .where(eq(scans.id, id));
}

export async function appendScanLog(id: string, entry: AgentLogEntry): Promise<void> {
  await db
    .update(scans)
    .set({
      log: sql`log || ${JSON.stringify([entry])}::jsonb`,
      updatedAt: new Date(),
    })
    .where(eq(scans.id, id));
}

export async function updateScanProgress(id: string, progress: number): Promise<void> {
  await db
    .update(scans)
    .set({ progress, updatedAt: new Date() })
    .where(eq(scans.id, id));
}

export async function setScanResult(
  id: string,
  result: CompetitorAnalysis,
  prevScanId?: string
): Promise<void> {
  await db
    .update(scans)
    .set({
      result: result as unknown,
      status: "complete",
      progress: 100,
      completenessScore: result.completeness_score,
      completenessTier: result.completeness_tier,
      changeScore: result.change_report?.change_score ?? null,
      hasSignificantChanges: result.change_report?.has_significant_changes ?? null,
      ...(prevScanId !== undefined ? { prevScanId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(scans.id, id));
}

export async function getPreviousCompletedScan(
  competitorId: string,
  orgId: string,
  excludeScanId: string
): Promise<ScanJob | null> {
  const row = await db.query.scans.findFirst({
    where: and(
      eq(scans.competitorId, competitorId),
      eq(scans.orgId, orgId),
      eq(scans.status, "complete"),
      ne(scans.id, excludeScanId)
    ),
    orderBy: [desc(scans.createdAt)],
  });
  return row ? rowToScan(row) : null;
}

export async function updateScanResult(id: string, result: CompetitorAnalysis): Promise<void> {
  await db
    .update(scans)
    .set({ result: result as unknown, updatedAt: new Date() })
    .where(eq(scans.id, id));
}

export async function setScanError(id: string, error: string): Promise<void> {
  await db
    .update(scans)
    .set({ error, status: "error", updatedAt: new Date() })
    .where(eq(scans.id, id));
}

export async function deleteScan(id: string, orgId: string): Promise<boolean> {
  const result = await db
    .delete(scans)
    .where(and(eq(scans.id, id), eq(scans.orgId, orgId)))
    .returning();
  return result.length > 0;
}

// ── Competitors ───────────────────────────────────────────────

export async function createCompetitor(
  orgId: string,
  companyName: string,
  baseUrl: string,
  sources: DataSource[]
): Promise<Competitor> {
  const [row] = await db
    .insert(competitors)
    .values({ orgId, companyName, baseUrl, sources })
    .returning();
  if (!row) throw new Error("Failed to create competitor");
  return rowToCompetitor(row);
}

export async function getCompetitor(id: string, orgId: string): Promise<Competitor | null> {
  const row = await db.query.competitors.findFirst({
    where: and(eq(competitors.id, id), eq(competitors.orgId, orgId)),
  });
  return row ? rowToCompetitor(row) : null;
}

export async function listCompetitors(orgId: string): Promise<Competitor[]> {
  const rows = await db
    .select()
    .from(competitors)
    .where(and(eq(competitors.orgId, orgId), eq(competitors.isActive, true)));
  return rows.map(rowToCompetitor);
}

export async function updateCompetitor(
  id: string,
  orgId: string,
  updates: Partial<{ companyName: string; baseUrl: string; sources: DataSource[]; isActive: boolean }>
): Promise<Competitor | null> {
  const [row] = await db
    .update(competitors)
    .set(updates)
    .where(and(eq(competitors.id, id), eq(competitors.orgId, orgId)))
    .returning();
  return row ? rowToCompetitor(row) : null;
}

export async function saveCompetitorRecon(
  competitorId: string,
  orgId: string,
  urlMap: UrlMap,
  companyType: CompanyType
): Promise<void> {
  await db
    .update(competitors)
    .set({ urlMap: urlMap as unknown, companyType })
    .where(and(eq(competitors.id, competitorId), eq(competitors.orgId, orgId)));
}

export async function softDeleteCompetitor(id: string, orgId: string): Promise<boolean> {
  const result = await db
    .update(competitors)
    .set({ isActive: false })
    .where(and(eq(competitors.id, id), eq(competitors.orgId, orgId)))
    .returning();
  return result.length > 0;
}

// ── Latest scan per competitor ────────────────────────────────

export async function getLatestScan(
  competitorId: string,
  orgId: string
): Promise<ScanJob | null> {
  const row = await db.query.scans.findFirst({
    where: and(eq(scans.competitorId, competitorId), eq(scans.orgId, orgId)),
    orderBy: [desc(scans.createdAt)],
  });
  return row ? rowToScan(row) : null;
}

// ── User Company ──────────────────────────────────────────────

export async function createUserCompany(
  orgId: string,
  data: {
    name: string;
    url: string;
    description: string;
    targetMarket: string;
    keyStrengths: string[];
  }
): Promise<UserCompany> {
  const [row] = await db
    .insert(userCompanies)
    .values({ orgId, ...data })
    .returning();
  if (!row) throw new Error("Failed to create user company");
  return rowToUserCompany(row);
}

export async function getUserCompany(orgId: string): Promise<UserCompany | null> {
  const row = await db.query.userCompanies.findFirst({
    where: eq(userCompanies.orgId, orgId),
  });
  return row ? rowToUserCompany(row) : null;
}

export async function updateUserCompany(
  orgId: string,
  data: Partial<{
    name: string;
    url: string;
    description: string;
    targetMarket: string;
    keyStrengths: string[];
    emailDigestEnabled: boolean;
    emailDigestFrequency: string;
    geography: string;
    geographyLocation: string;
  }>
): Promise<UserCompany | null> {
  const [row] = await db
    .update(userCompanies)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(userCompanies.orgId, orgId))
    .returning();
  return row ? rowToUserCompany(row) : null;
}

// ── Market Analysis ───────────────────────────────────────────

export async function getMarketAnalysis(orgId: string): Promise<MarketAnalysis | null> {
  const row = await db.query.userCompanies.findFirst({
    where: eq(userCompanies.orgId, orgId),
  });
  if (!row?.marketAnalysis) return null;
  return row.marketAnalysis as MarketAnalysis;
}

export async function saveMarketAnalysis(
  orgId: string,
  analysis: MarketAnalysis
): Promise<void> {
  await db
    .update(userCompanies)
    .set({ marketAnalysis: analysis as unknown, marketAnalysisAt: new Date() })
    .where(eq(userCompanies.orgId, orgId));
}

// ── Self Analysis ─────────────────────────────────────────────

export async function saveSelfAnalysis(
  orgId: string,
  analysis: SelfAnalysis
): Promise<void> {
  await db
    .update(userCompanies)
    .set({ selfAnalysis: analysis as unknown, selfAnalysisAt: new Date() })
    .where(eq(userCompanies.orgId, orgId));
}

// ── Knowledge Entries ─────────────────────────────────────────

export async function saveKnowledgeEntries(
  orgId: string,
  competitorId: string,
  scanId: string,
  entries: KBEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  await db.insert(knowledgeEntries).values(
    entries.map((e) => ({
      orgId,
      competitorId,
      scanId,
      title: e.title,
      body: e.body,
      entryType: e.entry_type,
      tags: e.tags,
    }))
  );
}

export async function getCompetitorKnowledgeEntries(
  competitorId: string,
  orgId: string,
  limit = 3
): Promise<KnowledgeEntry[]> {
  const rows = await db
    .select()
    .from(knowledgeEntries)
    .where(
      and(
        eq(knowledgeEntries.competitorId, competitorId),
        eq(knowledgeEntries.orgId, orgId)
      )
    )
    .orderBy(desc(knowledgeEntries.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    org_id: row.orgId,
    competitor_id: row.competitorId,
    scan_id: row.scanId ?? null,
    title: row.title,
    body: row.body,
    entry_type: row.entryType as KnowledgeEntry["entry_type"],
    tags: (row.tags as string[]) ?? [],
    created_at: row.createdAt.toISOString(),
  }));
}

// ── Organization setup ────────────────────────────────────────

export async function createOrganization(name: string, ownerId: string) {
  const [org] = await db
    .insert(organizations)
    .values({ name, ownerId })
    .returning();
  if (!org) throw new Error("Failed to create organization");

  await db.insert(orgMembers).values({ orgId: org.id, userId: ownerId, role: "owner" });
  return org;
}

export async function getOrgForUser(userId: string) {
  const member = await db.query.orgMembers.findFirst({
    where: eq(orgMembers.userId, userId),
    with: { org: true },
  });
  return member ?? null;
}

// ── Scan Schedules ────────────────────────────────────────────

export async function upsertSchedule(
  competitorId: string,
  frequency: "daily" | "weekly" | "manual",
  nextRunAt: Date | null
): Promise<void> {
  const existing = await db.query.scanSchedules.findFirst({
    where: eq(scanSchedules.competitorId, competitorId),
  });

  if (existing) {
    await db
      .update(scanSchedules)
      .set({ frequency, nextRunAt, isActive: frequency !== "manual" })
      .where(eq(scanSchedules.competitorId, competitorId));
  } else {
    await db
      .insert(scanSchedules)
      .values({ competitorId, frequency, nextRunAt, isActive: frequency !== "manual" });
  }
}

export async function getDueSchedules() {
  return db
    .select()
    .from(scanSchedules)
    .where(eq(scanSchedules.isActive, true));
}

export async function markScheduleRan(id: string, nextRunAt: Date) {
  await db
    .update(scanSchedules)
    .set({ lastRunAt: new Date(), nextRunAt })
    .where(eq(scanSchedules.id, id));
}

// ── Row mappers ───────────────────────────────────────────────

type ScanRow = typeof scans.$inferSelect;
type CompetitorRow = typeof competitors.$inferSelect;
type UserCompanyRow = typeof userCompanies.$inferSelect;

function rowToScan(row: ScanRow): ScanJob {
  const base: ScanJob = {
    id: row.id,
    competitor_id: row.competitorId,
    org_id: row.orgId,
    status: row.status as ScanJob["status"],
    progress: row.progress,
    log: (row.log as AgentLogEntry[]) ?? [],
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
  if (row.result != null) base.result = row.result as CompetitorAnalysis;
  if (row.error != null) base.error = row.error;
  if (row.completenessScore != null) base.completeness_score = row.completenessScore;
  if (row.completenessTier != null) base.completeness_tier = row.completenessTier as CompletenessTier;
  if (row.prevScanId != null) base.prev_scan_id = row.prevScanId;
  if (row.changeScore != null) base.change_score = row.changeScore;
  if (row.hasSignificantChanges != null) base.has_significant_changes = row.hasSignificantChanges;
  return base;
}

function rowToCompetitor(row: CompetitorRow): Competitor {
  const base: Competitor = {
    id: row.id,
    org_id: row.orgId,
    company_name: row.companyName,
    base_url: row.baseUrl,
    sources: (row.sources as DataSource[]) ?? ["pricing", "jobs", "changelog"],
    is_active: row.isActive,
    created_at: row.createdAt.toISOString(),
  };
  if (row.urlMap != null) base.url_map = row.urlMap as UrlMap;
  if (row.companyType != null) base.company_type = row.companyType as CompanyType;
  return base;
}

function rowToUserCompany(row: UserCompanyRow): UserCompany {
  const base: UserCompany = {
    id: row.id,
    org_id: row.orgId,
    name: row.name,
    url: row.url,
    description: row.description,
    target_market: row.targetMarket,
    key_strengths: (row.keyStrengths as string[]) ?? [],
  };
  if (row.selfAnalysis != null) base.self_analysis = row.selfAnalysis as SelfAnalysis;
  if (row.emailDigestEnabled != null) base.email_digest_enabled = row.emailDigestEnabled;
  if (row.emailDigestFrequency != null) {
    base.email_digest_frequency = row.emailDigestFrequency as "daily" | "weekly";
  }
  if (row.emailDigestLastSentAt != null) {
    base.email_digest_last_sent_at = row.emailDigestLastSentAt.toISOString();
  }
  if (row.geography != null) base.geography = row.geography;
  if (row.geographyLocation != null) base.geography_location = row.geographyLocation;
  return base;
}

// ── Email Digest ──────────────────────────────────────────────

export async function getOrgsForDigest(): Promise<
  { orgId: string; frequency: string; lastSentAt: Date | null }[]
> {
  const rows = await db
    .select({
      orgId: userCompanies.orgId,
      frequency: userCompanies.emailDigestFrequency,
      lastSentAt: userCompanies.emailDigestLastSentAt,
    })
    .from(userCompanies)
    .where(eq(userCompanies.emailDigestEnabled, true));

  return rows.map((r) => ({
    orgId: r.orgId,
    frequency: r.frequency ?? "weekly",
    lastSentAt: r.lastSentAt ?? null,
  }));
}

export async function getRecentSignificantScans(
  orgId: string,
  since: Date
): Promise<ScanJob[]> {
  const rows = await db
    .select()
    .from(scans)
    .where(
      and(
        eq(scans.orgId, orgId),
        eq(scans.hasSignificantChanges, true),
        gt(scans.updatedAt, since)
      )
    )
    .orderBy(desc(scans.updatedAt));

  // Deduplicate: keep only the latest scan per competitor
  const seen = new Set<string>();
  const deduped: typeof rows = [];
  for (const row of rows) {
    if (!seen.has(row.competitorId)) {
      seen.add(row.competitorId);
      deduped.push(row);
    }
  }
  return deduped.map(rowToScan);
}

export async function markDigestSent(orgId: string): Promise<void> {
  await db
    .update(userCompanies)
    .set({ emailDigestLastSentAt: new Date() })
    .where(eq(userCompanies.orgId, orgId));
}

export async function getOrgOwnerEmail(orgId: string): Promise<string | null> {
  const row = await db
    .select({ email: users.email })
    .from(organizations)
    .innerJoin(users, eq(organizations.ownerId, users.id))
    .where(eq(organizations.id, orgId))
    .limit(1);
  return row[0]?.email ?? null;
}

// Health check helper
export async function checkDbHealth(): Promise<boolean> {
  try {
    await db.execute(`SELECT 1`);
    return true;
  } catch (err) {
    logger.error("DB health check failed", { error: String(err) });
    return false;
  }
}
