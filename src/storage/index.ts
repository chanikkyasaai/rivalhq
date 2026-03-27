// ─────────────────────────────────────────────────────────────
// RivalHQ — Storage Layer (SQLite via Drizzle)
// ─────────────────────────────────────────────────────────────

import { eq, desc, and, ne, gt } from "drizzle-orm";
import { db, sqlite } from "../db/index.js";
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
import { generateId } from "../utils/helpers.js";
import { logger } from "../utils/logger.js";

// ── Scans ─────────────────────────────────────────────────────

export async function createScan(
  competitorId: string,
  orgId: string
): Promise<ScanJob> {
  const id = generateId("scan");
  await db
    .insert(scans)
    .values({ id, competitorId, orgId });

  const row = await db.query.scans.findFirst({ where: eq(scans.id, id) });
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
      updatedAt: new Date().toISOString(),
    })
    .where(eq(scans.id, id));
}

export async function appendScanLog(id: string, entry: AgentLogEntry): Promise<void> {
  // SQLite: fetch current log, append, save back
  const row = await db.query.scans.findFirst({ where: eq(scans.id, id) });
  if (!row) return;
  const currentLog = (row.log as AgentLogEntry[]) ?? [];
  currentLog.push(entry);
  await db
    .update(scans)
    .set({
      log: currentLog,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(scans.id, id));
}

export async function updateScanProgress(id: string, progress: number): Promise<void> {
  await db
    .update(scans)
    .set({ progress, updatedAt: new Date().toISOString() })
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
      updatedAt: new Date().toISOString(),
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

export async function getPreviousNCompletedScans(
  competitorId: string,
  orgId: string,
  excludeScanId: string,
  n: number
): Promise<ScanJob[]> {
  const rows = await db
    .select()
    .from(scans)
    .where(
      and(
        eq(scans.competitorId, competitorId),
        eq(scans.orgId, orgId),
        eq(scans.status, "complete"),
        ne(scans.id, excludeScanId)
      )
    )
    .orderBy(desc(scans.createdAt))
    .limit(n);
  return rows.map(rowToScan);
}

export async function updateScanResult(id: string, result: CompetitorAnalysis): Promise<void> {
  await db
    .update(scans)
    .set({ result: result as unknown, updatedAt: new Date().toISOString() })
    .where(eq(scans.id, id));
}

export async function setScanError(id: string, error: string): Promise<void> {
  await db
    .update(scans)
    .set({ error, status: "error", updatedAt: new Date().toISOString() })
    .where(eq(scans.id, id));
}

export async function deleteScan(id: string, orgId: string): Promise<boolean> {
  const existing = await db.query.scans.findFirst({
    where: and(eq(scans.id, id), eq(scans.orgId, orgId)),
  });
  if (!existing) return false;
  await db.delete(scans).where(and(eq(scans.id, id), eq(scans.orgId, orgId)));
  return true;
}

// ── Competitors ───────────────────────────────────────────────

export async function createCompetitor(
  orgId: string,
  companyName: string,
  baseUrl: string,
  sources: DataSource[],
  isOwnCompany = false
): Promise<Competitor> {
  const id = generateId("comp");
  await db
    .insert(competitors)
    .values({ id, orgId, companyName, baseUrl, sources, isOwnCompany });
  const row = await db.query.competitors.findFirst({ where: eq(competitors.id, id) });
  if (!row) throw new Error("Failed to create competitor");
  return rowToCompetitor(row);
}

export async function getCompetitor(id: string, orgId: string): Promise<Competitor | null> {
  const row = await db.query.competitors.findFirst({
    where: and(eq(competitors.id, id), eq(competitors.orgId, orgId)),
  });
  return row ? rowToCompetitor(row) : null;
}

export async function listCompetitors(orgId: string, includeOwnCompany = false): Promise<Competitor[]> {
  const rows = await db
    .select()
    .from(competitors)
    .where(
      includeOwnCompany
        ? and(eq(competitors.orgId, orgId), eq(competitors.isActive, true))
        : and(eq(competitors.orgId, orgId), eq(competitors.isActive, true), eq(competitors.isOwnCompany, false))
    );
  return rows.map(rowToCompetitor);
}

export async function updateCompetitor(
  id: string,
  orgId: string,
  updates: Partial<{ companyName: string; baseUrl: string; sources: DataSource[]; isActive: boolean }>
): Promise<Competitor | null> {
  await db
    .update(competitors)
    .set(updates)
    .where(and(eq(competitors.id, id), eq(competitors.orgId, orgId)));
  const row = await db.query.competitors.findFirst({
    where: and(eq(competitors.id, id), eq(competitors.orgId, orgId)),
  });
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
  const existing = await db.query.competitors.findFirst({
    where: and(eq(competitors.id, id), eq(competitors.orgId, orgId)),
  });
  if (!existing) return false;
  await db
    .update(competitors)
    .set({ isActive: false })
    .where(and(eq(competitors.id, id), eq(competitors.orgId, orgId)));
  return true;
}

export async function getOrCreateSelfCompetitor(
  orgId: string,
  companyName: string,
  baseUrl: string
): Promise<Competitor> {
  // Find existing self-competitor for this org
  const existing = await db.query.competitors.findFirst({
    where: and(
      eq(competitors.orgId, orgId),
      eq(competitors.isOwnCompany, true),
      eq(competitors.isActive, true)
    ),
  });

  if (existing) {
    // Update name/URL if company profile changed
    const needsUpdate = existing.companyName !== companyName || existing.baseUrl !== baseUrl;
    if (needsUpdate) {
      await db
        .update(competitors)
        .set({ companyName, baseUrl })
        .where(eq(competitors.id, existing.id));
      const updated = await db.query.competitors.findFirst({ where: eq(competitors.id, existing.id) });
      return rowToCompetitor(updated!);
    }
    return rowToCompetitor(existing);
  }

  // Create new self-competitor with comprehensive source list
  const allSources: DataSource[] = [
    "pricing", "jobs", "changelog", "features", "customers",
    "reviews_g2", "reviews_trustpilot", "reddit", "producthunt",
    "crunchbase", "linkedin_company", "blog", "news",
  ];

  const id = generateId("comp");
  await db
    .insert(competitors)
    .values({ id, orgId, companyName, baseUrl, sources: allSources, isOwnCompany: true });
  const row = await db.query.competitors.findFirst({ where: eq(competitors.id, id) });
  if (!row) throw new Error("Failed to create self competitor");
  return rowToCompetitor(row);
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
  const id = generateId("uc");
  await db
    .insert(userCompanies)
    .values({ id, orgId, ...data });
  const row = await db.query.userCompanies.findFirst({ where: eq(userCompanies.id, id) });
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
    slackWebhookUrl: string;
    slackAlertsEnabled: boolean;
    geography: string;
    geographyLocation: string;
  }>
): Promise<UserCompany | null> {
  await db
    .update(userCompanies)
    .set({ ...data, updatedAt: new Date().toISOString() })
    .where(eq(userCompanies.orgId, orgId));
  const row = await db.query.userCompanies.findFirst({
    where: eq(userCompanies.orgId, orgId),
  });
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
    .set({ marketAnalysis: analysis as unknown, marketAnalysisAt: new Date().toISOString() })
    .where(eq(userCompanies.orgId, orgId));
}

// ── Self Analysis ─────────────────────────────────────────────

export async function saveSelfAnalysis(
  orgId: string,
  analysis: SelfAnalysis
): Promise<void> {
  await db
    .update(userCompanies)
    .set({ selfAnalysis: analysis as unknown, selfAnalysisAt: new Date().toISOString() })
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
      id: generateId("kb"),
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
    created_at: row.createdAt ?? new Date().toISOString(),
  }));
}

