// ─────────────────────────────────────────────────────────────
// RivalHQ — Org, Company & Competitor Management Routes
// ─────────────────────────────────────────────────────────────

import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, getDemoOrg } from "../auth/middleware.js";
import {
  createOrganization,
  createUserCompany,
  getUserCompany,
  updateUserCompany,
  createCompetitor,
  listCompetitors,
  getCompetitor,
  updateCompetitor,
  softDeleteCompetitor,
  getLatestScan,
  upsertSchedule,
  createScan,
  getMarketAnalysis,
  getCompetitorKnowledgeEntries,
  getOrCreateSelfCompetitor,
  getCIChatContext,
} from "../storage/index.js";
import { addScanJob } from "../queue/index.js";
import { normalizeUrl, isValidUrl, checkSSRF, withTimeout, generateId } from "../utils/helpers.js";
import { auth } from "../auth/index.js";
import { db } from "../db/index.js";
import { orgMembers, discoverySessions, competitors as competitorsTable, scans as scansTable } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { logger } from "../utils/logger.js";
import type { DataSource, MarketPosition, CompetitorCandidate } from "../types/index.js";
import {
  discoverCompetitors,
  assessLandscape,
} from "../agent/discovery.js";
import { refreshMarketSynthesis } from "../queue/worker.js";

export const orgApi = new Hono();

// ── Auth passthrough ──────────────────────────────────────────

orgApi.all("/auth/*", (c) => auth.handler(c.req.raw));

// ── Setup (first-time onboarding) ────────────────────────────

const SetupSchema = z.object({
  org_name: z.string().min(1).max(100),
  company_name: z.string().min(1).max(100),
  company_url: z.string(),
  description: z.string().min(10).max(1000),
  target_market: z.string().min(1).max(200),
  key_strengths: z.array(z.string()).min(1).max(10),
});

const EnsureSetupSchema = z.object({
  company_name: z.string().min(1).max(100).optional(),
  company_url: z.string().optional(),
  description: z.string().min(1).max(1000).optional(),
  target_market: z.string().min(1).max(200).optional(),
  key_strengths: z.array(z.string()).max(10).optional(),
});

orgApi.post("/setup/ensure", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = EnsureSetupSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const demo = getDemoOrg();
  let orgId: string;
  let userName: string | undefined;

  if (demo) {
    orgId = demo.orgId;
  } else {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session?.user) return c.json({ error: "Unauthorized" }, 401);

    userName = session.user.name ?? undefined;

    const membership = await db.query.orgMembers.findFirst({
      where: eq(orgMembers.userId, session.user.id),
    });

    const fallbackOrgName = parsed.data.company_name?.trim() ||
      (userName ? `${userName} Company` : "My Company");

    orgId = membership?.orgId ?? (await createOrganization(`${fallbackOrgName} Org`, session.user.id)).id;
  }

  const fallbackName =
    parsed.data.company_name?.trim() ||
    (userName ? `${userName} Company` : "My Company");

  let company = await getUserCompany(orgId);
  if (!company) {
    const rawUrl = parsed.data.company_url?.trim() ?? "";
    const candidateUrl = rawUrl ? normalizeUrl(rawUrl) : "";
    const safeUrl = candidateUrl && isValidUrl(candidateUrl) && checkSSRF(candidateUrl)
      ? candidateUrl
      : "";

    company = await createUserCompany(orgId, {
      name: fallbackName,
      url: safeUrl,
      description: parsed.data.description?.trim() || "Company profile setup in progress.",
      targetMarket: parsed.data.target_market?.trim() || "General market",
      keyStrengths:
        parsed.data.key_strengths?.filter((v) => v.trim().length > 0).slice(0, 10) ||
        ["Product quality"],
    });
  }

  // Auto-create self-competitor entry so MY COMPANY always appears in sidebar
  if (company.url && isValidUrl(company.url) && checkSSRF(company.url)) {
    await getOrCreateSelfCompetitor(orgId, company.name, company.url).catch(() => {});
  }

  return c.json({ ok: true, org_id: orgId, company });
});

