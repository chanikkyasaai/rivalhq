// ─────────────────────────────────────────────────────────────
// RivalHQ — Competitor Discovery Engine
//
// 2-step pipeline:
//   1. discoverCompetitors  — TinyFish searches Google, extracts real companies
//   2. assessLandscape      — Groq produces full landscape assessment
// ─────────────────────────────────────────────────────────────

import type {
  CompetitorCandidate,
  LandscapeAssessment,
  UserCompany,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

function parseJson<T>(text: string): T | null {
  try {
    const cleaned = text
      .replace(/^```(?:json)?\n?/m, "")
      .replace(/\n?```$/m, "")
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// ── Step 1: Discover competitors (Groq → TinyFish) ────────────
// Groq crafts a short search query + precise TinyFish goal string.
// TinyFish hits Google with that query and returns real companies as JSON.

const BLOCKLIST_DOMAINS = new Set([
  "g2.com", "capterra.com", "wikipedia.org", "linkedin.com",
  "trustpilot.com", "getapp.com", "softwareadvice.com", "alternativeto.net",
  "producthunt.com", "crunchbase.com", "twitter.com", "reddit.com",
  "quora.com", "youtube.com", "facebook.com", "pcmag.com", "techradar.com",
  "fitsmallbusiness.com", "forbes.com", "businessnewsdaily.com",
  "techrepublic.com", "zdnet.com", "tomsguide.com", "medium.com",
  "hubspot.com", "techcrunch.com", "venturebeat.com",
]);

function isBlocked(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return BLOCKLIST_DOMAINS.has(host) || [...BLOCKLIST_DOMAINS].some((b) => host.endsWith(`.${b}`));
  } catch { return true; }
}

interface RawCandidate {
  company_name?: string;
  name?: string;
  url?: string;
  homepage?: string;
  description?: string;
  tagline?: string;
  what_they_do?: string;
}

interface SearchPlan {
  search_query: string;  // 3–6 word Google query
  goal: string;          // compact TinyFish instruction
}

async function buildSearchPlan(description: string, geography: string): Promise<SearchPlan> {
  const geoHint = geography === "global" || geography === "regional" ? "" : ` in ${geography}`;

  const text = await callClaudeCompletion({
    system: `You craft minimal TinyFish browser-agent instructions for finding software competitors on Google.`,
    user: `Business: "${description}"
Geography: ${geography}

Return JSON with two keys:
1. "search_query": a 3–6 word Google search phrase that would surface direct software competitors (not reviews, not lists)${geoHint ? ` — include the geography: ${geoHint}` : ""}
2. "goal": a single compact paragraph (≤80 words) telling a browser agent to: look at the Google results page, skip article/list/review sites, and for each real software company extract company_name + homepage url + one-sentence description — then return as JSON array: [{"company_name":"...","url":"https://...","description":"..."}]

Return only the JSON object. No markdown.`,
    maxTokens: 300,
    model: MODEL,
    temperature: 0.1,
  });

  if (text) {
    const parsed = parseJson<SearchPlan>(text);
    if (parsed?.search_query && parsed?.goal) {
      return parsed;
    }
  }

  // Fallback: extract first few meaningful words from description
  const keywords = description
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 3)
    .join(" ");
  const geoTag = geography === "global" || geography === "regional" ? "" : ` ${geography}`;
  return {
    search_query: `${keywords} software competitors${geoTag}`,
    goal: `Look at the Google results. For each real software company (skip article/list/review sites), extract company_name, homepage url, one-sentence description. Return JSON array only: [{"company_name":"...","url":"https://...","description":"..."}]`,
  };
}

// ── DDG HTML fetch ─────────────────────────────────────────────
// DuckDuckGo's plain-HTML endpoint has no bot protection and returns
// results in 1-2s. DDG redirects every result URL through its own
// tracker, so we decode the real URL from the `uddg` query param.

async function fetchDDGResults(query: string): Promise<RawCandidate[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  let html = "";
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0",
        "Accept": "text/html",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }

  // DDG wraps real URLs: //duckduckgo.com/l/?uddg=<encoded-real-url>
  function resolveDDG(href: string): string {
    try {
      const full = href.startsWith("//") ? `https:${href}` : href;
      const uddg = new URL(full).searchParams.get("uddg");
      return uddg ? decodeURIComponent(uddg) : full;
    } catch { return href; }
  }

  const titleRe = /<a\s+rel="nofollow"\s+class="result__a"\s+href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
  const snippetRe = /<a\s+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

  const items: Array<{ url: string; name: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = titleRe.exec(html)) !== null) {
    if (m[1] && m[2]) items.push({ url: resolveDDG(m[1].trim()), name: m[2].trim() });
  }
  const snippets: string[] = [];
  while ((m = snippetRe.exec(html)) !== null) {
    if (m[1]) snippets.push(m[1].replace(/<[^>]+>/g, "").trim());
  }

  return items.slice(0, 10).map((t, i) => ({
    company_name: t.name,
    url: t.url,
    description: snippets[i] ?? "",
  }));
}

