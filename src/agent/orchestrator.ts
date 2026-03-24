// ─────────────────────────────────────────────────────────────
// RivalHQ — Scan Orchestrator (Data Quality Pipeline)
//
// Pipeline:
//   0. RECON      — Discover actual URLs + company type (cached 30d)
//   1. PLAN       — Build adaptive source list with discovered URLs
//   2. FETCH      — Scrape each source, collect raw results
//   3. VALIDATE   — Build DataBlocks, compute completeness score
//   4. GATE       — Skip synthesis if score < 30 (insufficient data)
//   5. SYNTHESIZE — Claude analysis, always returns CompetitorAnalysis
// ─────────────────────────────────────────────────────────────

import type {
  ScanJob,
  Competitor,
  UserCompany,
  ProgressCallback,
  CompetitorAnalysis,
  ExtractedIntelligence,
  PricingData,
  JobsData,
  ChangelogData,
  ReviewsData,
  BlogData,
  NewsData,
  RedditData,
  ProductHuntData,
  CrunchbaseData,
  LinkedInCompanyData,
  FeaturesData,
  CustomersData,
  IntegrationsData,
  DataSource,
  AgentLogEntry,
  CompanyType,
  StrategicSignal,
  BattleCard,
} from "../types/index.js";
import { runAgent } from "./tinyfish.js";
import { buildGoal, getBrowserProfile } from "./extractor.js";
import { synthesizeWithClaude } from "./synthesis.js";
import { synthesizeSelf } from "./selfAnalysis.js";
import { reconCompetitor, isReconStale } from "./recon.js";
import { planSources } from "./sourcePlanner.js";
import { buildDataBlocks, scoreCompleteness } from "./validator.js";
import type { RawResult } from "./validator.js";
import { discoverCompetitorUrls, buildGoalForUrl } from "./webSearch.js";
import type { DiscoveredUrlCategory } from "./webSearch.js";
import { saveCompetitorRecon, getCompetitorKnowledgeEntries } from "../storage/index.js";
import { generateId } from "../utils/helpers.js";
import { logger } from "../utils/logger.js";

const startTime = () => Date.now();

// Fallback synthesis result used when data is insufficient
const SYNTHESIS_SKIPPED: {
  ok: boolean;
  signals: StrategicSignal[];
  battle_card: BattleCard;
  summary: string;
  error: string;
  attempts: number;
} = {
  ok: false,
  signals: [
    {
      type: "competitor_weakness",
      severity: "low",
      title: "Insufficient data for analysis",
      description:
        "Not enough data was collected from this competitor to generate strategic intelligence. Try running a new scan or verify the competitor URL is correct.",
      evidence: [],
      recommended_action:
        "Consider verifying the competitor URL and re-running the scan. Some sites block automated access.",
      relevant_to_you: false,
    },
  ],
  battle_card: {
    their_strengths: [],
    their_weaknesses: [],
    how_you_win: [],
    proof_points: [],
    watch_out_for: [],
    deal_killers: [],
    ideal_target_accounts: [],
  },
  summary:
    "Insufficient data collected for strategic analysis. The completeness score was below the minimum threshold. Raw data (if any) is available in the Raw Data tab.",
  error: "Completeness score below threshold — synthesis skipped",
  attempts: 0,
};

function makeLog(
  source: DataSource | "synthesis" | "system" | string,
  message: string,
  type: AgentLogEntry["type"],
  elapsed_ms: number
): AgentLogEntry {
  return {
    id: generateId("log"),
    timestamp: new Date().toISOString(),
    elapsed_ms,
    source: source as AgentLogEntry["source"],
    message,
    type,
  };
}

