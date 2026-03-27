// ─────────────────────────────────────────────────────────────
// RivalHQ — Knowledge Base Extractor
//
// After each competitor scan completes, this module extracts
// 1-5 key learnings as durable narrative prose documents.
// These accumulate in the knowledge_entries table and are injected
// as compact context in future synthesis calls — giving Claude
// memory across scans.
//
// The key design principle: entries are narrative prose, not JSON.
// A human reading an entry 6 months later should immediately
// understand what happened and why it mattered.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type { CompetitorAnalysis, UserCompany, Competitor } from "../types/index.js";
import { logger } from "../utils/logger.js";
import { sleep } from "../utils/helpers.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";

const MODEL = CLAUDE_BALANCED_MODEL;

// ── Types ─────────────────────────────────────────────────────

export interface KBEntry {
  title: string;
  body: string;
  entry_type: "insight" | "pattern" | "opportunity" | "risk" | "deal_note";
  tags: string[];
}

// ── Zod schemas ───────────────────────────────────────────────

const KBEntrySchema = z.object({
  title: z.string().min(5).max(120),
  body: z.string().min(20).max(600),
  entry_type: z.enum(["insight", "pattern", "opportunity", "risk"]),
  tags: z.array(z.string().max(30)).max(5),
});

const KBOutputSchema = z.object({
  entries: z.array(KBEntrySchema).min(1).max(5),
});

// ── Prompts ───────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a competitive intelligence archivist. After each competitor scan, you extract the most significant learnings and write them as durable intelligence documents — narrative prose, not data dumps.

These documents accumulate over time and form a knowledge trail. Future analysts (and AI systems) will read them to understand this competitor's trajectory across months and years.

Writing rules:
- Write in past tense, declarative narrative prose (NOT bullet points, NOT JSON key-value pairs)
- Be specific: include numbers, product names, pricing figures, percentages when the data has them
- Make each entry standalone — someone reading it 6 months later should fully understand it without the raw scan
- title: short, searchable, states the finding (max 100 chars)
- body: 2-4 sentences of tight narrative. Every sentence earns its place. No generic filler.

entry_type meanings:
- insight: a notable observation about their strategy, product, or market position
- pattern: something recurring — a second pricing change, continued hiring in the same area, ongoing review decline
- opportunity: a confirmed gap or weakness that represents a concrete opening for us
- risk: a move, capability, or trajectory that poses a real threat to our position

tags: 1-3 lowercase keywords (e.g. "pricing", "enterprise", "hiring", "reviews", "product")

Return only valid JSON. No markdown. No explanation outside the JSON.`;

function buildExtractorPrompt(
  analysis: CompetitorAnalysis,
  competitor: Competitor,
  userCompany: UserCompany
): string {
  const topSignals = analysis.signals
    .slice(0, 5)
    .map((s) => `[${s.severity.toUpperCase()}] ${s.title}: ${s.description}`)
    .join("\n");

  const changeNote = analysis.change_report
    ? `Recent changes: ${analysis.change_report.headline} (change score: ${analysis.change_report.change_score}/100)`
    : "No change comparison available (first scan or no previous data).";

  const battleCard = [
    analysis.battle_card.their_strengths.length > 0
      ? `Strengths: ${analysis.battle_card.their_strengths.slice(0, 3).join("; ")}`
      : "",
    analysis.battle_card.their_weaknesses.length > 0
      ? `Weaknesses: ${analysis.battle_card.their_weaknesses.slice(0, 3).join("; ")}`
      : "",
    analysis.battle_card.watch_out_for.length > 0
      ? `Watch out for: ${analysis.battle_card.watch_out_for.slice(0, 2).join("; ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return `Competitor being analyzed: ${competitor.company_name} (${competitor.base_url})
Our company: ${userCompany.name} — ${userCompany.description}
Our target market: ${userCompany.target_market}

Top signals from this scan:
${topSignals || "No signals extracted (insufficient data)"}

${changeNote}

Battle card summary:
${battleCard || "Not available"}

Overall assessment: ${analysis.summary || "Not available"}

---

Extract 1-5 durable intelligence documents from this scan. Write in narrative prose.
Each entry captures a specific, lasting finding that would still be valuable to read 6 months from now.

Return JSON:
{
  "entries": [
    {
      "title": "Short descriptive title stating the finding",
      "body": "2-4 sentences of specific narrative. Reference actual data points, numbers, product names.",
      "entry_type": "insight|pattern|opportunity|risk",
      "tags": ["keyword1", "keyword2"]
    }
  ]
}

Focus on findings that are:
1. Specific — include concrete evidence, not vague impressions
2. Actionable — directly relevant to competing against ${competitor.company_name}
3. Durable — will still matter in 3-6 months

Skip trivial observations. Quality over quantity — 2 excellent entries beat 5 generic ones.`;
}

// ── Anthropic call ────────────────────────────────────────────

async function callClaude(userPrompt: string): Promise<string | null> {
  return callClaudeCompletion({
    system: SYSTEM_PROMPT,
    user: userPrompt,
    maxTokens: 2000,
    model: MODEL,
    temperature: 0.2,
  });
}

// ── Main export ───────────────────────────────────────────────

export async function extractKnowledgeEntries(
  analysis: CompetitorAnalysis,
  competitor: Competitor,
  userCompany: UserCompany,
  options: { maxAttempts?: number; retryDelayMs?: number } = {}
): Promise<KBEntry[] | null> {
  const maxAttempts = options.maxAttempts ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 10_000;
  const userPrompt = buildExtractorPrompt(analysis, competitor, userCompany);

  async function attempt(): Promise<KBEntry[] | null> {
    try {
      const text = await callClaude(userPrompt);
      if (!text) return null;
      const cleaned = text
        .replace(/^```(?:json)?\n?/m, "")
        .replace(/\n?```$/m, "")
        .trim();
      const parsed = JSON.parse(cleaned) as unknown;
      const output = KBOutputSchema.parse(parsed);
      return output.entries as KBEntry[];
    } catch (err) {
      logger.warn("Knowledge extraction attempt failed", { error: String(err) });
      return null;
    }
  }

  for (let n = 1; n <= maxAttempts; n++) {
    const entries = await attempt();
    if (entries) {
      logger.info("Knowledge entries extracted", {
        competitorId: competitor.id,
        count: entries.length,
        types: entries.map((e) => e.entry_type),
      });
      return entries;
    }
    if (n < maxAttempts) await sleep(retryDelayMs);
  }

  logger.error("Knowledge extraction failed after all attempts", {
    competitorId: competitor.id,
    maxAttempts,
  });
  return null;
}