export async function discoverCompetitors(
  description: string,
  geography: string,
  userDomain?: string
): Promise<CompetitorCandidate[]> {
  // Step A: Groq crafts a short, targeted search query
  const plan = await buildSearchPlan(description, geography);
  logger.info("Discovery search plan", { query: plan.search_query, geography });

  // Step B: Direct DDG HTML fetch — fast, no bot blocking
  const raw = await fetchDDGResults(plan.search_query);
  logger.info("DDG raw results", { count: raw.length });

  const seen = new Set<string>();
  if (userDomain) seen.add(extractDomain(userDomain));

  const candidates: CompetitorCandidate[] = [];

  for (const item of raw) {
    const name = (item.company_name ?? item.name ?? "").trim();
    const url = (item.url ?? item.homepage ?? "").trim();
    const desc = (item.description ?? item.tagline ?? item.what_they_do ?? "").trim();

    if (!name || !url) continue;

    let normalizedUrl = url;
    try { normalizedUrl = new URL(url.startsWith("http") ? url : `https://${url}`).href; } catch { continue; }

    const domain = extractDomain(normalizedUrl);
    if (seen.has(domain)) continue;
    if (isBlocked(normalizedUrl)) continue;

    seen.add(domain);
    candidates.push({
      company_name: name,
      url: normalizedUrl,
      description: desc,
      similarity: "direct",
      reason: desc,
    });

    if (candidates.length >= 8) break;
  }

  logger.info("Discovery candidates extracted", { count: candidates.length });
  return candidates;
}

// ── Step 2: Assess landscape ──────────────────────────────────

export async function assessLandscape(
  selectedCandidates: CompetitorCandidate[],
  userCompany: UserCompany
): Promise<LandscapeAssessment | null> {
  const system = `You are a senior competitive strategist.
Give honest, specific assessments. Never sugarcoat.
Return only valid JSON.`;

  const user = `My company: ${userCompany.name}
What we do: ${userCompany.description}
Market: ${userCompany.target_market}

Selected competitors: ${JSON.stringify(selectedCandidates, null, 2)}

Analyze and return this exact JSON:
{
  "crowding_score": number 1-10,
  "market_label": "specific market name e.g. Restaurant POS Software — South India",
  "position": "pioneering|emerging|competitive|crowded",
  "position_description": "2 honest sentences about their current position",
  "recommended_plan": "starter|growth|enterprise",
  "recommendation_reason": "specific reason based on their situation — mention competitor count and market dynamics",
  "upgrade_trigger": "specific situation that should trigger upgrade",
  "domain_ranking": [
    {
      "company_name": string,
      "url": string,
      "rank": number starting from 1,
      "relative_strength": number 0-100,
      "strength_label": "Dominant|Strong|Growing|Emerging|Adjacent",
      "is_user_company": false
    }
  ]
}

Include the user's own company in domain_ranking with is_user_company: true. Be honest about their rank.
Score relative_strength based on: review volume, web presence, pricing maturity, hiring activity.

Plan recommendation rules:
- NEVER recommend free plan — minimum is always starter
- 1-3 competitors → starter
- 4-10 competitors → growth
- 10+ competitors → enterprise
- If market is dominated by 1-2 giants the user cannot realistically beat → note this honestly, still recommend starter but explain niche strategy`;

  const text = await callClaudeCompletion({
    system,
    user,
    maxTokens: 4096,
    model: MODEL,
    temperature: 0.2,
  });
  if (!text) return null;

  const parsed = parseJson<LandscapeAssessment>(text);
  if (!parsed || typeof parsed.crowding_score !== "number") return null;

  // Safety: never allow free plan
  if (
    (parsed.recommended_plan as string) === "free" ||
    !["starter", "growth", "enterprise"].includes(parsed.recommended_plan)
  ) {
    parsed.recommended_plan = "starter";
  }

  return parsed;
}