orgApi.post("/setup", async (c) => {
  // In demo mode, setup is already complete — return 409
  const demo = getDemoOrg();
  if (demo) return c.json({ error: "Setup already complete" }, 409);

  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session?.user) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = SetupSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const { org_name, company_name, company_url, description, target_market, key_strengths } =
    parsed.data;

  const url = normalizeUrl(company_url);
  if (!isValidUrl(url) || !checkSSRF(url)) {
    return c.json({ error: "Invalid company URL" }, 400);
  }

  // Check if user already has an org
  const existing = await db.query.orgMembers.findFirst({
    where: eq(orgMembers.userId, session.user.id),
  });
  if (existing) {
    return c.json({ error: "Setup already complete" }, 409);
  }

  const org = await createOrganization(org_name, session.user.id);
  const company = await createUserCompany(org.id, {
    name: company_name,
    url,
    description,
    targetMarket: target_market,
    keyStrengths: key_strengths,
  });

  // Auto-create self-competitor so MY COMPANY appears in sidebar immediately
  await getOrCreateSelfCompetitor(org.id, company_name, url).catch(() => {});

  return c.json({ org, company }, 201);
});

// ── Current user + org ────────────────────────────────────────

orgApi.get("/me", requireAuth, async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  const orgId = c.get("orgId") as string;
  const company = await getUserCompany(orgId);

  return c.json({
    user: session?.user,
    org_id: orgId,
    company,
  });
});

// ── Company profile ───────────────────────────────────────────

const UpdateCompanySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  url: z.string().optional(),
  description: z.string().min(10).max(1000).optional(),
  target_market: z.string().max(200).optional(),
  key_strengths: z.array(z.string()).max(10).optional(),
  email_digest_enabled: z.boolean().optional(),
  email_digest_frequency: z.enum(["daily", "weekly"]).optional(),
  slack_webhook_url: z.string().max(500).optional(),
  slack_alerts_enabled: z.boolean().optional(),
  geography: z.enum(["local", "national", "regional", "global"]).optional(),
  geography_location: z.string().max(100).optional(),
});

orgApi.put("/company", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateCompanySchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const updates: Record<string, unknown> = {};
  if (parsed.data.name) updates["name"] = parsed.data.name;
  if (parsed.data.description) updates["description"] = parsed.data.description;
  if (parsed.data.target_market) updates["targetMarket"] = parsed.data.target_market;
  if (parsed.data.key_strengths) updates["keyStrengths"] = parsed.data.key_strengths;
  if (parsed.data.url) {
    const url = normalizeUrl(parsed.data.url);
    if (!isValidUrl(url) || !checkSSRF(url)) return c.json({ error: "Invalid URL" }, 400);
    updates["url"] = url;
  }
  if (parsed.data.email_digest_enabled !== undefined) {
    updates["emailDigestEnabled"] = parsed.data.email_digest_enabled;
  }
  if (parsed.data.email_digest_frequency !== undefined) {
    updates["emailDigestFrequency"] = parsed.data.email_digest_frequency;
  }
  if (parsed.data.slack_webhook_url !== undefined) {
    updates["slackWebhookUrl"] = parsed.data.slack_webhook_url;
  }
  if (parsed.data.slack_alerts_enabled !== undefined) {
    updates["slackAlertsEnabled"] = parsed.data.slack_alerts_enabled;
  }
  if (parsed.data.geography !== undefined) updates["geography"] = parsed.data.geography;
  if (parsed.data.geography_location !== undefined) updates["geographyLocation"] = parsed.data.geography_location;

  const company = await updateUserCompany(orgId, updates as Parameters<typeof updateUserCompany>[1]);
  return c.json({ company });
});

// ── Competitors ───────────────────────────────────────────────

const ALL_SOURCES = z.enum([
  "pricing", "jobs", "changelog",
  "reviews_g2", "reviews_trustpilot",
  "blog", "news", "reddit",
  "producthunt", "crunchbase", "linkedin_company",
]);

const AddCompetitorSchema = z.object({
  company_name: z.string().min(1).max(100),
  base_url: z.string(),
  sources: z
    .array(ALL_SOURCES)
    .min(1)
    .max(11)
    .default(["pricing", "jobs", "changelog"]),
});

orgApi.post("/competitors", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => null);
  const parsed = AddCompetitorSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const url = normalizeUrl(parsed.data.base_url);
  if (!isValidUrl(url) || !checkSSRF(url)) {
    return c.json({ error: "Invalid or blocked URL" }, 400);
  }

  const competitor = await createCompetitor(
    orgId,
    parsed.data.company_name,
    url,
    parsed.data.sources as DataSource[]
  );
  return c.json({ competitor }, 201);
});

