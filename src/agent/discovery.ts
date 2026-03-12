// ─────────────────────────────────────────────────────────────
// RivalHQ — Competitor Discovery Engine
//
// 4-step pipeline:
//   1. generateSearchQueries  — Claude crafts Google queries
//   2. searchForCompetitors   — TinyFish scrapes Google results
//   3. classifyCandidates     — Claude classifies similarity
//   4. assessLandscape        — Claude produces full assessment
// ─────────────────────────────────────────────────────────────

import type {
  CompetitorCandidate,
  LandscapeAssessment,
  UserCompany,
} from "../types/index.js";
import { runAgent } from "./tinyfish.js";
import { logger } from "../utils/logger.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Claude call helper ────────────────────────────────────────

async function callClaude(system: string, user: string): Promise<string | null> {
  try {
    return await callClaudeCompletion({
      system,
      user,
      maxTokens: 4096,
      model: MODEL,
      temperature: 0.2,
    });
  } catch (err) {
    logger.warn("Claude call error", { error: String(err) });
    return null;
  }
}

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

// ── Step 1: Generate search queries ──────────────────────────

export async function generateSearchQueries(
  description: string,
  geography: string,
  contextText?: string
): Promise<string[]> {
  const system = `You are a competitive intelligence expert.
Generate precise Google search queries to find competitors for a business.`;

  const user = `Company description: ${description}
Geography: ${geography}
Additional context: ${contextText ?? "none"}

Generate 4 specific Google search queries that would find direct competitors for this business.
Return only a JSON array of strings. No explanation.
Example: ["restaurant POS software India", "restaurant inventory management Chennai", "food service billing software India", "restaurant management system small business India"]`;

  const text = await callClaude(system, user);
  if (!text) return [];

  const parsed = parseJson<string[]>(text);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((q) => typeof q === "string").slice(0, 4);
}

// ── Step 2: Search for competitors ───────────────────────────

const DIRECTORY_BLOCKLIST = [
  "g2.com",
  "capterra.com",
  "wikipedia.org",
  "linkedin.com",
  "trustpilot.com",
  "getapp.com",
  "softwareadvice.com",
  "alternativeto.net",
  "producthunt.com",
  "crunchbase.com",
  "twitter.com",
  "reddit.com",
  "quora.com",
  "youtube.com",
  "facebook.com",
];

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function isBlocklisted(url: string): boolean {
  const domain = extractDomain(url);
  return DIRECTORY_BLOCKLIST.some((blocked) => domain.includes(blocked));
}

export async function searchForCompetitors(
  queries: string[],
  userDomain?: string
): Promise<CompetitorCandidate[]> {
  const seen = new Set<string>();
  if (userDomain) seen.add(extractDomain(userDomain));

  const all: CompetitorCandidate[] = [];

  for (const query of queries) {
    const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&ia=web`;
    const result = await runAgent({
      url: searchUrl,
      goal: `Extract company names and their websites from these search results.
Only include actual software/service/product companies (not articles, blog posts, directories, or comparison sites).
Return JSON array: [{ "company_name": string, "url": string, "description": string }]
Max 5 results. The "description" should be one sentence about what they do based on the search snippet.`,
      browserProfile: "stealth",
    });

    if (!result.success || !result.data) continue;

    const items = Array.isArray(result.data)
      ? (result.data as Array<{ company_name?: string; url?: string; description?: string }>)
      : (result.data["results"] as Array<{ company_name?: string; url?: string; description?: string }> ?? []);

    for (const item of items) {
      if (!item.company_name || !item.url) continue;
      const domain = extractDomain(item.url);
      if (seen.has(domain)) continue;
      if (isBlocklisted(item.url)) continue;
      seen.add(domain);
      all.push({
        company_name: String(item.company_name),
        url: String(item.url),
        description: String(item.description ?? ""),
        similarity: "direct",  // placeholder, overwritten by classifyCandidates
        reason: "",
      });
    }

    if (all.length >= 10) break;
  }

  return all.slice(0, 10);
}

// ── Step 3: Classify candidates ───────────────────────────────

export async function classifyCandidates(
  candidates: CompetitorCandidate[],
  userDescription: string,
  geography: string
): Promise<CompetitorCandidate[]> {
  if (candidates.length === 0) return [];

  const system = `You are a competitive intelligence analyst.
Classify competitor candidates for a business.`;

  const user = `Our business: ${userDescription}
Geography: ${geography}

Candidates found:
${JSON.stringify(candidates, null, 2)}

For each candidate, classify:
- similarity: "direct" (same product, same market), "adjacent" (overlapping but different focus), "indirect" (different product, same budget)
- reason: one sentence why they compete with us

Return the same array with similarity and reason added.
Remove any that are clearly NOT competitors (e.g. totally unrelated businesses).
Return JSON array only.`;

  const text = await callClaude(system, user);
  if (!text) return candidates;

  const parsed = parseJson<CompetitorCandidate[]>(text);
  if (!Array.isArray(parsed)) return candidates;

  return parsed.filter(
    (c) =>
      typeof c.company_name === "string" &&
      typeof c.url === "string" &&
      ["direct", "adjacent", "indirect"].includes(c.similarity)
  );
}

// ── Step 4: Assess landscape ──────────────────────────────────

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

  const text = await callClaude(system, user);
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
