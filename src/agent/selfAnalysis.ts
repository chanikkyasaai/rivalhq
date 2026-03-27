// ─────────────────────────────────────────────────────────────
// RivalHQ — Mirror Intelligence (Self-Analysis)
//
// Used when the user scans their own company.
// Different system prompt: outside-in framing — "here is what the
// world sees when it looks at you." Produces the standard synthesis
// output (signals, battle_card, summary) PLUS an embedded
// self_analysis object that the worker extracts and stores on
// user_companies.self_analysis.
//
// That self_analysis then flows as context into every future
// competitor synthesis call, making them dramatically more specific.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type {
  ExtractedIntelligence,
  UserCompany,
  StrategicSignal,
  BattleCard,
  SelfAnalysis,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { sleep } from "../utils/helpers.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Zod schemas ───────────────────────────────────────────────

const SignalSchema = z.object({
  // Use .catch() so any unrecognized type maps to "competitor_weakness"
  type: z.enum([
    "pricing_change", "aggressive_hiring", "product_acceleration",
    "customer_dissatisfaction", "market_expansion", "enterprise_push",
    "funding_signal", "competitor_weakness", "your_opportunity",
    "technology_bet", "channel_shift", "partnership_signal", "brand_repositioning",
  ]).catch("competitor_weakness"),
  severity: z.enum(["critical", "high", "medium", "low"]).catch("medium"),
  title: z.string(),
  description: z.string(),
  evidence: z.array(z.string()).default([]),
  recommended_action: z.string().default(""),
  relevant_to_you: z.boolean().default(true),
});

const BattleCardSchema = z.object({
  their_strengths: z.array(z.string()).default([]),
  their_weaknesses: z.array(z.string()).default([]),
  how_you_win: z.array(z.string()).default([]),
  proof_points: z.array(z.string()).default([]),
  watch_out_for: z.array(z.string()).default([]),
});

const SelfAnalysisSchema = z.object({
  key_differentiators: z.array(z.string()).min(0).max(6).default([]),
  market_vulnerabilities: z.array(z.string()).min(0).max(6).default([]),
  competitive_moats: z.array(z.string()).min(0).max(5).default([]),
  customer_perception_summary: z.string().default(""),
});

const SelfSynthesisOutputSchema = z.object({
  signals: z.array(SignalSchema).min(0).max(10).default([]),
  battle_card: BattleCardSchema,
  summary: z.string().default(""),
  self_analysis: SelfAnalysisSchema,
});

type SelfSynthesisOutput = z.infer<typeof SelfSynthesisOutputSchema>;

// ── Prompts ───────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a market mirror analyst. You help B2B SaaS companies understand how the market perceives them — not how they see themselves.

Your lens: external signals only. Reviews, community posts, hiring patterns, product velocity, funding profile. What does the data say — not what the company claims.

Frame everything as an outsider looking in. The company will use this output to fix blind spots, sharpen positioning, and understand their actual competitive position — not their hoped-for one.

For self_analysis specifically:
- key_differentiators: what external evidence (reviews, community praise, product usage) confirms they genuinely do better than alternatives
- market_vulnerabilities: what customers actually complain about in reviews and community posts, or where the data shows a structural gap competitors could exploit
- competitive_moats: advantages that are structurally difficult to replicate — network effects, data, distribution, switching costs, brand — not just "good product"
- customer_perception_summary: the honest 1-2 sentence outside view. What do customers and the community actually think, beyond the marketing?

For signals: frame them as "here is what the market is signaling about you" — opportunities you're not capitalizing on, risks from customer dissatisfaction, strengths to double down on.

Return only valid JSON. No markdown. No explanation outside the JSON.`;

function buildSelfPrompt(intel: ExtractedIntelligence, company: UserCompany): string {
  return `This is a mirror analysis of ${company.name} — analyze them from the outside.

What they claim:
Description: ${company.description}
Target market: ${company.target_market}
Self-described strengths: ${company.key_strengths.join(", ")}

Now — what does the external data actually show?

CUSTOMER REVIEWS (how customers actually see them):
${intel.reviews ? JSON.stringify(intel.reviews, null, 2) : "Not available"}

COMMUNITY SENTIMENT (Reddit — unfiltered market opinion):
${intel.reddit ? JSON.stringify(intel.reddit, null, 2) : "Not available"}

PRODUCT HUNT PROFILE (early adopter & community perception):
${intel.producthunt ? JSON.stringify(intel.producthunt, null, 2) : "Not available"}