orgApi.get("/competitors", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const list = await listCompetitors(orgId);
  return c.json({ competitors: list });
});

orgApi.post("/company/analyze", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const company = await getUserCompany(orgId);

  if (!company) {
    return c.json({ error: "Company profile not set up" }, 404);
  }

  const normalizedCompanyUrl = normalizeUrl(company.url);
  if (!isValidUrl(normalizedCompanyUrl) || !checkSSRF(normalizedCompanyUrl)) {
    return c.json({ error: "Invalid company URL" }, 400);
  }

  const selfCompetitor = await getOrCreateSelfCompetitor(orgId, company.name, normalizedCompanyUrl);

  const scan = await createScan(selfCompetitor.id, orgId);
  await addScanJob(scan.id, selfCompetitor.id, orgId, 5, true);

  logger.info("Triggered self company analysis", {
    orgId,
    competitorId: selfCompetitor.id,
    scanId: scan.id,
  });

  return c.json(
    {
      ok: true,
      competitor: selfCompetitor,
      scan_id: scan.id,
    },
    201
  );
});

const UpdateCompetitorSchema = z.object({
  company_name: z.string().min(1).max(100).optional(),
  base_url: z.string().optional(),
  sources: z
    .array(ALL_SOURCES)
    .min(1)
    .max(11)
    .optional(),
  is_active: z.boolean().optional(),
});

orgApi.put("/competitors/:id", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const id = (c.req.param("id") as string);
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateCompetitorSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const updates: Record<string, unknown> = {};
  if (parsed.data.company_name) updates["companyName"] = parsed.data.company_name;
  if (parsed.data.sources) updates["sources"] = parsed.data.sources;
  if (parsed.data.is_active !== undefined) updates["isActive"] = parsed.data.is_active;
  if (parsed.data.base_url) {
    const url = normalizeUrl(parsed.data.base_url);
    if (!isValidUrl(url) || !checkSSRF(url)) return c.json({ error: "Invalid URL" }, 400);
    updates["baseUrl"] = url;
  }

  const competitor = await updateCompetitor(
    id,
    orgId,
    updates as Parameters<typeof updateCompetitor>[2]
  );
  if (!competitor) return c.json({ error: "Not found" }, 404);
  return c.json({ competitor });
});

orgApi.delete("/competitors/:id", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const deleted = await softDeleteCompetitor((c.req.param("id") as string), orgId);
  if (!deleted) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

// ── Schedule ──────────────────────────────────────────────────

const ScheduleSchema = z.object({
  frequency: z.enum(["daily", "weekly", "manual"]),
  trigger_now: z.boolean().optional().default(false),
});

orgApi.post("/competitors/:id/schedule", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const competitorId = (c.req.param("id") as string);

  const competitor = await getCompetitor(competitorId, orgId);
  if (!competitor) return c.json({ error: "Not found" }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = ScheduleSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const { frequency, trigger_now } = parsed.data;

  let nextRunAt: Date | null = null;
  if (frequency === "daily") {
    nextRunAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  } else if (frequency === "weekly") {
    nextRunAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  }

  await upsertSchedule(competitorId, frequency, nextRunAt);

  if (trigger_now) {
    const scan = await createScan(competitorId, orgId);
    await addScanJob(scan.id, competitorId, orgId);
    logger.info("Triggered immediate scan", { scanId: scan.id, competitorId });
    return c.json({ ok: true, scan_id: scan.id }, 201);
  }

  return c.json({ ok: true });
});

// ── Knowledge trail for a competitor ─────────────────────────

orgApi.get("/competitors/:id/knowledge", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const competitorId = (c.req.param("id") as string);

  const competitor = await getCompetitor(competitorId, orgId);
  if (!competitor) return c.json({ error: "Not found" }, 404);

  const entries = await getCompetitorKnowledgeEntries(competitorId, orgId, 20);
  return c.json({ entries });
});

// ── Latest scan for a competitor ──────────────────────────────

orgApi.get("/competitors/:id/latest", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const competitorId = (c.req.param("id") as string);

  const scan = await getLatestScan(competitorId, orgId);
  if (!scan) return c.json({ scan: null });
  return c.json({ scan });
});

