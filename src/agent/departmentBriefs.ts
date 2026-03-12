// ─────────────────────────────────────────────────────────────
// RivalHQ — Department-Specific Intelligence Briefs
//
// Single Claude call that takes the synthesized competitor analysis
// and reframes it for 5 internal audiences simultaneously:
// Sales, Product, Marketing, Leadership, Customer Success.
//
// Input:  CompetitorAnalysis (synthesized) + UserCompany profile
// Output: DepartmentBriefs (or null on full failure)
// No side effects. Caller saves the result.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type {
  CompetitorAnalysis,
  UserCompany,
  DepartmentBriefs,
  DepartmentRole,
} from "../types/index.js";
import { logger } from "../utils/logger.js";
import { sleep } from "../utils/helpers.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Zod output schema ─────────────────────────────────────────

const BriefSchema = z.object({
  role: z.enum([
    "sales",
    "product",
    "marketing",
    "leadership",
    "customer_success",
  ]),
  headline: z.string(),
  key_points: z.array(z.string()).min(3).max(5),
  talking_points: z.array(z.string()).min(2).max(3),
  watch_out_for: z.array(z.string()).min(1).max(2),
});

const DepartmentBriefsOutputSchema = z.object({
  sales: BriefSchema,
  product: BriefSchema,
  marketing: BriefSchema,
  leadership: BriefSchema,
  customer_success: BriefSchema,
});

// ── Prompt builders ───────────────────────────────────────────

const SYSTEM_PROMPT = `You are a senior competitive intelligence analyst who specializes in translating raw competitor data into role-specific intelligence packages. Different teams need completely different things from the same competitive data.

Your job: take one set of competitive intelligence and reframe it into 5 audience-specific briefs — each using language, framing, and priorities relevant to that team's job.

Rules:
- Sales key_points: tactical, deal-level insights — objection handlers, pricing comparisons, "why us over them" ammunition
- Sales talking_points: sentences usable verbatim in a prospect conversation or demo
- Product key_points: feature gaps, velocity signals, what their customers want that we could build
- Product talking_points: usable in sprint planning or roadmap discussions
- Marketing key_points: messaging counter-plays, positioning gaps, content opportunities
- Marketing talking_points: usable in campaign briefs or positioning documents
- Leadership key_points: strategic picture — threat level, financial signals, market moves
- Leadership talking_points: usable in board meeting, investor call, or all-hands
- Customer Success key_points: their customers' pain points = our retention + win-back material
- Customer Success talking_points: usable verbatim in a customer retention or win-back call
- watch_out_for: risks specific to THAT team's exposure, not generic observations
- Every insight must be specific to the competitor data provided — no generic platitudes
- Reference specific data points (pricing numbers, hiring numbers, review scores) when available

Return only valid JSON. No markdown. No explanation outside the JSON.`;

