// ─────────────────────────────────────────────────────────────
// RivalHQ — Market (Cross-Competitor) Synthesis
//
// Single Claude call that looks ACROSS all competitor analyses
// simultaneously and returns market-level patterns:
// pricing trends, product convergence, shared weaknesses,
// threat ranking, and the single best opportunity.
//
// Input:  2+ CompetitorAnalysis objects + UserCompany profile
// Output: MarketAnalysis (or null on full failure)
// No side effects. Caller saves the result.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type {
  CompetitorAnalysis,
  UserCompany,
  MarketAnalysis,
  MarketPosition,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { sleep } from "../utils/helpers.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Zod output schema ─────────────────────────────────────────

const MarketSignalSchema = z.object({
  type: z.enum([
    "pricing_trend",
    "product_convergence",
    "shared_weakness",
    "hiring_surge",
    "market_shift",
  ]),
  severity: z.enum(["critical", "high", "medium", "low"]),
  title: z.string(),
  description: z.string(),
  competitors_involved: z.array(z.string()).min(1),
});

const MarketThreatSchema = z.object({
  competitor_id: z.string(),
  competitor_name: z.string(),
  threat_level: z.enum(["critical", "high", "medium", "low"]),
  reason: z.string(),
});

const MarketAnalysisOutputSchema = z.object({
  market_signals: z.array(MarketSignalSchema).min(1).max(6),
  consensus_weaknesses: z.array(z.string()).min(1).max(6),
  product_convergence: z.array(z.string()).min(1).max(6),
  threat_ranking: z.array(MarketThreatSchema).min(1),
  your_best_opportunity: z.string(),
  overall_narrative: z.string(),
  market_position: z.enum(["leading", "competitive", "at_risk", "unknown"]),
});

type MarketAnalysisOutput = z.infer<typeof MarketAnalysisOutputSchema>;

// ── Prompt builders ───────────────────────────────────────────

const SYSTEM_PROMPT = `You are a senior competitive intelligence analyst with 20 years experience advising B2B SaaS companies. You give brutally honest, specific, actionable intelligence.
You are analyzing MULTIPLE competitors simultaneously to find market-level patterns — not per-competitor observations.
A market signal is only valid if it involves 2 or more competitors. Single-competitor observations belong in per-competitor analysis, not here.
Return only valid JSON. No markdown. No explanation outside the JSON.`;

function buildUserPrompt(
  analyses: CompetitorAnalysis[],
  company: UserCompany
): string {
  const competitorBlocks = analyses
    .map((a, i) => {
      const signalLines = a.signals
        .slice(0, 5)
        .map((s) => `  [${s.severity.toUpperCase()}] ${s.title} — ${s.description}`)
        .join("\n");

      const changeNote = a.change_report
        ? `Recent changes: ${a.change_report.headline}`
        : "Recent changes: No change data yet";

      return `COMPETITOR ${i + 1}: ${a.competitor_name} (${a.base_url})
Top signals:
${signalLines || "  No signals extracted"}
Summary: ${a.summary || "Not available"}
${changeNote}`;
    })
    .join("\n\n");

  return `My company: ${company.name}
What we do: ${company.description}
Our target market: ${company.target_market}
Our strengths: ${company.key_strengths.join(", ")}

I have competitive intelligence on ${analyses.length} competitors. Analyze ACROSS all of them to identify market-wide patterns.

${competitorBlocks}

---

Return JSON with this exact structure:
{
  "market_signals": [
    {
      "type": "pricing_trend|product_convergence|shared_weakness|hiring_surge|market_shift",
      "severity": "critical|high|medium|low",
      "title": "short pattern title",
      "description": "2-3 sentences. What pattern is visible across multiple competitors and why it matters to my company.",
      "competitors_involved": ["Competitor A", "Competitor B"]
    }
  ],
  "consensus_weaknesses": [
    "Specific weakness shared by multiple competitors that customers complain about — this is an opening for my company"
  ],
  "product_convergence": [
    "Feature or capability that multiple competitors are building or have built — becoming table stakes"
  ],
  "threat_ranking": [
    {
      "competitor_id": "exact competitor_id from the data",
      "competitor_name": "name",
      "threat_level": "critical|high|medium|low",
      "reason": "One specific reason this competitor threatens my company specifically"
    }
  ],
  "your_best_opportunity": "One sentence. The single most actionable gap my company could exploit given what we know about all these competitors. Reference my company's specific strengths.",
  "overall_narrative": "2-3 sentence market overview from my company's perspective. Specific, not generic.",
  "market_position": "leading|competitive|at_risk|unknown"
}

Rules:
- market_signals: 2-5, only cross-competitor patterns (involving 2+ competitors). No single-competitor observations.
- consensus_weaknesses: 2-4 weaknesses visible across multiple competitors
- product_convergence: 2-4 features/capabilities becoming industry standard
- threat_ranking: ALL ${analyses.length} competitors must appear, ordered highest threat first
- your_best_opportunity: ONE sentence, specific to my company's strengths and market
- market_position: based on the full competitive picture, not just signal counts
- Every insight must reference specific evidence from the competitor data above`;
}

// ── Anthropic fetch ───────────────────────────────────────────

async function callClaude(userPrompt: string): Promise<string | null> {
  return callClaudeCompletion({
    system: SYSTEM_PROMPT,
    user: userPrompt,
    maxTokens: 3000,
    model: MODEL,
    temperature: 0.2,
  });
}

// ── Main export ───────────────────────────────────────────────

export async function synthesizeMarket(
  analyses: CompetitorAnalysis[],
  userCompany: UserCompany
): Promise<MarketAnalysis | null> {
  const userPrompt = buildUserPrompt(analyses, userCompany);
  const maxAttempts = 2;

  async function attempt(): Promise<MarketAnalysisOutput | null> {
    try {
      const text = await callClaude(userPrompt);
      if (!text) return null;
      const cleaned = text.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
      const parsed = JSON.parse(cleaned) as unknown;
      return MarketAnalysisOutputSchema.parse(parsed);
    } catch (err) {
      logger.warn("Market synthesis attempt failed", { error: String(err) });
      return null;
    }
  }

  for (let n = 1; n <= maxAttempts; n++) {
    const output = await attempt();
    if (output) {
      // Build the full MarketAnalysis — competitor_ids from analyses by name lookup
      const nameToId = new Map(analyses.map((a) => [a.competitor_name, a.competitor_id]));

      const threat_ranking = output.threat_ranking.map((t) => ({
        competitor_id: nameToId.get(t.competitor_name) ?? t.competitor_id,
        competitor_name: t.competitor_name,
        threat_level: t.threat_level,
        reason: t.reason,
      }));

      return {
        market_signals: output.market_signals,
        consensus_weaknesses: output.consensus_weaknesses,
        product_convergence: output.product_convergence,
        threat_ranking,
        your_best_opportunity: output.your_best_opportunity,
        overall_narrative: output.overall_narrative,
        market_position: output.market_position as MarketPosition,
        generated_at: new Date().toISOString(),
        competitor_count: analyses.length,
      };
    }
    if (n < maxAttempts) await sleep(10_000);
  }

  logger.error("Market synthesis failed after all attempts");
  return null;
}