// ── War Room ──────────────────────────────────────────────────

orgApi.get("/warroom", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;

  const [company, competitorList, marketAnalysis] = await Promise.all([
    getUserCompany(orgId),
    listCompetitors(orgId),
    getMarketAnalysis(orgId),
  ]);

  if (!company) {
    return c.json({ error: "Company profile not set up" }, 404);
  }

  const analyses = await Promise.all(
    competitorList.map(async (comp) => {
      const scan = await getLatestScan(comp.id, orgId);
      return { competitor: comp, scan };
    })
  );

  const completedAnalyses = analyses
    .filter((a) => a.scan?.result)
    .map((a) => a.scan!.result!);

  // Use Claude-derived market position if available; fall back to heuristic
  let market_position: MarketPosition = marketAnalysis?.market_position ?? "unknown";
  if (!marketAnalysis && completedAnalyses.length > 0) {
    const allSignals = completedAnalyses.flatMap((a) => a.signals);
    const criticalCount = allSignals.filter((s) => s.severity === "critical").length;
    const highCount = allSignals.filter((s) => s.severity === "high").length;
    if (criticalCount === 0 && highCount < 2) market_position = "leading";
    else if (criticalCount === 0) market_position = "competitive";
    else market_position = "at_risk";
  }

  // Use Claude-derived narrative if available; fall back to heuristic
  const overall_recommendation =
    marketAnalysis?.overall_narrative ??
    (completedAnalyses[0]
      ? `Top priority: ${completedAnalyses[0].signals[0]?.recommended_action ?? "Run scans to generate recommendations."}`
      : "Add competitors and run scans to generate strategic recommendations.");

  return c.json({
    your_company: company,
    analyses: completedAnalyses,
    competitors: competitorList,
    overall_recommendation,
    last_updated: new Date().toISOString(),
    market_position,
    market_analysis: marketAnalysis ?? null,
  });
});

// ── Market Synthesis (manual trigger) ─────────────────────────

orgApi.post("/market-synthesis", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;

  try {
    await refreshMarketSynthesis(orgId);
    const analysis = await getMarketAnalysis(orgId);
    if (analysis) {
      return c.json({ ok: true, generated_at: analysis.generated_at });
    }
    return c.json({ ok: false, reason: "insufficient_data" });
  } catch (err) {
    logger.error("Market synthesis route error", { error: String(err) });
    return c.json({ ok: false, reason: "error" }, 500);
  }
});

// ── Ask Your CI — RAG chat ────────────────────────────────────

const CIChatSchema = z.object({
  question: z.string().min(3).max(500),
  competitor_id: z.string().optional(),
});

orgApi.post("/ci-chat", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => ({}));
  const parsed = CIChatSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);

  const { question, competitor_id } = parsed.data;

  try {
    const [chatCtx, userCompany] = await Promise.all([
      getCIChatContext(orgId),
      getUserCompany(orgId),
    ]);

    if (!userCompany) return c.json({ error: "Company not set up" }, 400);

    const { answerCIQuestion } = await import("../agent/ciChat.js");
    const result = await answerCIQuestion(question, {
      ...chatCtx,
      userCompany,
      focusCompetitorId: competitor_id,
    });

    return c.json(result);
  } catch (err) {
    logger.error("CI chat route error", { error: String(err) });
    return c.json({ ok: false, answer: "Error processing question.", sources: [] }, 500);
  }
});

// ── Win/Loss Synthesis ────────────────────────────────────────

const WinLossSchema = z.object({
  notes: z.string().min(20).max(10000),
});

orgApi.post("/win-loss", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => ({}));
  const parsed = WinLossSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Notes required (min 20 chars)" }, 400);

  const userCompany = await getUserCompany(orgId);
  if (!userCompany) return c.json({ error: "Company not set up" }, 400);

  const competitors = await listCompetitors(orgId);
  const competitorNames = competitors.map(c => c.company_name);

  const { analyzeWinLoss } = await import("../agent/winLoss.js");
  const result = await analyzeWinLoss(parsed.data.notes, userCompany.name, competitorNames);

  if (!result) return c.json({ ok: false, error: "Analysis failed" }, 500);

  // Persist useful knowledge entries to the knowledge base
  if (result.knowledge_entries.length > 0) {
    const { saveKnowledgeEntries } = await import("../storage/index.js");
    for (const entry of result.knowledge_entries) {
      const competitor = competitors.find(c =>
        c.company_name.toLowerCase() === entry.competitor_name.toLowerCase()
      );
      if (competitor) {
        await saveKnowledgeEntries(orgId, competitor.id, "win-loss-manual", [{
          title: entry.title,
          body: entry.body,
          entry_type: "deal_note",
          tags: entry.tags,
        }]).catch(() => {});
      }
    }
  }

  return c.json({ ok: true, ...result });
});

