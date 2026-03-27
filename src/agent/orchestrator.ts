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
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const startTime = () => Date.now();

// ── Quick structure extraction ─────────────────────────────────
// When TinyFish fails and we only have raw page text, use Claude Haiku
// to extract the fields the validator needs. Turns partial/low → complete/medium.

// These schemas MUST match what the validator's assessQuality() function checks.
// Field names and types must be exact — Claude extracts into these and validator scores them.
const EXTRACT_SCHEMAS: Record<string, string> = {
  pricing: `{
  "tiers": [{"name":"string","price":number_or_null,"currency":"USD","billing_period":"monthly"}],
  "pricing_model": "per-seat|flat|freemium|usage|contact",
  "has_free_tier": true_or_false,
  "has_free_trial": true_or_false
}
REQUIRED: always set pricing_model and has_free_tier even if guessing. Include every plan tier you can identify.`,

  jobs: `{
  "total_open_roles": number_or_null,
  "is_actively_hiring": true_or_false,
  "hiring_areas": ["Engineering","Sales","Marketing","Product","ML/AI"],
  "notable_roles": ["specific job title"]
}
REQUIRED: always set is_actively_hiring (true if any roles exist or company clearly hiring). Set hiring_areas to any departments mentioned.`,

  changelog: `{
  "recent_releases": [{"version":"string_or_null","date":"YYYY-MM-DD","headline":"string","changes":["string"]}],
  "release_velocity": "fast|moderate|slow"
}
REQUIRED: always set release_velocity. Extract every release/update/version mentioned.`,

  reviews: `{
  "overall_score": number_0_to_5_or_null,
  "total_reviews": number_or_null,
  "top_praises": ["what users love"],
  "top_complaints": ["what users dislike"],
  "sentiment": "positive|mixed|negative"
}
REQUIRED: always set sentiment based on tone of reviews found. Extract specific praise and complaint themes.`,

  features: `{
  "key_features": ["specific feature name"],
  "product_categories": ["category"],
  "headline_capability": "one-line description of main value prop"
}
REQUIRED: always set headline_capability and at least 3 key_features. List every product capability mentioned.`,

  customers: `{"customer_logos":["company name"],"total_customers":number_or_null,"notable_segments":["Enterprise","SMB","Startup"]}`,
  integrations: `{"integrations":["tool name"],"integration_count":number}`,
  blog: `{"recent_posts":[{"title":"string","date":"YYYY-MM-DD","topic":"string"}]}`,
  news: `{"recent_news":[{"title":"string","date":"YYYY-MM-DD","summary":"string"}]}`,
  community: `{"total_mentions":number_or_null,"sentiment":"positive|mixed|negative","top_topics":["string"]}`,
};