// ── Organization setup ────────────────────────────────────────

export async function createOrganization(name: string, ownerId: string) {
  const orgId = generateId("org");
  await db
    .insert(organizations)
    .values({ id: orgId, name, ownerId });

  const memId = generateId("mem");
  await db.insert(orgMembers).values({ id: memId, orgId, userId: ownerId, role: "owner" });

  const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new Error("Failed to create organization");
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

  const nextRunAtStr = nextRunAt ? nextRunAt.toISOString() : null;

  if (existing) {
    await db
      .update(scanSchedules)
      .set({ frequency, nextRunAt: nextRunAtStr, isActive: frequency !== "manual" })
      .where(eq(scanSchedules.competitorId, competitorId));
  } else {
    await db
      .insert(scanSchedules)
      .values({ id: generateId("sch"), competitorId, frequency, nextRunAt: nextRunAtStr, isActive: frequency !== "manual" });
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
    .set({ lastRunAt: new Date().toISOString(), nextRunAt: nextRunAt.toISOString() })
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
    created_at: row.createdAt ?? new Date().toISOString(),
    updated_at: row.updatedAt ?? new Date().toISOString(),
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
    is_own_company: row.isOwnCompany,
    created_at: row.createdAt ?? new Date().toISOString(),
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
    base.email_digest_last_sent_at = row.emailDigestLastSentAt;
  }
  if (row.slackWebhookUrl != null) base.slack_webhook_url = row.slackWebhookUrl;
  if (row.slackAlertsEnabled != null) base.slack_alerts_enabled = row.slackAlertsEnabled;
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
    lastSentAt: r.lastSentAt ? new Date(r.lastSentAt) : null,
  }));
}