export async function runScan(
  job: ScanJob,
  competitor: Competitor,
  userCompany: UserCompany,
  onProgress: ProgressCallback,
  isSelfScan = false
): Promise<CompetitorAnalysis> {
  const scanStart = startTime();

  const log = (
    source: DataSource | "synthesis" | "system" | string,
    message: string,
    type: AgentLogEntry["type"] = "navigate"
  ) => {
    const entry = makeLog(source, message, type, Date.now() - scanStart);
    onProgress("log", entry);
    logger.debug(`[scan:${job.id}] ${source}: ${message}`);
    return entry;
  };

  const progress = (pct: number) => onProgress("progress", pct);

  log("system", `Starting 360° scan for ${competitor.company_name}`, "navigate");
  onProgress("status", "running");

  // ── Step 0: DYNAMIC WEB DISCOVERY ─────────────────────────
  // Search the web to find ALL relevant sources — not just fixed URLs.
  // This is what makes RivalHQ different: we discover what we don't know to look for.

  let urlMap = competitor.url_map ?? null;
  let companyType: CompanyType = competitor.company_type ?? "unknown";

  interface DynSource { source: DataSource | string; url: string; priority: "critical" | "important" | "supplemental"; goal?: string; }
  let planned: DynSource[] = [];

  log("system", `Running 360° web discovery — finding all relevant sources across the web...`, "navigate");
  progress(5);

  try {
    const discovered = await discoverCompetitorUrls(competitor.company_name, competitor.base_url, 15);

    if (discovered.length > 0) {
      const categories = [...new Set(discovered.map(u => u.category))];
      log("system", `Discovered ${discovered.length} sources: ${categories.join(", ")}`, "extract");

      const priorityMap: Record<DiscoveredUrlCategory, "critical" | "important" | "supplemental"> = {
        pricing: "critical", jobs: "critical",
        reviews: "important", features: "important", changelog: "important",
        customers: "important", funding: "important",
        community: "supplemental", comparison: "supplemental", news: "supplemental",
        blog: "supplemental", integrations: "supplemental", technical: "supplemental", other: "supplemental",
      };

      planned = discovered
        .filter(u => u.score >= 4)
        .map(u => ({
          source: u.category as DataSource,
          url: u.url,
          priority: priorityMap[u.category] ?? "supplemental",
          goal: buildGoalForUrl(u),
        }))
        .sort((a, b) => { const o = { critical: 0, important: 1, supplemental: 2 }; return o[a.priority] - o[b.priority]; });
    }
  } catch (discoveryErr) {
    log("system", `Web discovery failed: ${String(discoveryErr)} — falling back to fixed sources`, "error");
  }

  // Fallback: use cached recon + fixed source plan if web discovery found nothing
  if (planned.length === 0) {
    log("system", "Using fallback adaptive source plan...", "navigate");
    const needsRecon = !urlMap || isReconStale(urlMap.discovered_at);
    if (needsRecon) {
      const recon = await reconCompetitor(competitor.base_url, competitor.company_name);
      if (recon) {
        urlMap = recon.url_map;
        companyType = recon.company_type;
        await saveCompetitorRecon(competitor.id, competitor.org_id, urlMap, companyType).catch(() => {});
        log("system", `Recon complete: type=${companyType}`, "extract");
      }
    }
    const requestedSources = competitor.sources.filter(s => s !== "twitter" && s !== "linkedin") as DataSource[];
    planned = planSources(requestedSources, urlMap, companyType, competitor.base_url, competitor.company_name);
  }

  log("system", `Source plan (${planned.length} sources): ${planned.slice(0, 8).map(p => `${p.source}(${p.priority})`).join(", ")}${planned.length > 8 ? ` +${planned.length - 8} more` : ""}`, "navigate");

  progress(15);

  // ── Step 2: FETCH ─────────────────────────────────────────
  // Scrape each planned source and collect raw results

  const intelligence: ExtractedIntelligence = {
    competitor_id: competitor.id,
    competitor_name: competitor.company_name,
    base_url: competitor.base_url,
    extracted_at: new Date().toISOString(),
  };

  const rawResults: RawResult[] = [];
  let completed = 0;

  for (const planned_source of planned) {
    const { source, url } = planned_source as DynSource;
    const sourceStart = startTime();
    // Use dynamic goal if provided (from web discovery), else fall back to fixed goal
    const goal = (planned_source as { goal?: string }).goal ?? buildGoal(source as DataSource);
    const browserProfile = getBrowserProfile(source as DataSource);

    log(source, `Deploying agent → ${url}`, "navigate");

    const result = await runAgent({
      url,
      goal,
      browserProfile,
      onEvent: (event) => {
        if (event.type === "THINKING" && event.message) {
          log(source, `[thinking] ${event.message}`, "think");
        } else if (event.type === "ACTION" && event.message) {
          log(source, `[action] ${event.message}`, "navigate");
        } else if (event.type === "PROGRESS" && event.purpose) {
          log(source, `[progress] ${event.purpose}`, "navigate");
        }
      },
    });

    const elapsed = Date.now() - sourceStart;

    const raw: RawResult = {
      source,
      url,
      success: result.success && result.data !== null,
      data: result.success ? result.data : null,
    };
    if (result.error !== undefined) raw.error = result.error;
    rawResults.push(raw);

    if (!result.success || !result.data) {
      log(source, `Failed: ${result.error ?? "No data returned"} (${elapsed}ms)`, "error");
    } else {
      log(source, `Extracted in ${elapsed}ms`, "extract");
      assignExtraction(intelligence, source, result.data);
    }

    completed++;
    progress(10 + Math.round((completed / planned.length) * 65));
  }

  // ── Step 3: VALIDATE ──────────────────────────────────────
  // Build DataBlocks and compute completeness score

  const dataBlocks = buildDataBlocks(rawResults);
  const completeness = scoreCompleteness(dataBlocks);

  log(
    "system",
    `Data quality: score=${completeness.score}/100 tier=${completeness.tier} ` +
      `(${dataBlocks.filter((b) => b.status === "complete").length} complete, ` +
      `${dataBlocks.filter((b) => b.status === "partial").length} partial, ` +
      `${dataBlocks.filter((b) => b.status === "failed").length} failed)`,
    "extract"
  );

  progress(80);

  // ── Step 4: GATE + Step 5: SYNTHESIZE ─────────────────────

  let synthesis: {
    ok: boolean;
    signals: StrategicSignal[];
    battle_card: BattleCard;
    summary: string;
    self_analysis?: import("../types/index.js").SelfAnalysis;
    error?: string;
    attempts: number;
  };

  if (completeness.tier === "insufficient") {
    log(
      "synthesis",
      `Skipping synthesis — completeness score ${completeness.score}/100 is below threshold (30)`,
      "error"
    );
    synthesis = SYNTHESIS_SKIPPED;
  } else {
    // Load knowledge base context (latest 3 entries) for competitor scans
    // Skip for self-scans — knowledge base is per-competitor, not per-self
    let knowledgeContext: import("../types/index.js").KnowledgeEntry[] = [];
    if (!isSelfScan) {
      try {
        knowledgeContext = await getCompetitorKnowledgeEntries(competitor.id, competitor.org_id, 3);
        if (knowledgeContext.length > 0) {
          log(
            "synthesis",
            `Knowledge context: ${knowledgeContext.length} previous findings loaded`,
            "think"
          );
        } else {
          log("synthesis", "Knowledge context: first scan — no historical entries yet", "think");
        }
      } catch (kbErr) {
        logger.warn("[synthesis] Failed to load knowledge context — continuing without it", {
          error: String(kbErr),
        });
      }
    }

    if (isSelfScan) {
      log(
        "synthesis",
        `Running mirror analysis (outside-in framing) — score: ${completeness.score}/100...`,
        "think"
      );
    } else {
      log(
        "synthesis",
        `Sending to Claude for synthesis (data quality: ${completeness.tier}, score: ${completeness.score}/100)...`,
        "think"
      );
    }
    progress(85);

    const result = isSelfScan
      ? await synthesizeSelf(intelligence, userCompany)
      : await synthesizeWithClaude(intelligence, userCompany, { knowledgeContext });
    synthesis = result;

    if (result.ok) {
      log("synthesis", `Generated ${result.signals.length} strategic signals`, "complete");
      if (isSelfScan && "self_analysis" in result && result.self_analysis) {
        log("synthesis", "Mirror self-analysis embedded — will be saved to company profile", "complete");
      }
    } else {
      log(
        "synthesis",
        `AI review failed after ${result.attempts} attempt(s): ${result.error ?? "Unknown error"}`,
        "error"
      );
    }
  }

  progress(95);

  // ── Build final analysis ──────────────────────────────────

  const analysis: CompetitorAnalysis = {
    competitor_id: competitor.id,
    competitor_name: competitor.company_name,
    base_url: competitor.base_url,
    scan_id: job.id,
    intelligence,
    signals: synthesis.signals,
    summary: synthesis.summary,
    battle_card: synthesis.battle_card,
    data_blocks: dataBlocks,
    completeness_score: completeness.score,
    completeness_tier: completeness.tier,
  };

  if (!synthesis.ok) analysis.synthesis_failed = true;
  if (synthesis.attempts > 0) analysis.synthesis_attempts = synthesis.attempts;
  if (synthesis.error !== undefined) analysis.synthesis_error = synthesis.error;
  if (synthesis.self_analysis !== undefined) analysis.self_analysis = synthesis.self_analysis;

  progress(100);
  onProgress("status", "complete");
  log(
    "system",
    `Scan complete in ${((Date.now() - scanStart) / 1000).toFixed(1)}s`,
    "complete"
  );

  return analysis;
}

