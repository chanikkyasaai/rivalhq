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

const SYSTEM_PROMPT = `You are a senior competitive intelligence analyst with 20 years experience advising B2B SaaS companies. You give brutally honest, specific, actionable intelligence.
You never state the obvious. Every sentence must be directly useful to the decision-maker.
You understand that good competitive intelligence is about knowing what to DO, not just what IS.
Return only valid JSON. No markdown. No explanation outside the JSON.`;

function buildUserPrompt(
  intel: ExtractedIntelligence,
  company: UserCompany,
  knowledgeContext?: KnowledgeEntry[]
): string {
  // Inject self-intelligence block if available — makes every signal specific to actual gaps
  const selfIntelBlock =
    company.self_analysis
      ? `
[KNOWN SELF-INTELLIGENCE — use this to make every signal specific to our actual gaps, not generic advice]
Our genuine differentiators (confirmed by external data): ${company.self_analysis.key_differentiators.join("; ")}
Where we're vulnerable: ${company.self_analysis.market_vulnerabilities.join("; ")}
Hard to copy (our moats): ${company.self_analysis.competitive_moats.join("; ")}
How customers actually see us: "${company.self_analysis.customer_perception_summary}"

`
      : "";

  // Inject knowledge base context — titles only to stay token-efficient (bodies are for the UI)
  const kbBlock =
    knowledgeContext && knowledgeContext.length > 0
      ? `
[KNOWLEDGE BASE — what we already know about ${intel.competitor_name} from previous scans]
${knowledgeContext
  .map((e) => `• [${e.entry_type.toUpperCase()}] ${e.title}`)
  .join("\n")}
(Use this historical context to identify patterns and escalating trends — don't repeat these as new findings unless they've materially changed)

`
      : "";

  return `My company: ${company.name}
What we do: ${company.description}
Our target market: ${company.target_market}
Our stated strengths: ${company.key_strengths.join(", ")}
${selfIntelBlock}${kbBlock}

Competitor: ${intel.competitor_name} (${intel.base_url})

Raw intelligence gathered:

PRICING:
${intel.pricing ? JSON.stringify(intel.pricing, null, 2) : "Not available"}

HIRING (open roles):
${intel.jobs ? JSON.stringify(intel.jobs, null, 2) : "Not available"}

RECENT PRODUCT CHANGES:
${intel.changelog ? JSON.stringify(intel.changelog, null, 2) : "Not available"}

CUSTOMER REVIEWS:
${intel.reviews ? JSON.stringify(intel.reviews, null, 2) : "Not available"}

BLOG / CONTENT STRATEGY:
${intel.blog ? JSON.stringify(intel.blog, null, 2) : "Not available"}

NEWS & PRESS COVERAGE:
${intel.news ? JSON.stringify(intel.news, null, 2) : "Not available"}

COMMUNITY SENTIMENT (Reddit):
${intel.reddit ? JSON.stringify(intel.reddit, null, 2) : "Not available"}

PRODUCT HUNT PROFILE:
${intel.producthunt ? JSON.stringify(intel.producthunt, null, 2) : "Not available"}

FUNDING & INVESTORS (Crunchbase):
${intel.crunchbase ? JSON.stringify(intel.crunchbase, null, 2) : "Not available"}

LINKEDIN COMPANY ACTIVITY:
${intel.linkedin_company ? JSON.stringify(intel.linkedin_company, null, 2) : "Not available"}

---

Analyze this and return JSON with this exact structure:
{
  "signals": [
    {
      "type": "pricing_change|aggressive_hiring|product_acceleration|customer_dissatisfaction|market_expansion|enterprise_push|funding_signal|competitor_weakness|your_opportunity",
      "severity": "critical|high|medium|low",
      "title": "short sharp title",
      "description": "2-3 sentences. What is happening and why it matters. Be specific.",
      "evidence": ["specific data point 1", "specific data point 2"],
      "recommended_action": "One specific suggested next step MY company could consider. Frame as a suggestion, not a directive. Not generic advice.",
      "relevant_to_you": true|false
    }
  ],
  "battle_card": {
    "their_strengths": ["specific strength 1"],
    "their_weaknesses": ["specific weakness 1"],
    "how_you_win": ["specific advantage MY company has vs them"],
    "proof_points": ["what to say in a sales call when a prospect mentions them — usable verbatim"],
    "watch_out_for": ["specific threat to MY company from them"]
  },
  "summary": "2-3 sentence executive summary specific to my company's situation. No generic statements."
}

Rules:
- signals: 3-8 signals, sorted by severity descending
- relevant_to_you: true only if this signal directly affects MY company's strategy
- how_you_win: must reference MY company's specific strengths and market
- proof_points: must be usable verbatim in a sales conversation
- recommended_action: frame as suggestions/considerations — AI cannot guarantee outcomes
- If data is missing for a section, still analyze what you have — don't return nulls for everything
- funding data (Crunchbase) should inform funding_signal type signals
- Every word must earn its place. No padding.`;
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
): Promise<{
  signals: StrategicSignal[];
  battle_card: BattleCard;
  summary: string;
  ok: boolean;
  error?: string;
  attempts: number;
}> {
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