BLOG / CONTENT STRATEGY (what they're choosing to emphasize):
${intel.blog ? JSON.stringify(intel.blog, null, 2) : "Not available"}

RECENT PRODUCT CHANGES (build velocity + actual focus areas):
${intel.changelog ? JSON.stringify(intel.changelog, null, 2) : "Not available"}

HIRING SIGNALS (where they're investing with headcount):
${intel.jobs ? JSON.stringify(intel.jobs, null, 2) : "Not available"}

FUNDING & INVESTORS (financial trajectory):
${intel.crunchbase ? JSON.stringify(intel.crunchbase, null, 2) : "Not available"}

NEWS & PRESS COVERAGE (how the market covers them):
${intel.news ? JSON.stringify(intel.news, null, 2) : "Not available"}

LINKEDIN COMPANY ACTIVITY:
${intel.linkedin_company ? JSON.stringify(intel.linkedin_company, null, 2) : "Not available"}
${intel.raw_pages && intel.raw_pages.length > 0 ? `
RAW PAGE TEXT (extract intelligence from this):
${intel.raw_pages.slice(0, 4).map(p => `[${p.source.toUpperCase()}] ${p.text.slice(0, 800)}`).join("\n---\n")}
` : ""}
---

Analyze what the external data reveals and return JSON with this exact structure:
{
  "signals": [
    {
      "type": "MUST be one of: pricing_change, aggressive_hiring, product_acceleration, customer_dissatisfaction, market_expansion, enterprise_push, funding_signal, competitor_weakness, your_opportunity, technology_bet, channel_shift, partnership_signal, brand_repositioning",
      "severity": "critical|high|medium|low",
      "title": "what the market is signaling",
      "description": "2-3 sentences. What the external data reveals. Frame as market signals, not internal findings.",
      "evidence": ["specific data points from reviews, community, hiring, etc."],
      "recommended_action": "What to address or capitalize on based on this signal.",
      "relevant_to_you": true
    }
  ],
  "battle_card": {
    "their_strengths": ["genuine strengths confirmed by external evidence — not self-description"],
    "their_weaknesses": ["real gaps confirmed by customer feedback and external signals"],
    "how_you_win": ["their genuine differentiators — what makes them hard to displace in the market"],
    "proof_points": ["what they could honestly say to customers based on external evidence"],
    "watch_out_for": ["real vulnerabilities that could be exploited by competitors"]
  },
  "summary": "2-3 sentences: what does the market actually see when it looks at this company? Be specific, honest, and direct.",
  "self_analysis": {
    "key_differentiators": ["what external data confirms they genuinely do better — max 4-5 items"],
    "market_vulnerabilities": ["where external signals show exposure — max 4-5 items, be honest"],
    "competitive_moats": ["structurally hard-to-replicate advantages — not just 'good product' — max 3-4 items"],
    "customer_perception_summary": "1-2 sentences: the honest outside view — what do customers and community actually think?"
  }
}

Rules:
- signals: 3-7 signals sorted by severity. Frame as market signals TO this company, not ABOUT them
- Do not parrot back the company's self-description. Use only what external data confirms
- If review data is not available, use what IS available — don't return empty arrays
- Every item must be specific. No generic platitudes like "good customer service"`;
}

// ── Anthropic call ────────────────────────────────────────────

async function callClaude(userPrompt: string): Promise<string | null> {
  return callClaudeCompletion({
    system: SYSTEM_PROMPT,
    user: userPrompt,
    maxTokens: 4096,
    model: MODEL,
    temperature: 0.2,
  });
}

// ── Main export ───────────────────────────────────────────────

export async function synthesizeSelf(
  intelligence: ExtractedIntelligence,
  userCompany: UserCompany,
  options: { maxAttempts?: number; retryDelayMs?: number } = {}
): Promise<{
  signals: StrategicSignal[];
  battle_card: BattleCard;
  summary: string;
  self_analysis?: SelfAnalysis;
  ok: boolean;
  error?: string;
  attempts: number;
}> {
  const maxAttempts = options.maxAttempts ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 10_000;
  const userPrompt = buildSelfPrompt(intelligence, userCompany);

  async function attempt(): Promise<{ output: SelfSynthesisOutput | null; error?: string }> {
    try {
      const text = await callClaude(userPrompt);
      if (!text) return { output: null, error: "Empty model response" };
      const cleaned = text
        .replace(/^```(?:json)?\n?/m, "")
        .replace(/\n?```$/m, "")
        .trim();
      const parsed = JSON.parse(cleaned) as unknown;
      return { output: SelfSynthesisOutputSchema.parse(parsed) };
    } catch (err) {
      logger.warn("Self-analysis attempt failed", { error: String(err) });
      return { output: null, error: String(err) };
    }
  }

  let lastError = "Unknown self-analysis error";

  for (let n = 1; n <= maxAttempts; n++) {
    const { output, error } = await attempt();
    if (output) {
      logger.info("Self-analysis complete", {
        differentiators: output.self_analysis.key_differentiators.length,
        vulnerabilities: output.self_analysis.market_vulnerabilities.length,
      });
      return {
        signals: output.signals as StrategicSignal[],
        battle_card: output.battle_card,
        summary: output.summary,
        self_analysis: {
          ...output.self_analysis,
          generated_at: new Date().toISOString(),
        },
        ok: true,
        attempts: n,
      };
    }
    if (error) lastError = error;
    if (n < maxAttempts) await sleep(retryDelayMs);
  }

  logger.error("Self-analysis failed after all attempts", { maxAttempts, lastError });
  return {
    signals: [
      {
        type: "competitor_weakness",
        severity: "low",
        title: "Mirror analysis unavailable",
        description: `Self-analysis failed: ${lastError}. Raw intelligence was still collected.`,
        evidence: [],
        recommended_action: "Retry the scan once external data sources are accessible.",
        relevant_to_you: false,
      },
    ],
    battle_card: {
      their_strengths: [],
      their_weaknesses: [],
      how_you_win: [],
      proof_points: [],
      watch_out_for: [],
    },
    summary: "Mirror analysis failed. Raw intelligence data is available in the Raw Data tab.",
    ok: false,
    error: lastError,
    attempts: maxAttempts,
  };
}