// ── Assign extracted data to the appropriate intel field ──────

function assignExtraction(
  intel: ExtractedIntelligence,
  source: DataSource | string,
  data: Record<string, unknown>
): void {
  switch (source) {
    case "pricing":
      intel.pricing = data as unknown as PricingData;
      break;
    case "jobs":
      intel.jobs = data as unknown as JobsData;
      break;
    case "changelog":
      intel.changelog = data as unknown as ChangelogData;
      break;
    case "reviews_g2":
    case "reviews_trustpilot":
      // Prefer the first successful review source; don't overwrite
      if (!intel.reviews) {
        intel.reviews = data as unknown as ReviewsData;
      }
      break;
    case "blog":
      intel.blog = data as unknown as BlogData;
      break;
    case "news":
      intel.news = data as unknown as NewsData;
      break;
    case "reddit":
      intel.reddit = data as unknown as RedditData;
      break;
    case "producthunt":
      intel.producthunt = data as unknown as ProductHuntData;
      break;
    case "crunchbase":
      intel.crunchbase = data as unknown as CrunchbaseData;
      break;
    case "linkedin_company":
      intel.linkedin_company = data as unknown as LinkedInCompanyData;
      break;
    case "features":
      intel.features = data as unknown as FeaturesData;
      break;
    case "customers":
    case "comparison":  // comparison pages → store in customers_data slot
      if (!intel.customers_data) intel.customers_data = data as unknown as CustomersData;
      break;
    case "integrations":
    case "technical":   // technical docs → integrations slot
      if (!intel.integrations) intel.integrations = data as unknown as IntegrationsData;
      break;
    case "reviews":     // generic reviews from web discovery
      if (!intel.reviews) intel.reviews = data as unknown as ReviewsData;
      break;
    case "community":   // reddit/HN/PH community mentions
      if (!intel.reddit) intel.reddit = data as unknown as RedditData;
      else if (!intel.producthunt) intel.producthunt = data as unknown as ProductHuntData;
      break;
    case "funding":     // crunchbase-style funding data
      if (!intel.crunchbase) intel.crunchbase = data as unknown as CrunchbaseData;
      break;
    // Unknown/other dynamic sources: log but don't crash
    default:
      logger.debug("[orchestrator] Unhandled source type, skipping", { source });
      break;
  }
}
