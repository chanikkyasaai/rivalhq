// ─────────────────────────────────────────────────────────────
// RivalHQ — Signal Ranker
//
// Scores and ranks StrategicSignal[] by business impact.
// Surfaces the top N signals so the UI leads with what matters.
// Pure function — no I/O, no AI calls.
//
// Scoring model:
//   Base score from severity (critical=100, high=70, medium=40, low=15)
//   × relevance multiplier (relevant_to_you = 1.5×)
//   + type bonus (certain signal types carry more urgency)
//   + evidence quality bonus (more evidence = more confident)
// ─────────────────────────────────────────────────────────────

import type { StrategicSignal, SignalType } from "../types/index.js";

export interface RankedSignal extends StrategicSignal {
  rank_score: number;
  rank_position: number;
  is_top_signal: boolean;
}

// Urgency bonus by signal type — how much this type tends to
// require immediate business action
const TYPE_URGENCY: Record<SignalType, number> = {
  pricing_change:          20,
  aggressive_hiring:       15,
  product_acceleration:    12,
  enterprise_push:         18,
  funding_signal:          16,
  market_expansion:        14,
  customer_dissatisfaction: 10,
  your_opportunity:        12,
  competitor_weakness:      8,
  technology_bet:          10,
  channel_shift:           10,
  partnership_signal:      12,
  brand_repositioning:      8,
};

const SEVERITY_BASE: Record<string, number> = {
  critical: 100,
  high:      70,
  medium:    40,
  low:       15,
};

export function rankSignals(
  signals: StrategicSignal[],
  topN = 3
): RankedSignal[] {
  if (!signals || signals.length === 0) return [];

  const scored = signals.map(s => {
    const base = SEVERITY_BASE[s.severity] ?? 40;
    const relevance = s.relevant_to_you ? 1.5 : 1.0;
    const typeBonus = TYPE_URGENCY[s.type] ?? 8;
    const evidenceBonus = Math.min((s.evidence?.length ?? 0) * 3, 12);
    const actionBonus = s.recommended_action && s.recommended_action.length > 20 ? 5 : 0;

    const score = (base + typeBonus + evidenceBonus + actionBonus) * relevance;

    return { ...s, rank_score: Math.round(score), rank_position: 0, is_top_signal: false };
  });

  // Sort descending by score
  scored.sort((a, b) => b.rank_score - a.rank_score);

  // Assign rank positions and mark top N
  return scored.map((s, i) => ({
    ...s,
    rank_position: i + 1,
    is_top_signal: i < topN,
  }));
}

// Returns only the top N signals for compact display contexts
export function getTopSignals(
  signals: StrategicSignal[],
  n = 3
): RankedSignal[] {
  return rankSignals(signals, n).filter(s => s.is_top_signal);
}

// Returns a priority label for a ranked signal
export function getPriorityLabel(signal: RankedSignal): string {
  if (signal.rank_position === 1) return "TOP PRIORITY";
  if (signal.rank_position <= 3) return `PRIORITY ${signal.rank_position}`;
  return "";
}