function buildUserPrompt(
  analysis: CompetitorAnalysis,
  company: UserCompany
): string {
  const signalLines = analysis.signals
    .slice(0, 6)
    .map((s) => `  [${s.severity.toUpperCase()}] ${s.title} — ${s.description}`)
    .join("\n");

  const bc_raw = analysis.battle_card ?? {
    their_strengths: [] as string[],
    their_weaknesses: [] as string[],
    how_you_win: [] as string[],
    watch_out_for: [] as string[],
    proof_points: [] as string[],
  };
  const bc = [
    bc_raw.their_strengths.length > 0
      ? `Their strengths: ${bc_raw.their_strengths.slice(0, 3).join("; ")}`
      : "",
    bc_raw.their_weaknesses.length > 0
      ? `Their weaknesses: ${bc_raw.their_weaknesses.slice(0, 3).join("; ")}`
      : "",
    bc_raw.how_you_win.length > 0
      ? `How we win: ${bc_raw.how_you_win.slice(0, 3).join("; ")}`
      : "",
    bc_raw.watch_out_for.length > 0
      ? `Watch out for: ${bc_raw.watch_out_for.slice(0, 2).join("; ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const changeNote = analysis.change_report
    ? `Recent changes: ${analysis.change_report.headline} (change score: ${analysis.change_report.change_score}/100)`
    : "Recent changes: No change data yet";

  return `My company: ${company.name} — ${company.description}
Target market: ${company.target_market}
Our strengths: ${company.key_strengths.join(", ")}

Competitor: ${analysis.competitor_name} (${analysis.base_url})

Intelligence summary:
Signals:
${signalLines || "  No signals extracted"}

Battle card:
${bc}

Summary: ${analysis.summary || "Not available"}
${changeNote}

---

Generate 5 department-specific intelligence briefs. Each brief should use language and priorities that resonate with that team specifically.

Return JSON with this exact structure:
{
  "sales": {
    "role": "sales",
    "headline": "What Sales needs to know about ${analysis.competitor_name} right now",
    "key_points": ["3-5 tactical bullets specific to sales conversations"],
    "talking_points": ["2-3 sentences usable verbatim with a prospect"],
    "watch_out_for": ["1-2 risks when competing against them in deals"]
  },
  "product": {
    "role": "product",
    "headline": "...",
    "key_points": ["feature gaps, build signals, roadmap implications"],
    "talking_points": ["usable in sprint planning or roadmap discussions"],
    "watch_out_for": ["risks of falling behind or building the wrong thing"]
  },
  "marketing": {
    "role": "marketing",
    "headline": "...",
    "key_points": ["positioning counter-plays, messaging gaps, content opportunities"],
    "talking_points": ["usable in campaign briefs or positioning documents"],
    "watch_out_for": ["messaging traps or positioning risks"]
  },
  "leadership": {
    "role": "leadership",
    "headline": "...",
    "key_points": ["strategic picture — threat level, financial signals, market moves"],
    "talking_points": ["usable in board meeting, investor call, or all-hands"],
    "watch_out_for": ["strategic risks that need executive attention"]
  },
  "customer_success": {
    "role": "customer_success",
    "headline": "...",
    "key_points": ["their customer pain points = our retention and win-back opportunities"],
    "talking_points": ["usable verbatim in a customer retention or win-back call"],
    "watch_out_for": ["risks of losing customers to this competitor"]
  }
}`;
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

export async function generateDepartmentBriefs(
  analysis: CompetitorAnalysis,
  userCompany: UserCompany
): Promise<DepartmentBriefs | null> {
  const userPrompt = buildUserPrompt(analysis, userCompany);
  const maxAttempts = 2;

  async function attempt(): Promise<DepartmentBriefs | null> {
    try {
      const text = await callClaude(userPrompt);
      if (!text) return null;
      const cleaned = text
        .replace(/^```(?:json)?\n?/m, "")
        .replace(/\n?```$/m, "")
        .trim();
      const parsed = JSON.parse(cleaned) as unknown;
      const output = DepartmentBriefsOutputSchema.parse(parsed);

      return {
        sales: { ...output.sales, role: "sales" as DepartmentRole },
        product: { ...output.product, role: "product" as DepartmentRole },
        marketing: {
          ...output.marketing,
          role: "marketing" as DepartmentRole,
        },
        leadership: {
          ...output.leadership,
          role: "leadership" as DepartmentRole,
        },
        customer_success: {
          ...output.customer_success,
          role: "customer_success" as DepartmentRole,
        },
        generated_at: new Date().toISOString(),
      };
    } catch (err) {
      logger.warn("Department briefs attempt failed", { error: String(err) });
      return null;
    }
  }

  for (let n = 1; n <= maxAttempts; n++) {
    const output = await attempt();
    if (output) return output;
    if (n < maxAttempts) await sleep(10_000);
  }

  logger.error("Department briefs generation failed after all attempts");
  return null;
}