export async function getRecentSignificantScans(
  orgId: string,
  since: Date
): Promise<ScanJob[]> {
  // SQLite stores dates as ISO strings — lexicographic comparison works for ISO 8601
  const sinceStr = since.toISOString();
  const rows = await db
    .select()
    .from(scans)
    .where(
      and(
        eq(scans.orgId, orgId),
        eq(scans.hasSignificantChanges, true),
        gt(scans.updatedAt, sinceStr)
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
    .set({ emailDigestLastSentAt: new Date().toISOString() })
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
    sqlite.prepare("SELECT 1").get();
    return true;
  } catch (err) {
    logger.error("DB health check failed", { error: String(err) });
    return false;
  }
}

// ── Demo Bootstrap ────────────────────────────────────────────

export async function bootstrapDemoData(): Promise<{ orgId: string; userId: string }> {
  const userId = "demo-user-001";
  const userEmail = "demo@rivalhq.com";

  // Ensure user exists
  const existingUser = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!existingUser) {
    await db.insert(users).values({
      id: userId,
      email: userEmail,
      name: "Demo User",
      emailVerified: true,
    });
  }

  // Ensure org exists for this user
  const existingMember = await db.query.orgMembers.findFirst({
    where: eq(orgMembers.userId, userId),
  });

  if (existingMember) {
    return { orgId: existingMember.orgId, userId };
  }

  // Create org
  const orgId = generateId("org");
  await db.insert(organizations).values({ id: orgId, name: "Demo Organization", ownerId: userId });
  const memId = generateId("mem");
  await db.insert(orgMembers).values({ id: memId, orgId, userId, role: "owner" });

  logger.info("Demo org bootstrapped", { orgId, userId });
  return { orgId, userId };
}

// ── CI Chat context loader ─────────────────────────────────────

export async function getCIChatContext(orgId: string): Promise<{
  competitors: Array<{
    competitor: import("../types/index.js").Competitor;
    latestAnalysis: import("../types/index.js").CompetitorAnalysis | null;
    knowledgeEntries: import("../types/index.js").KnowledgeEntry[];
  }>;
}> {
  const allCompetitors = await listCompetitors(orgId, false);

  const results = await Promise.all(
    allCompetitors.map(async (competitor) => {
      const latestScan = await getLatestScan(competitor.id, orgId);
      const latestAnalysis = latestScan?.status === "complete" && latestScan.result
        ? latestScan.result
        : null;
      const knowledgeEntries = await getCompetitorKnowledgeEntries(competitor.id, orgId, 10);
      return { competitor, latestAnalysis, knowledgeEntries };
    })
  );

  return { competitors: results };
}

// ── Account reset ─────────────────────────────────────────────

export async function deleteAllCompetitorsForOrg(orgId: string): Promise<void> {
  // First delete all scans for this org (cascade would handle it, but be explicit)
  await db.delete(scans).where(eq(scans.orgId, orgId));
  await db.delete(competitors).where(eq(competitors.orgId, orgId));
}
