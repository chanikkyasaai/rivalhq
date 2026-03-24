// ─────────────────────────────────────────────────────────────
// RivalHQ — Anthropic Synthesis Engine
//
// Sends extracted intelligence to Claude via Anthropic.
// Returns strategic signals, battle card, and executive summary.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type {
  ExtractedIntelligence,
  UserCompany,
  StrategicSignal,
  BattleCard,
  KnowledgeEntry,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { sleep } from "../utils/helpers.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Zod Schemas for output validation ─────────────────────────

const SignalSchema = z.object({
  type: z.enum([
    "pricing_change",
    "aggressive_hiring",
    "product_acceleration",
    "customer_dissatisfaction",
    "market_expansion",
    "enterprise_push",
    "funding_signal",
    "competitor_weakness",
    "your_opportunity",
    "technology_bet",
    "channel_shift",
    "partnership_signal",
    "brand_repositioning",
  ]),
  severity: z.enum(["critical", "high", "medium", "low"]),
  title: z.string(),
  description: z.string(),
  evidence: z.array(z.string()),
  recommended_action: z.string(),
  relevant_to_you: z.boolean(),
});

const BattleCardSchema = z.object({
  their_strengths: z.array(z.string()),
  their_weaknesses: z.array(z.string()),
  how_you_win: z.array(z.string()),
  proof_points: z.array(z.string()),
  watch_out_for: z.array(z.string()),
  deal_killers: z.array(z.string()).default([]),
  ideal_target_accounts: z.array(z.string()).default([]),
});

const SynthesisOutputSchema = z.object({
  signals: z.array(SignalSchema).min(1).max(10),
  battle_card: BattleCardSchema,
  summary: z.string(),
});

type SynthesisOutput = z.infer<typeof SynthesisOutputSchema>;

interface SynthesisOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  knowledgeContext?: KnowledgeEntry[];
}

// ── Prompts ───────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a senior competitive intelligence analyst at a top-tier strategy consultancy. You have 20 years advising B2B SaaS, developer tools, and enterprise software companies.

Your job: transform raw competitive data into precise, actionable intelligence that drives real business decisions — pricing strategy, product roadmap, hiring plans, and sales positioning.

PRINCIPLES:
- Every signal must cite actual data from the raw intelligence, not inference
- Severity ratings are earned: critical = board-level response needed this week; high = leadership should discuss this quarter; medium = track and monitor; low = awareness only
- Battle card entries must be verbatim-usable in a live sales conversation — no generic platitudes
- recommended_action frames a consideration or suggestion — never a directive or guarantee
- Omit signals if the evidence is thin — 5 sharp signals beat 10 weak ones
- If self-intelligence is provided, make every signal specific to the actual gap/strength — never generic
- If knowledge base context is provided, identify trends and escalation patterns — don't repeat unchanged findings

Return ONLY valid JSON. No markdown fences. No explanation outside the JSON object.`;

function buildUserPrompt(
  intel: ExtractedIntelligence,
  company: UserCompany,
  knowledgeContext?: KnowledgeEntry[]
): string {
  const selfBlock = company.self_analysis ? `
[OUR COMPANY INTELLIGENCE — use this to make every signal specific to our actual position]
Confirmed differentiators: ${company.self_analysis.key_differentiators.join("; ")}
Known vulnerabilities: ${company.self_analysis.market_vulnerabilities.join("; ")}
Structural moats: ${company.self_analysis.competitive_moats.join("; ")}
Customer perception: "${company.self_analysis.customer_perception_summary}"

` : "";

  const kbBlock = knowledgeContext && knowledgeContext.length > 0 ? `
