// ─────────────────────────────────────────────────────────────
// RivalHQ — Trend Analyzer
//
// Compares current scan results against previous scans to detect
// patterns that only emerge over time. A single pricing change
// is noise. The same pricing page changing 3× in 90 days is a
// critical pattern that requires a board-level response.
//
// Called in the worker after synthesis, before result storage.
// Produces TrendSignal[] stored on CompetitorAnalysis.
// ─────────────────────────────────────────────────────────────

import type { CompetitorAnalysis, StrategicSignal } from "../types/index.js";
import { logger } from "../utils/logger.js";

export interface TrendSignal {
  type:
    | "pricing_pattern"
    | "hiring_acceleration"
    | "sentiment_decline"
    | "product_velocity_change"
    | "messaging_pivot"
    | "signal_escalation";
  title: string;
  description: string;
  evidence: string[];         // what data points confirm the pattern
  scan_count: number;         // how many scans show this
  confidence: "high" | "medium" | "low";
  severity: "critical" | "high" | "medium" | "low";
}

export function analyzeTrends(
  current: CompetitorAnalysis,
  previousScans: CompetitorAnalysis[]
): TrendSignal[] {
  if (previousScans.length === 0) return [];

  const trends: TrendSignal[] = [];

  // ── 1. Pricing Pattern ────────────────────────────────────────
  // Detect repeated pricing changes across scans
  const pricingChangeScanCount = previousScans.filter(prev =>
    prev.change_report?.pricing_changes && prev.change_report.pricing_changes.length > 0
  ).length;

  if (pricingChangeScanCount >= 2) {
    trends.push({
      type: "pricing_pattern",
      title: `Pricing changed ${pricingChangeScanCount + 1}× in the last ${previousScans.length + 1} scans`,
      description: `${current.competitor_name} has modified their pricing in ${pricingChangeScanCount} of the last ${previousScans.length} scans. Repeated pricing changes signal either a GTM strategy test or competitive response pressure. Watch for a major pricing restructure.`,
      evidence: previousScans
        .filter(p => p.change_report?.pricing_changes?.length)
        .map(p => `Scan detected: ${p.change_report!.pricing_changes.map(c => c.type).join(", ")}`),
      scan_count: pricingChangeScanCount + 1,
      confidence: pricingChangeScanCount >= 3 ? "high" : "medium",
      severity: pricingChangeScanCount >= 3 ? "critical" : "high",
    });
  }

  // ── 2. Hiring Acceleration ───────────────────────────────────
  // Detect consistent hiring growth across scans
  const hiringDeltas = previousScans
    .map(p => p.change_report?.hiring_delta ?? 0)
    .filter(d => d > 0);

  if (hiringDeltas.length >= 2) {
    const totalNewRoles = hiringDeltas.reduce((a, b) => a + b, 0);
    trends.push({
      type: "hiring_acceleration",
      title: `Sustained hiring acceleration: +${totalNewRoles} roles over ${hiringDeltas.length} scans`,
      description: `${current.competitor_name} has consistently added headcount across the last ${hiringDeltas.length} scan cycles. This sustained hiring pattern signals an active investment phase, not a one-off hire. Expect product or market expansion within 2-3 quarters.`,
      evidence: hiringDeltas.map((d, i) => `Scan ${i + 1}: +${d} roles`),
      scan_count: hiringDeltas.length,
      confidence: hiringDeltas.length >= 3 ? "high" : "medium",
      severity: totalNewRoles > 20 ? "high" : "medium",
    });
  }

  // ── 3. Review Sentiment Decline ──────────────────────────────
  // Detect declining customer satisfaction trend
  const sentimentDeltas = previousScans
    .map(p => p.change_report?.review_score_delta ?? null)
    .filter((d): d is number => d !== null && d < 0);

  if (sentimentDeltas.length >= 2) {
    const totalDecline = sentimentDeltas.reduce((a, b) => a + b, 0);
    trends.push({
      type: "sentiment_decline",
      title: `Customer satisfaction declining: ${totalDecline.toFixed(1)} pts over ${sentimentDeltas.length} scans`,
      description: `${current.competitor_name}'s review scores have dropped in ${sentimentDeltas.length} consecutive scan cycles. Sustained sentiment decline creates a window to target dissatisfied customers with direct competitive outreach. This is an active opportunity.`,
      evidence: sentimentDeltas.map((d, i) => `Scan ${i + 1}: ${d.toFixed(1)} pts`),
      scan_count: sentimentDeltas.length,
      confidence: sentimentDeltas.length >= 3 ? "high" : "medium",
      severity: Math.abs(totalDecline) > 0.5 ? "high" : "medium",
    });
  }

  // ── 4. Signal Escalation ─────────────────────────────────────
  // Detect the same signal type appearing across multiple scans (escalating concern)
  const currentSignalTypes = new Set(current.signals.map(s => s.type));
  const signalTypeHistory: Record<string, number> = {};

  for (const prev of previousScans) {
    for (const sig of prev.signals) {
      if (currentSignalTypes.has(sig.type)) {
        signalTypeHistory[sig.type] = (signalTypeHistory[sig.type] ?? 0) + 1;
      }
    }
  }

  for (const [sigType, count] of Object.entries(signalTypeHistory)) {
    if (count >= 2) {
      const currentSig = current.signals.find(s => s.type === sigType);
      if (currentSig) {
        const alreadyHasTrend = trends.some(t => t.type === "signal_escalation" && t.title.includes(sigType));
        if (!alreadyHasTrend) {
          trends.push({
            type: "signal_escalation",
            title: `Recurring ${formatSignalType(sigType)}: ${count + 1} scans showing this signal`,
            description: `The "${formatSignalType(sigType)}" signal has appeared in ${count + 1} consecutive scan cycles for ${current.competitor_name}. This is no longer a one-time observation — it is an established strategic direction. Treat with elevated priority.`,
            evidence: [`Current: "${currentSig.title}"`, `Also flagged in ${count} previous scan(s)`],
            scan_count: count + 1,
            confidence: count >= 3 ? "high" : "medium",
            severity: currentSig.severity === "critical" || currentSig.severity === "high" ? "critical" : "high",
          });
        }
      }
    }
  }

  // ── 5. Product Velocity Change ───────────────────────────────
  // Detect sudden acceleration or deceleration in product releases
  const prevProductSignals = previousScans
    .flatMap(p => p.signals.filter(s => s.type === "product_acceleration"));
  const currProductSignals = current.signals.filter(s => s.type === "product_acceleration");

  if (currProductSignals.length > 0 && prevProductSignals.length === 0 && previousScans.length >= 2) {
    trends.push({
      type: "product_velocity_change",
      title: `Product acceleration detected — first time in ${previousScans.length} scans`,
      description: `${current.competitor_name} shows a product acceleration signal for the first time after ${previousScans.length} stable scans. This sudden velocity increase may indicate a new product team, recent funding deployment, or response to competitive pressure.`,
      evidence: currProductSignals.map(s => s.title),
      scan_count: 1,
      confidence: "medium",
      severity: "high",
    });
  }

  logger.info("Trend analysis complete", {
    competitor: current.competitor_name,
    trendCount: trends.length,
    previousScanCount: previousScans.length,
  });

  return trends;
}

function formatSignalType(type: string): string {
  return type.replace(/_/g, " ");
}

// ── Helper: extract CompetitorAnalysis from scan results ──────

export function extractAnalysisFromScans(
  scans: Array<{ result: CompetitorAnalysis | null | undefined }>
): CompetitorAnalysis[] {
  return scans
    .map(s => s.result)
    .filter((r): r is CompetitorAnalysis => r !== null && r !== undefined);
}

// ── Merge trend signals into a CompetitorAnalysis ─────────────

export function applyTrendSignals(
  analysis: CompetitorAnalysis,
  trends: TrendSignal[]
): CompetitorAnalysis & { trend_signals: TrendSignal[] } {
  return { ...analysis, trend_signals: trends };
}