// ── Discovery: Start ──────────────────────────────────────────

const DiscoveryStartSchema = z.object({
  company_description: z.string().min(10).max(2000),
  geography: z.enum(["local", "regional", "national", "global"]).default("national"),
  context_text: z.string().max(5000).optional(),
});

orgApi.post("/discovery/start", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => null);
  const parsed = DiscoveryStartSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const { company_description, geography, context_text } = parsed.data;

  // Create session record
  const sessionId = generateId("disc");
  await db
    .insert(discoverySessions)
    .values({
      id: sessionId,
      orgId,
      companyDescription: company_description,
      geography,
      contextText: context_text ?? null,
    });
  const [session] = await db
    .select()
    .from(discoverySessions)
    .where(eq(discoverySessions.id, sessionId))
    .limit(1);

  if (!session) return c.json({ error: "Failed to create discovery session" }, 500);

  logger.info("Discovery started", { sessionId: session.id, orgId });

  // Get user company for SSRF check on domain
  const userCompany = await getUserCompany(orgId);
  const userDomain = userCompany?.url;

  try {
    const result = await withTimeout(
      () => discoverCompetitors(company_description, geography, userDomain),
      120_000,
      "Discovery timed out"
    );

    // Save candidates to session
    await db
      .update(discoverySessions)
      .set({ candidates: result as unknown[] })
      .where(eq(discoverySessions.id, session.id));

    return c.json({ session_id: session.id, candidates: result });
  } catch (err) {
    const errMsg = String(err);
    logger.error("Discovery failed", { sessionId: session.id, error: errMsg });

    // Extract a user-readable reason from the error
    let userError = "Discovery failed. Add competitors manually below.";
    if (errMsg.includes("credit balance") || errMsg.includes("402")) {
      userError = "AI API credits exhausted. Add credits at OpenRouter, then retry.";
    } else if (errMsg.includes("401") || errMsg.includes("invalid api key") || errMsg.includes("authentication")) {
      userError = "AI API key is invalid. Check OPENROUTER_API_KEY in your .env file.";
    } else if (errMsg.includes("timed out") || errMsg.includes("timeout")) {
      userError = "Discovery timed out. Add competitors manually or retry.";
    } else if (errMsg.includes("429") || errMsg.includes("rate limit")) {
      userError = "AI API rate limit hit. Wait a moment then retry.";
    }

    return c.json({
      session_id: session.id,
      candidates: [],
      error_message: userError,
    });
  }
});

// ── Discovery: Assess ─────────────────────────────────────────

const DiscoveryAssessSchema = z.object({
  session_id: z.string().uuid(),
  selected_urls: z.array(z.string()).min(1).max(20),
});

