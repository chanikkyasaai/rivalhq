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
  // Fall back to "competitor_weakness" when model returns an unknown signal type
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
  their_strengths: z.array(z.string()),
  their_weaknesses: z.array(z.string()),
  how_you_win: z.array(z.string()),
  proof_points: z.array(z.string()),
  watch_out_for: z.array(z.string()),
  deal_killers: z.array(z.string()).default([]),
  ideal_target_accounts: z.array(z.string()).default([]),
});

const SynthesisOutputSchema = z.object({
  signals: z.array(SignalSchema).min(0).max(10).default([]),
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

const SYSTEM_PROMPT = `You are a senior competitive intelligence analyst embedded inside a company's go-to-market team. You have direct access to their product positioning, known vulnerabilities, and sales motion. Your output goes directly into sales calls, board decks, and product roadmap decisions.

Your job: transform raw competitive data into precise, deal-specific intelligence that drives real decisions THIS QUARTER — not generic observations.

PRINCIPLES:
- Every signal must name actual data: specific prices, role titles, feature names, review scores. No vague statements.
- Severity is earned by business impact: critical = respond this week (pricing threat, hiring surge targeting our segment); high = leadership decision needed this quarter; medium = monitor; low = awareness only
- Battle card entries must work verbatim in a live sales call when a prospect says "we're also looking at [competitor]"
- recommended_action must reference MY company's specific product, market position, or known gap — never generic advice
- Always generate 3-6 signals. With thin data, infer from competitor's known market position and what their hiring/pricing pattern signals
- If self-intelligence is provided: every signal must name the specific differentiator OR vulnerability it affects — not "consider our strengths"
- If knowledge base context exists: identify what has CHANGED or ESCALATED — skip unchanged findings entirely
- Signals that directly threaten active pipeline or open deals get severity bumped one level

OUTPUT QUALITY BAR:
- A bad signal: "Competitor is investing in AI"
- A good signal: "42 ML engineer hires in Q1 signals an AI-native product launch by Q3 — directly threatening our 'smart onboarding' positioning"
- A bad battle card entry: "We have better support"
- A good battle card entry: "Rippling's G2 reviews cite 2–3 week support ticket resolution. Our SLA is 4 hours with a named rep — ask them: what happens when payroll breaks at 5pm Friday?"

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

  // Compute hiring trend signal — interpret role patterns as product bets
  const hiringContext = intel.jobs
    ? `${intel.jobs.total_open_roles} open roles (${Object.entries(intel.jobs.department_breakdown ?? {}).map(([d, n]) => `${d}: ${n}`).join(", ")}). Actively hiring: ${intel.jobs.is_actively_hiring}. Notable roles: ${(intel.jobs.notable_roles ?? []).slice(0, 8).join(", ")}`
    : "Not available";

  // Infer product strategy from hiring patterns
  const hiringIntelBlock = intel.jobs ? (() => {
    const roles = (intel.jobs.notable_roles ?? []).join(" ").toLowerCase();
    const dept = intel.jobs.department_breakdown ?? {};
    const signals: string[] = [];
    if (/ml|machine learning|ai engineer|llm|nlp/.test(roles)) signals.push("AI/ML product investment (hiring signal)");
    if (/enterprise|solutions engineer|account executive|enterprise sales/.test(roles)) signals.push("Enterprise GTM expansion");
    if (/compliance|security|soc2|iso|gdpr/.test(roles)) signals.push("Compliance/security product push");
    if (/mobile|ios|android|react native/.test(roles)) signals.push("Mobile product investment");
    if (/data engineer|analytics|bi |warehouse/.test(roles)) signals.push("Data/analytics product bet");
    if (/devrel|developer advocate|api/.test(roles)) signals.push("Developer/API ecosystem build-out");
    if (/partnership|channel|reseller|alliance/.test(roles)) signals.push("Channel/partner GTM expansion");
    const engCount = (dept["Engineering"] ?? dept["engineering"] ?? 0) as number;
    const salesCount = (dept["Sales"] ?? dept["sales"] ?? 0) as number;
    if (engCount > 0 && salesCount > 0) {
      signals.push(engCount > salesCount * 2 ? "Product-led: engineering-heavy hiring" : "Sales-led: sales-heavy hiring");
    }
    return signals.length > 0
      ? `\nHIRING INTELLIGENCE (inferred product bets):\n${signals.map(s => `• ${s}`).join("\n")}`
      : "";
  })() : "";

  const pricingContext = intel.pricing
    ? `${(intel.pricing.tiers ?? []).length} tiers. Model: ${intel.pricing.pricing_model}. Free tier: ${intel.pricing.has_free_tier}. Trial: ${intel.pricing.trial_days ?? "none"} days. Tiers: ${(intel.pricing.tiers ?? []).map(t => `${t.name} $${t.price_monthly ?? "custom"}/mo`).join(", ")}`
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

HIRING SUMMARY: ${hiringContext}${hiringIntelBlock}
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
${intel.raw_pages && intel.raw_pages.length > 0 ? `
RAW PAGE TEXT (extract intelligence from this):
${intel.raw_pages.slice(0, 4).map(p => `[${p.source.toUpperCase()}] ${p.text.slice(0, 800)}`).join("\n---\n")}
` : ""}
---

Analyze and return this JSON (no other text):
{
  "signals": [
    {
      "type": "MUST be one of exactly: pricing_change, aggressive_hiring, product_acceleration, customer_dissatisfaction, market_expansion, enterprise_push, funding_signal, competitor_weakness, your_opportunity, technology_bet, channel_shift, partnership_signal, brand_repositioning",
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
- Always generate 3-6 signals — never return empty array. Infer from available data plus competitor's known market position.
- relevant_to_you: true if it affects our pipeline, positioning, or roadmap THIS quarter
- evidence: ≥1 specific data point per signal (price, role title, score, date, feature name)
- how_you_win: name our actual differentiator vs their actual weakness — never "we're better at X" without specifics
- proof_points: must be a complete sentence a rep can say out loud — include a specific number, feature name, or scenario
- deal_killers: be brutally honest about where they beat us — vague answers are useless in a real deal
- ideal_target_accounts: name the firmographic profile (size, industry, use case, stack) where we reliably win
- If self-intelligence is provided: recommended_action must name one of our confirmed differentiators or address one of our known vulnerabilities
- summary: open with their market posture, name the #1 threat to OUR pipeline specifically, close with our single best counter-move
- Every word earns its place. No padding. No hedging. No generic platitudes.`;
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
    maxTokens: 4096,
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
  const retryDelayMs = options.retryDelayMs ?? 5_000;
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
