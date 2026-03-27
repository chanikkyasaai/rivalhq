// ─────────────────────────────────────────────────────────────
// RivalHQ — Win/Loss Synthesis
//
// Sales reps paste raw call notes, deal notes, or loss emails.
// Claude extracts competitive intelligence signals and adds them
// to the knowledge base as "deal_note" entries.
//
// This closes the loop: field intelligence from deals enriches
// the same knowledge base that synthesis reads from.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";
import { logger } from "../utils/logger.js";

// ── Schema ─────────────────────────────────────────────────────

export interface WinLossSignal {
  competitor_name: string;
  outcome: "won" | "lost" | "neutral";
  reason: string;                  // the core reason for win/loss
  competitor_strengths_cited: string[];  // what the prospect said about the competitor
  competitor_weaknesses_cited: string[]; // what the prospect complained about
  our_strengths_cited: string[];        // what the prospect liked about us
  our_weaknesses_cited: string[];       // what the prospect said we lacked
  key_quote: string;               // the most useful verbatim quote from the notes
  intelligence_tags: string[];     // e.g. ["pricing", "support", "enterprise"]
}

export interface WinLossAnalysis {
  signals: WinLossSignal[];
  summary: string;           // 2 sentences: what happened + what to change
  knowledge_entries: Array<{
    title: string;
    body: string;
    entry_type: "deal_note";
    tags: string[];
    competitor_name: string;
  }>;
}

const WinLossSignalSchema = z.object({
  competitor_name: z.string().default("Unknown"),
  outcome: z.enum(["won", "lost", "neutral"]).catch("neutral"),
  reason: z.string(),
  competitor_strengths_cited: z.array(z.string()).default([]),
  competitor_weaknesses_cited: z.array(z.string()).default([]),
  our_strengths_cited: z.array(z.string()).default([]),
  our_weaknesses_cited: z.array(z.string()).default([]),
  key_quote: z.string().default(""),
  intelligence_tags: z.array(z.string()).default([]),
});

const WinLossAnalysisSchema = z.object({
  signals: z.array(WinLossSignalSchema).min(0).default([]),
  summary: z.string(),
  knowledge_entries: z.array(z.object({
    title: z.string(),
    body: z.string(),
    entry_type: z.literal("deal_note"),
    tags: z.array(z.string()).default([]),
    competitor_name: z.string().default(""),
  })).min(0).default([]),
});

// ── Main export ───────────────────────────────────────────────

export async function analyzeWinLoss(
  notes: string,
  companyName: string,
  competitorNames: string[]
): Promise<WinLossAnalysis | null> {
  const competitorContext = competitorNames.length > 0
    ? `Known competitors in our landscape: ${competitorNames.join(", ")}.`
    : "";

  const prompt = `MY COMPANY: ${companyName}
${competitorContext}

DEAL NOTES / CALL TRANSCRIPT:
${notes.slice(0, 4000)}

---

Extract competitive intelligence from these deal notes. Return ONLY valid JSON:

{
  "signals": [
    {
      "competitor_name": "exact competitor name mentioned, or 'Unknown'",
      "outcome": "won|lost|neutral",
      "reason": "the core reason we won or lost — be specific, not generic",
      "competitor_strengths_cited": ["what prospect said positively about the competitor"],
      "competitor_weaknesses_cited": ["what prospect complained about the competitor"],
      "our_strengths_cited": ["what prospect valued about us"],
      "our_weaknesses_cited": ["what prospect said we lacked or they needed that we couldn't provide"],
      "key_quote": "the single most useful verbatim quote from the prospect",
      "intelligence_tags": ["pricing", "support", "enterprise", "integrations", etc.]
    }
  ],
  "summary": "2 sentences: (1) What happened in this deal and the key competitive dynamic. (2) One specific product, pricing, or process change that could flip similar deals.",
  "knowledge_entries": [
    {
      "title": "8-word summary usable as a knowledge base entry title",
      "body": "3-4 sentences with the actionable intelligence from this deal for future reps. Include what to say and what to avoid.",
      "entry_type": "deal_note",
      "tags": ["win" or "loss", competitor name, relevant feature or topic],
      "competitor_name": "which competitor this is about"
    }
  ]
}

Rules:
- Extract 1 signal per competitive dynamic mentioned
- key_quote must be a direct quote or close paraphrase from the notes, not a summary
- knowledge_entries: one per meaningful CI insight, max 3
- If no competitor is mentioned, use outcome: "neutral" and competitor_name: "Unknown"
- Return ONLY valid JSON. No markdown fences.`;

  try {
    const text = await callClaudeCompletion({
      system: "You are a competitive intelligence analyst. Extract CI signals from sales call notes. Return ONLY valid JSON.",
      user: prompt,
      maxTokens: 2048,
      model: CLAUDE_BALANCED_MODEL,
      temperature: 0.2,
    });

    if (!text) return null;

    const cleaned = text.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
    const parsed = WinLossAnalysisSchema.parse(JSON.parse(cleaned));
    return parsed as WinLossAnalysis;
  } catch (err) {
    logger.warn("Win/loss synthesis failed", { error: String(err) });
    return null;
  }
}