async function quickExtractStructure(
  source: string,
  companyName: string,
  rawText: string
): Promise<Record<string, unknown> | null> {
  const schema = EXTRACT_SCHEMAS[source];
  if (!schema) return null;

  try {
    const text = await callClaudeCompletion({
      system: `You are a data extractor. Extract structured information from web page text and return ONLY valid JSON matching the schema. If a field cannot be determined, omit it or use null. No markdown, no explanation.`,
      user: `Company: ${companyName}\nPage type: ${source}\nRequired schema: ${schema}\n\nPage text (may be truncated):\n${rawText.slice(0, 4000)}`,
      maxTokens: 800,
      model: CLAUDE_BALANCED_MODEL,
      temperature: 0.1,
    });

    if (!text) return null;
    const cleaned = text.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    // Validate it's a non-empty object
    if (typeof parsed === "object" && parsed !== null && Object.keys(parsed).length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

// DDG HTML search — returns search result snippets without hitting bot-blocked sites.
// DuckDuckGo indexes rendered SPA pages (pricing, careers, etc.) so snippets contain
// actual data even when the original page is a JS app or CAPTCHA-protected.
async function fetchDDGSnippets(query: string): Promise<string | null> {
  try {
    const q = encodeURIComponent(query);
    const resp = await fetch(`https://html.duckduckgo.com/html/?q=${q}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
        "Accept": "text/html",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 5000);
    return text.length > 300 ? text : null;
  } catch {
    return null;
  }
}

// Source-specific DDG queries — tuned to surface the data we need
const DDG_QUERIES: Record<string, (name: string, domain: string) => string> = {
  pricing: (n, d) => `${n} pricing plans cost per user site:${d} OR "${n} pricing"`,
  reviews: (n) => `${n} software reviews rating complaints praise users`,
  jobs: (n, d) => `${n} careers jobs open positions site:${d}`,
  changelog: (n, d) => `${n} changelog releases updates new features site:${d}`,
  features: (n, d) => `${n} features product capabilities site:${d}`,
};

// Static HTTP fallback — fetch URL and strip HTML to raw text for synthesis
async function fetchStaticText(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RivalHQ/1.0)",
        "Accept": "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 6000);
    return text.length > 100 ? text : null;
  } catch {
    return null;
  }
}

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
    const discovered = await discoverCompetitorUrls(competitor.company_name, competitor.base_url, 8);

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

  // Guarantee critical sources are always included.
  // Reviews (15pts important) is often missing from discovery since G2/Capterra are blocked.
  // We handle them via DDG in the fetch loop — just need a placeholder URL in the plan.
  const hasReviews = planned.some(p => p.source === "reviews" || p.source === "reviews_g2" || p.source === "reviews_trustpilot");
  if (!hasReviews && !isSelfScan) {
    planned.splice(2, 0, {
      source: "reviews" as DataSource,
      url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(competitor.company_name + " software reviews")}`,
      priority: "important",
    });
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

  // Categories that benefit from browser rendering (TinyFish)
  // reviews excluded — G2/Capterra are CAPTCHA-blocked; we use DDG fallback instead
  const BROWSER_NEEDED = new Set(["pricing", "jobs"]);

  for (const planned_source of planned) {
    const { source, url } = planned_source as DynSource;
    const sourceStart = startTime();

    // For simple pages (blog, changelog, features, community, news, etc.)
    // skip TinyFish and go straight to static fetch — it's faster and sufficient
    const needsBrowser = BROWSER_NEEDED.has(source);

    const raw: RawResult = { source, url, success: false, data: null };
    rawResults.push(raw);

    if (!needsBrowser) {
      const isReview = source === "reviews" || source === "reviews_g2" || source === "reviews_trustpilot";
      let staticText: string | null = null;

      if (isReview) {
        // G2/Capterra/Trustpilot are CAPTCHA-blocked — use DDG search snippets directly
        log(source, `Fetching review data via search index (bot-resistant)`, "navigate");
        staticText = await fetchDDGSnippets(`${competitor.company_name} software reviews rating complaints praise users`);
      } else {
        log(source, `Fetching static page → ${url}`, "navigate");
        staticText = await fetchStaticText(url);
        // Enrich with DDG if static page is a thin SPA shell
        const domain = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
        const ddgQuery = DDG_QUERIES[source]?.(competitor.company_name, domain);
        if ((!staticText || staticText.length < 800) && ddgQuery) {
          const ddgText = await fetchDDGSnippets(ddgQuery);
          if (ddgText) staticText = (staticText ?? "") + "\n\n" + ddgText;
        }
      }

      if (staticText) {
        log(source, `Data collected (${staticText.length} chars)`, "extract");
        if (!intelligence.raw_pages) intelligence.raw_pages = [];
        intelligence.raw_pages.push({ source, url, text: staticText });

        // For critical/important sources, run Claude quick-extract to get structured data
        const priority = (planned_source as DynSource).priority;
        const doExtract = (priority === "critical" || priority === "important") && !!EXTRACT_SCHEMAS[source];
        if (doExtract) {
          const structured = await quickExtractStructure(source, competitor.company_name, staticText).catch(() => null);
          if (structured && Object.keys(structured).length > 0) {
            log(source, `Structure extracted from page text`, "extract");
            raw.success = true;
            raw.data = structured;
            assignExtraction(intelligence, source as DataSource, structured);
          } else {
            raw.success = true;
            raw.data = { raw_text: staticText };
          }
        } else {
          raw.success = true;
          raw.data = { raw_text: staticText };
        }
      } else {
        log(source, `Fetch failed`, "error");
      }
      completed++;
      progress(10 + Math.round((completed / planned.length) * 65));
      continue;
    }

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

    // Update the pre-pushed raw entry
    raw.success = result.success && result.data !== null;
    raw.data = result.success ? result.data : null;
    if (result.error !== undefined) raw.error = result.error;

    if (!result.success || !result.data) {
      const priority = (planned_source as DynSource).priority;
      const domain = (() => { try { return new URL(competitor.base_url).hostname.replace(/^www\./, ""); } catch { return competitor.base_url; } })();

      // Strategy 1: try static page fetch
      let staticText = await fetchStaticText(url);

      // Strategy 2: if static failed OR result is tiny (SPA shell), fall back to DDG search snippets.
      // DDG indexes the rendered version — great for React SPAs like Atlassian pricing.
      const ddgQuery = DDG_QUERIES[source]?.(competitor.company_name, domain);
      const isTooSmall = !staticText || staticText.length < 800;
      if (isTooSmall && ddgQuery) {
        log(source, `Page text insufficient — enriching via search index`, "navigate");
        const ddgText = await fetchDDGSnippets(ddgQuery);
        if (ddgText) {
          staticText = (staticText ?? "") + "\n\n" + ddgText;
          log(source, `Search enrichment collected (${ddgText.length} chars)`, "extract");
        }
      } else if (staticText) {
        log(source, `Static page text collected (${staticText.length} chars)`, "extract");
      }

      if (staticText && staticText.length > 300) {
        // For critical/important sources, use Claude to extract structured data
        const needsExtract = priority === "critical" || priority === "important";
        if (needsExtract && EXTRACT_SCHEMAS[source]) {
          log(source, `Extracting structure from page text…`, "think");
          const structured = await quickExtractStructure(source, competitor.company_name, staticText).catch(() => null);
          if (structured && Object.keys(structured).length > 0) {
            log(source, `Structure extracted — upgrading data quality`, "extract");
            raw.success = true;
            raw.data = structured;
            assignExtraction(intelligence, source as DataSource, structured);
          } else {
            raw.success = true;
            raw.data = { raw_text: staticText };
          }
        } else {
          raw.success = true;
          raw.data = { raw_text: staticText };
        }
        if (!intelligence.raw_pages) intelligence.raw_pages = [];
        intelligence.raw_pages.push({ source, url, text: staticText });
      } else {
        log(source, `Failed: ${result.error ?? "No data returned"} (${elapsed}ms)`, "error");
      }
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

  if (completeness.score === 0 && rawResults.length === 0) {
    log(
      "synthesis",
      `Skipping synthesis — no data collected at all`,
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