orgApi.post("/discovery/assess", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const body = await c.req.json().catch(() => null);
  const parsed = DiscoveryAssessSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten().fieldErrors }, 400);

  const { session_id, selected_urls } = parsed.data;

  // Load session
  const session = await db.query.discoverySessions.findFirst({
    where: eq(discoverySessions.id, session_id),
  });
  if (!session || session.orgId !== orgId) return c.json({ error: "Session not found" }, 404);

  const allCandidates = (session.candidates as CompetitorCandidate[]) ?? [];

  // Filter to selected ones; also include any manually-added URLs not in candidates
  const selectedCandidates = selected_urls.map((url) => {
    const found = allCandidates.find((c) => c.url === url);
    return (
      found ?? {
        company_name: extractCompanyNameFromUrl(url),
        url,
        description: "",
        similarity: "direct" as const,
        reason: "Manually added",
      }
    );
  });

  // Get or build user company
  const userCompany = await getUserCompany(orgId);
  if (!userCompany) return c.json({ error: "Company profile not set up" }, 404);

  // Assess landscape
  const assessment = await assessLandscape(selectedCandidates, userCompany);

  // Safety guard: never return null assessment without fallback
  const finalAssessment = assessment ?? buildFallbackAssessment(selectedCandidates, userCompany);

  // Auto-create competitor records for selected ones
  const existingCompetitors = await listCompetitors(orgId);
  const existingUrls = new Set(existingCompetitors.map((c) => extractDomain(c.base_url)));

  const competitorIds: string[] = [];
  for (const candidate of selectedCandidates) {
    const domain = extractDomain(candidate.url);
    if (existingUrls.has(domain)) {
      // Already tracked — find existing id
      const existing = existingCompetitors.find((c) => extractDomain(c.base_url) === domain);
      if (existing) competitorIds.push(existing.id);
      continue;
    }

    const url = normalizeUrl(candidate.url);
    if (!isValidUrl(url) || !checkSSRF(url)) continue;

    try {
      const comp = await createCompetitor(
        orgId,
        candidate.company_name,
        url,
        ["pricing", "jobs", "changelog"] as DataSource[]
      );
      competitorIds.push(comp.id);
    } catch (err) {
      logger.warn("Failed to create competitor during discovery", { url, error: String(err) });
    }
  }

  // Mark session complete
  await db
    .update(discoverySessions)
    .set({ assessment: finalAssessment as unknown, completed: true })
    .where(eq(discoverySessions.id, session_id));

  logger.info("Discovery assessment complete", {
    sessionId: session_id,
    competitorIds: competitorIds.length,
  });

  return c.json({ assessment: finalAssessment, competitor_ids: competitorIds });
});

// ── Discovery: Status ─────────────────────────────────────────

orgApi.get("/discovery/status/:session_id", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  const sessionId = c.req.param("session_id") as string;

  const session = await db.query.discoverySessions.findFirst({
    where: eq(discoverySessions.id, sessionId),
  });

  if (!session || session.orgId !== orgId) return c.json({ error: "Not found" }, 404);

  return c.json({
    session_id: session.id,
    candidates: session.candidates,
    assessment: session.assessment,
    completed: session.completed,
  });
});

// ── Reset Account ─────────────────────────────────────────────

orgApi.post("/reset-account", requireAuth, async (c) => {
  const orgId = c.get("orgId") as string;
  try {
    // Delete all scans for this org's competitors, then delete competitors
    const orgCompetitors = await db
      .select({ id: competitorsTable.id })
      .from(competitorsTable)
      .where(eq(competitorsTable.orgId, orgId));

    for (const comp of orgCompetitors) {
      await db.delete(scansTable).where(eq(scansTable.competitorId, comp.id));
    }
    await db.delete(competitorsTable).where(eq(competitorsTable.orgId, orgId));

    logger.info("Account reset", { orgId });
    return c.json({ ok: true });
  } catch (err) {
    logger.error("Reset account error", { error: String(err) });
    return c.json({ error: "Reset failed" }, 500);
  }
});

// ── Discovery helpers ─────────────────────────────────────────

function extractDomain(url: string): string {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function extractCompanyNameFromUrl(url: string): string {
  const domain = extractDomain(url);
  return domain.split(".")[0]?.replace(/-/g, " ") ?? domain;
}

function buildFallbackAssessment(
  candidates: CompetitorCandidate[],
  userCompany: { name: string; url: string }
) {
  const count = candidates.length;
  const plan = count <= 3 ? "starter" : count <= 10 ? "growth" : "enterprise";

  return {
    crowding_score: Math.min(count + 2, 10),
    market_label: "Your market",
    position: "emerging" as const,
    position_description:
      "Assessment could not be fully generated. Raw candidates are available for review.",
    recommended_plan: plan as "starter" | "growth" | "enterprise",
    recommendation_reason: `Based on ${count} competitors identified.`,
    upgrade_trigger: "When your competitor count grows significantly.",
    domain_ranking: [
      ...candidates.map((c, i) => ({
        company_name: c.company_name,
        url: c.url,
        rank: i + 2,
        relative_strength: Math.max(20, 70 - i * 10),
        strength_label: "Growing" as const,
        is_user_company: false,
      })),
      {
        company_name: userCompany.name,
        url: userCompany.url,
        rank: 1,
        relative_strength: 50,
        strength_label: "Emerging" as const,
        is_user_company: true,
      },
    ],
  };
}
