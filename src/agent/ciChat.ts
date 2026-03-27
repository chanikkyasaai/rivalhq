// ─────────────────────────────────────────────────────────────
// RivalHQ — "Ask Your CI" Chat Engine
//
// RAG-style chat over the org's accumulated competitive intelligence.
// Answers are grounded exclusively in YOUR data — scan results,
// knowledge entries, change reports, self-analysis — not in generic
// LLM training data. If the answer isn't in the data, it says so.
//
// This is the feature that differentiates from Perplexity/Claude:
// those tools answer from stale training data with no org context.
// This answers from 6 months of YOUR competitive monitoring.
// ─────────────────────────────────────────────────────────────

import type {
  CompetitorAnalysis,
  KnowledgeEntry,
  Competitor,
  UserCompany,
} from "../types/index.js";
import { callClaudeCompletion, CLAUDE_BALANCED_MODEL } from "./anthropic.js";
import { logger } from "../utils/logger.js";

const SYSTEM_PROMPT = `You are RivalHQ's competitive intelligence assistant. You answer questions about competitors using ONLY the intelligence data provided below — scan results, knowledge entries, change reports, and market analysis.

Rules:
- Ground every answer in specific data from the context. Quote evidence directly.
- If the data does not contain the answer, say: "I don't have data on that yet — run a scan to find out."
- Never make up or infer information not present in the data.
- Be direct and specific. Sales reps need verbatim-usable answers, not hedged summaries.
- Format your response in clear sections when answering multi-part questions.
- When relevant, suggest what to say in a sales call or how to use the intelligence tactically.`;

interface ChatContext {
  competitors: Array<{
    competitor: Competitor;
    latestAnalysis: CompetitorAnalysis | null;
    knowledgeEntries: KnowledgeEntry[];
  }>;
  userCompany: UserCompany;
  focusCompetitorId?: string | undefined;
}

export interface CIChatResponse {
  answer: string;
  sources: string[];  // competitor names + scan dates used
  ok: boolean;
  error?: string;
}

function buildContext(ctx: ChatContext, question: string): string {
  const { competitors, userCompany, focusCompetitorId } = ctx;

  // Filter to focused competitor if specified, otherwise all
  const relevantCompetitors = focusCompetitorId
    ? competitors.filter(c => c.competitor.id === focusCompetitorId)
    : competitors;

  const selfBlock = userCompany.self_analysis ? `
MY COMPANY — ${userCompany.name}
Description: ${userCompany.description}
Target market: ${userCompany.target_market}
Key strengths: ${userCompany.key_strengths.join(", ")}
Confirmed differentiators: ${userCompany.self_analysis.key_differentiators.join("; ")}
Known vulnerabilities: ${userCompany.self_analysis.market_vulnerabilities.join("; ")}
Structural moats: ${userCompany.self_analysis.competitive_moats.join("; ")}
Customer perception: "${userCompany.self_analysis.customer_perception_summary}"
` : `
MY COMPANY — ${userCompany.name}
Description: ${userCompany.description}
Target market: ${userCompany.target_market}
Key strengths: ${userCompany.key_strengths.join(", ")}
`;

  const competitorBlocks = relevantCompetitors.map(({ competitor, latestAnalysis, knowledgeEntries }) => {
    if (!latestAnalysis) {
      return `\n--- COMPETITOR: ${competitor.company_name} (${competitor.base_url}) ---\nNo scan data available yet.\n`;
    }

    const signalsBlock = latestAnalysis.signals.length > 0
      ? latestAnalysis.signals.map(s =>
          `  [${s.severity.toUpperCase()}] ${s.type}: ${s.title}\n  ${s.description}\n  Evidence: ${s.evidence.join("; ")}`
        ).join("\n")
      : "  No signals recorded.";

    const battleCard = latestAnalysis.battle_card;

    const knowledgeBlock = knowledgeEntries.length > 0
      ? knowledgeEntries.map(e =>
          `  [${e.entry_type.toUpperCase()} — ${e.created_at.slice(0, 10)}] ${e.title}\n  ${e.body}`
        ).join("\n")
      : "  No knowledge entries yet.";

    const changeBlock = latestAnalysis.change_report
      ? `  Change score: ${latestAnalysis.change_report.change_score}/100\n  Headline: ${latestAnalysis.change_report.headline}\n  Significant: ${latestAnalysis.change_report.has_significant_changes ? "yes" : "no"}`
      : "  No change data.";

    return `
--- COMPETITOR: ${competitor.company_name} (${competitor.base_url}) ---
Summary: ${latestAnalysis.summary}

STRATEGIC SIGNALS:
${signalsBlock}

BATTLE CARD:
  Their strengths: ${battleCard.their_strengths.join("; ")}
  Their weaknesses: ${battleCard.their_weaknesses.join("; ")}
  How you win: ${battleCard.how_you_win.join("; ")}
  Proof points: ${battleCard.proof_points.join("; ")}
  Watch out for: ${battleCard.watch_out_for.join("; ")}
  Deal killers: ${(battleCard.deal_killers ?? []).join("; ")}
  Ideal target accounts: ${(battleCard.ideal_target_accounts ?? []).join("; ")}

RECENT CHANGES:
${changeBlock}

KNOWLEDGE TRAIL (accumulated insights):
${knowledgeBlock}
`;
  }).join("\n");

  return `${selfBlock}
QUESTION: ${question}

AVAILABLE INTELLIGENCE DATA:
${competitorBlocks}

Answer the question using only the data above. Be specific, cite evidence, and make your answer immediately actionable.`;
}

export async function answerCIQuestion(
  question: string,
  ctx: ChatContext
): Promise<CIChatResponse> {
  const userPrompt = buildContext(ctx, question);

  // Identify which competitors' data was used
  const sources = ctx.competitors
    .filter(c => c.latestAnalysis !== null)
    .map(c => `${c.competitor.company_name}`);

  try {
    const answer = await callClaudeCompletion({
      system: SYSTEM_PROMPT,
      user: userPrompt,
      maxTokens: 1024,
      model: CLAUDE_BALANCED_MODEL,
      temperature: 0.1,  // low temp for grounded factual answers
    });

    if (!answer) {
      return { answer: "No response from AI. Please try again.", sources, ok: false };
    }

    return { answer, sources, ok: true };
  } catch (err) {
    logger.error("CI chat failed", { error: String(err) });
    return {
      answer: "Unable to answer right now. Please try again in a moment.",
      sources,
      ok: false,
      error: String(err),
    };
  }
}