[HISTORICAL INTELLIGENCE — identify trends, don't repeat unchanged findings]
${knowledgeContext.map(e => `• [${e.entry_type.toUpperCase()}] ${e.title}`).join("\n")}

` : "";

  // Compute hiring trend signal for context
  const hiringContext = intel.jobs
    ? `${intel.jobs.total_open_roles} open roles (${Object.entries(intel.jobs.department_breakdown).map(([d, n]) => `${d}: ${n}`).join(", ")}). Actively hiring: ${intel.jobs.is_actively_hiring}. Notable: ${intel.jobs.notable_roles.slice(0, 5).join(", ")}`
    : "Not available";

  const pricingContext = intel.pricing
    ? `${intel.pricing.tiers.length} tiers. Model: ${intel.pricing.pricing_model}. Free tier: ${intel.pricing.has_free_tier}. Trial: ${intel.pricing.trial_days ?? "none"} days. Tiers: ${intel.pricing.tiers.map(t => `${t.name} $${t.price_monthly ?? "custom"}/mo`).join(", ")}`
    : "Not available";

  return `MY COMPANY: ${company.name}
What we do: ${company.description}
Target market: ${company.target_market}
Key strengths: ${company.key_strengths.join(", ")}
${selfBlock}${kbBlock}
COMPETITOR BEING ANALYZED: ${intel.competitor_name} (${intel.base_url})
---

RAW INTELLIGENCE:

PRICING SUMMARY: ${pricingContext}
Full pricing data: ${intel.pricing ? JSON.stringify(intel.pricing, null, 2) : "Not available"}

HIRING SUMMARY: ${hiringContext}
Full jobs data: ${intel.jobs ? JSON.stringify(intel.jobs, null, 2) : "Not available"}

PRODUCT VELOCITY (changelog):
${intel.changelog ? JSON.stringify(intel.changelog, null, 2) : "Not available"}

PRODUCT POSITIONING (features page):
${intel.features ? JSON.stringify(intel.features, null, 2) : "Not available"}

CUSTOMER BASE (case studies/customers page):
${intel.customers_data ? JSON.stringify(intel.customers_data, null, 2) : "Not available"}

INTEGRATION ECOSYSTEM:
${intel.integrations ? JSON.stringify(intel.integrations, null, 2) : "Not available"}

CUSTOMER REVIEWS:
${intel.reviews ? JSON.stringify(intel.reviews, null, 2) : "Not available"}

BLOG/CONTENT STRATEGY:
${intel.blog ? JSON.stringify(intel.blog, null, 2) : "Not available"}

NEWS & PRESS:
${intel.news ? JSON.stringify(intel.news, null, 2) : "Not available"}

COMMUNITY SENTIMENT (Reddit):
${intel.reddit ? JSON.stringify(intel.reddit, null, 2) : "Not available"}

PRODUCT HUNT:
${intel.producthunt ? JSON.stringify(intel.producthunt, null, 2) : "Not available"}

FUNDING & COMPANY DATA (Crunchbase):
${intel.crunchbase ? JSON.stringify(intel.crunchbase, null, 2) : "Not available"}

LINKEDIN ACTIVITY:
${intel.linkedin_company ? JSON.stringify(intel.linkedin_company, null, 2) : "Not available"}

---

Analyze and return this JSON (no other text):
{
  "signals": [
    {
      "type": "pricing_change|aggressive_hiring|product_acceleration|customer_dissatisfaction|market_expansion|enterprise_push|funding_signal|competitor_weakness|your_opportunity|technology_bet|channel_shift|partnership_signal|brand_repositioning",
      "severity": "critical|high|medium|low",
      "title": "8 words max — specific and concrete",
      "description": "3-4 sentences. What is happening, why it matters for our market position, and what it signals about their strategy. Be specific — name actual prices, feature names, hiring numbers.",
      "evidence": ["direct quote or specific data point from the raw intelligence above", "second specific data point"],
      "recommended_action": "One specific action MY company should consider. Must reference our specific product, market, or competitive position. Not generic. Framed as a suggestion.",
      "relevant_to_you": true
    }
  ],
  "battle_card": {
    "their_strengths": ["specific confirmed strength with evidence, not assumption"],
    "their_weaknesses": ["specific exploitable gap — must come from review complaints, missing features, or data"],
    "how_you_win": ["specific advantage we have vs this competitor — cite our strengths vs their weakness"],
    "proof_points": ["verbatim line usable in a sales call when prospect mentions this competitor — 1 sentence, confident but not dismissive"],
    "watch_out_for": ["specific threat to our pipeline or customers from this competitor"],
    "deal_killers": ["what loses us the deal when competing with them — specific scenario"],
    "ideal_target_accounts": ["account type/profile where we reliably beat them — be specific about size, industry, or use case"]
  },
  "summary": "3 sentences. Executive-level summary of their strategic posture, the #1 threat they pose to us specifically, and our single best counter-move. No generic statements."
}

Rules:
- 3-8 signals, sorted severity descending (critical first)
- relevant_to_you: true only if directly affects our strategy or pipeline
- evidence array: at least 1 specific data point per signal, not assertions
- how_you_win: must reference our specific strengths from company profile above
- proof_points: short, confident, verbatim-usable — e.g. "We integrate natively with X, they require a Zapier workaround"
- deal_killers: honest — where do they beat us?
- ideal_target_accounts: where do we consistently win against them?
- Every word earns its place. No padding. No hedging.`;
}

// ── Fallback response ─────────────────────────────────────────

function fallbackResponse(error: string): SynthesisOutput {
  return {
    signals: [
      {
        type: "competitor_weakness",
        severity: "low",
        title: "Analysis unavailable",
        description: `Synthesis failed: ${error}. Raw intelligence was still collected — check Raw Data tab.`,
        evidence: [],
        recommended_action: "Retry the scan or review raw data manually.",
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
    summary: "Synthesis failed. Raw intelligence data is available in the Raw Data tab.",
  };
}

// ── Anthropic fetch ───────────────────────────────────────────

async function callClaude(
  systemPrompt: string,
  userPrompt: string
): Promise<string | null> {
  return callClaudeCompletion({
    system: systemPrompt,
    user: userPrompt,
    maxTokens: 6144,
    model: MODEL,
    temperature: 0.2,
  });
}

// ── Main export ───────────────────────────────────────────────

export async function synthesizeWithClaude(
  intelligence: ExtractedIntelligence,
  userCompany: UserCompany,
  options: SynthesisOptions = {}
): Promise<SynthesisOutput & { ok: boolean; error?: string; attempts: number }> {
  const maxAttempts = options.maxAttempts ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 15_000;
  const userPrompt = buildUserPrompt(intelligence, userCompany, options.knowledgeContext);

  async function attempt(): Promise<{ output: SynthesisOutput | null; error?: string }> {
    try {
      const text = await callClaude(SYSTEM_PROMPT, userPrompt);
      if (!text) return { output: null, error: "Empty model response" };

      // Strip potential markdown fences
      const cleaned = text.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
      const parsed = JSON.parse(cleaned) as unknown;
      return { output: SynthesisOutputSchema.parse(parsed) };
    } catch (err) {
      logger.warn("Synthesis attempt failed", { error: String(err) });
      return { output: null, error: String(err) };
    }
  }

  let lastError = "Unknown synthesis error";

  for (let attemptNo = 1; attemptNo <= maxAttempts; attemptNo++) {
    const { output, error } = await attempt();
    if (output) {
      return {
        ...output,
        ok: true,
        attempts: attemptNo,
      };
    }

    if (error) lastError = error;

    if (attemptNo < maxAttempts) {
      logger.info("Retrying synthesis after delay", {
        attempt: attemptNo,
        nextAttempt: attemptNo + 1,
        retryDelayMs,
      });
      await sleep(retryDelayMs);
    }
  }

  logger.error("Synthesis failed after all retries", { maxAttempts, lastError });
  const fallback = fallbackResponse(`Failed after ${maxAttempts} attempts. ${lastError}`);
  return {
    ...fallback,
    ok: false,
    error: lastError,
    attempts: maxAttempts,
  };
}
