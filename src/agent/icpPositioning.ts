// ─────────────────────────────────────────────────────────────
// RivalHQ — ICP & Positioning Matrix
//
// Answers two questions no other CI tool answers:
//   1. WHERE do we win vs each competitor? (target accounts)
//   2. WHERE do we lose? (avoid, or improve)
//
// Produces a PositioningMatrix per competitor, stored on the
// CompetitorAnalysis result. Built from battle card data +
// signals + self-analysis — one Claude call per competitor.
//
// Called fire-and-forget in worker, same pattern as
// departmentBriefs. Zero blocking.
// ─────────────────────────────────────────────────────────────

import { z } from "zod";
import type { CompetitorAnalysis, UserCompany } from "../types/index.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";
import { logger } from "../utils/logger.js";

// ── Schema ─────────────────────────────────────────────────────

export interface WinCondition {
  segment: string;        // e.g. "10-50 seat startups on Stripe stack"
  reason: string;         // why we win here
  proof_point: string;    // one verbatim-usable sales line
  confidence: "high" | "medium" | "low";
}

export interface LossCondition {
  segment: string;        // e.g. "500+ seat enterprises requiring SSO"
  reason: string;         // why we lose here
  risk_level: "high" | "medium" | "low";
  mitigation: string;     // what to do about it
}

export interface PositioningMatrix {
  competitor_id: string;
  competitor_name: string;
  win_conditions: WinCondition[];
  loss_conditions: LossCondition[];
  positioning_summary: string;  // 2 sentences: where we win, where we avoid
  generated_at: string;
}

const WinConditionSchema = z.object({
  segment: z.string(),
  reason: z.string(),
  proof_point: z.string(),
  confidence: z.enum(["high", "medium", "low"]).catch("medium"),
});

const LossConditionSchema = z.object({
  segment: z.string(),
  reason: z.string(),
  risk_level: z.enum(["high", "medium", "low"]).catch("medium"),
  mitigation: z.string(),
});

const PositioningMatrixSchema = z.object({
  win_conditions: z.array(WinConditionSchema).min(0).default([]),
  loss_conditions: z.array(LossConditionSchema).min(0).default([]),
  positioning_summary: z.string(),
});

// ── Prompt ────────────────────────────────────────────────────

function buildPrompt(analysis: CompetitorAnalysis, company: UserCompany): string {
  const bc = analysis.battle_card;
  const selfBlock = company.self_analysis
    ? `OUR CONFIRMED DIFFERENTIATORS: ${company.self_analysis.key_differentiators.join("; ")}
OUR KNOWN VULNERABILITIES: ${company.self_analysis.market_vulnerabilities.join("; ")}
OUR STRUCTURAL MOATS: ${company.self_analysis.competitive_moats.join("; ")}
`
    : "";

  return `MY COMPANY: ${company.name}
${company.description}
Target market: ${company.target_market}
${selfBlock}
COMPETITOR: ${analysis.competitor_name} (${analysis.base_url})

BATTLE CARD DATA:
Their strengths: ${(bc?.their_strengths ?? []).join("; ")}
Their weaknesses: ${(bc?.their_weaknesses ?? []).join("; ")}
How we win: ${(bc?.how_you_win ?? []).join("; ")}
Deal killers (where they beat us): ${(bc?.deal_killers ?? []).join("; ")}
Ideal target accounts: ${(bc?.ideal_target_accounts ?? []).join("; ")}

TOP SIGNALS:
${analysis.signals.slice(0, 4).map(s => `[${s.severity.toUpperCase()}] ${s.type}: ${s.title} — ${s.description.slice(0, 150)}`).join("\n")}

EXECUTIVE SUMMARY: ${analysis.summary}

Based on this data, produce a competitive positioning matrix for ${analysis.competitor_name}. Return ONLY valid JSON:

{
  "win_conditions": [
    {
      "segment": "specific firmographic profile — company size, industry, tech stack, use case, or stage",
      "reason": "why we reliably win against ${analysis.competitor_name} in this segment — specific, not generic",
      "proof_point": "one sentence a rep can say out loud in a sales call — include specific feature, price, or metric",
      "confidence": "high|medium|low"
    }
  ],
  "loss_conditions": [
    {
      "segment": "specific profile where we lose — be brutally honest",
      "reason": "why we lose — name the specific capability gap or buying criterion we can't meet",
      "risk_level": "high|medium|low",
      "mitigation": "what our sales rep should do when they encounter this — retreat, compensate, or escalate"
    }
  ],
  "positioning_summary": "2 sentences: (1) The specific account profile where we consistently beat ${analysis.competitor_name}. (2) The account profile where we should avoid direct competition or invest in capability gaps."
}

Rules:
- 3-5 win conditions, 2-4 loss conditions
- Each segment must be SPECIFIC (not "SMB" — write "10-50 seat SaaS startups using Stripe + Notion stack")
- proof_point must be one complete sentence a rep could say verbatim
- mitigation must be a concrete action (e.g., "escalate to CEO deal" not "focus on strengths")
- No generic platitudes. Every word must be usable.
Return ONLY valid JSON. No markdown fences.`;
}

// ── Main export ───────────────────────────────────────────────

export async function generatePositioningMatrix(
  analysis: CompetitorAnalysis,
  company: UserCompany
): Promise<PositioningMatrix | null> {
  logger.info("Generating ICP positioning matrix", {
    competitorId: analysis.competitor_id,
    competitor: analysis.competitor_name,
  });

  try {
    const prompt = buildPrompt(analysis, company);
    const text = await callClaudeCompletion({
      system: "You are a go-to-market strategist specializing in competitive positioning. Return ONLY valid JSON. No markdown fences.",
      user: prompt,
      maxTokens: 2048,
      model: CLAUDE_BALANCED_MODEL,
      temperature: 0.2,
    });

    if (!text) return null;

    const cleaned = text.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
    const parsed = PositioningMatrixSchema.parse(JSON.parse(cleaned));

    return {
      competitor_id: analysis.competitor_id,
      competitor_name: analysis.competitor_name,
      win_conditions: parsed.win_conditions,
      loss_conditions: parsed.loss_conditions,
      positioning_summary: parsed.positioning_summary,
      generated_at: new Date().toISOString(),
    };
  } catch (err) {
    logger.warn("ICP positioning matrix generation failed", {
      competitor: analysis.competitor_name,
      error: String(err),
    });
    return null;
  }
}
