// ─────────────────────────────────────────────────────────────
// RivalHQ — Change Detection Engine
//
// Pure function: compares two CompetitorAnalysis snapshots and
// returns a structured ChangeReport.
//
// No API calls, no side effects. Fast and deterministic.
// Called from the worker after every scan that has a prior result.
// ─────────────────────────────────────────────────────────────

import type {
  CompetitorAnalysis,
  PricingData,
  PricingChange,
  ChangelogData,
  ChangelogEntry,
  ChangeReport,
} from "../types/index.js";

// ── Pricing diff ──────────────────────────────────────────────

function diffPricing(
  current?: PricingData,
  previous?: PricingData
): PricingChange[] {
  if (!current || !previous) return [];

  const changes: PricingChange[] = [];

  const prevMap = new Map(previous.tiers.map((t) => [t.name.toLowerCase().trim(), t]));
  const currMap = new Map(current.tiers.map((t) => [t.name.toLowerCase().trim(), t]));

  // New tiers
  for (const [key, tier] of currMap) {
    if (!prevMap.has(key)) {
      const change: PricingChange = {
        type: "tier_added",
        tier_name: tier.name,
        description: tier.price_monthly != null
          ? `New pricing tier "${tier.name}" added at $${tier.price_monthly}/mo`
          : `New pricing tier "${tier.name}" added (custom/contact sales)`,
        significance: "high",
      };
      changes.push(change);
    }
  }

  // Removed tiers
  for (const [key, tier] of prevMap) {
    if (!currMap.has(key)) {
      const change: PricingChange = {
        type: "tier_removed",
        tier_name: tier.name,
        description: `Pricing tier "${tier.name}" removed`,
        significance: "high",
      };
      changes.push(change);
    }
  }

  // Price changes on existing tiers
  for (const [key, curr] of currMap) {
    const prev = prevMap.get(key);
    if (!prev) continue;

    if (
      curr.price_monthly !== prev.price_monthly &&
      curr.price_monthly != null &&
      prev.price_monthly != null
    ) {
      const direction = curr.price_monthly > prev.price_monthly ? "increased" : "decreased";
      const change: PricingChange = {
        type: "price_changed",
        tier_name: curr.name,
        old_value: `$${prev.price_monthly}/mo`,
        new_value: `$${curr.price_monthly}/mo`,
        description: `"${curr.name}" price ${direction} from $${prev.price_monthly} to $${curr.price_monthly}/mo`,
        significance: "high",
      };
      changes.push(change);
    }
  }

  // Pricing model change
  if (current.pricing_model !== previous.pricing_model) {
    const change: PricingChange = {
      type: "model_changed",
      old_value: previous.pricing_model,
      new_value: current.pricing_model,
      description: `Pricing model changed from ${previous.pricing_model} to ${current.pricing_model}`,
      significance: "medium",
    };
    changes.push(change);
  }

  // Free tier added/removed
  if (current.has_free_tier !== previous.has_free_tier) {
    const change: PricingChange = {
      type: "free_tier_changed",
      old_value: previous.has_free_tier ? "had free tier" : "no free tier",
      new_value: current.has_free_tier ? "has free tier" : "no free tier",
      description: current.has_free_tier
        ? "Free tier added — potential lead acquisition threat"
        : "Free tier removed",
      significance: "high",
    };
    changes.push(change);
  }

  // Trial days changed
  if (
    current.trial_days !== previous.trial_days &&
    (current.trial_days != null || previous.trial_days != null)
  ) {
    const change: PricingChange = {
      type: "trial_changed",
      old_value: previous.trial_days != null ? `${previous.trial_days} days` : "none",
      new_value: current.trial_days != null ? `${current.trial_days} days` : "none",
      description:
        current.trial_days != null && previous.trial_days != null
          ? `Free trial ${current.trial_days > previous.trial_days ? "extended" : "shortened"} from ${previous.trial_days} to ${current.trial_days} days`
          : current.trial_days != null
          ? `Free trial added (${current.trial_days} days)`
          : "Free trial removed",
      significance: current.trial_days != null && (current.trial_days ?? 0) > (previous.trial_days ?? 0) ? "high" : "medium",
    };
    changes.push(change);
  }

  return changes;
}

// ── Changelog diff ────────────────────────────────────────────

function diffChangelog(
  current?: ChangelogData,
  previous?: ChangelogData
): ChangelogEntry[] {
  if (!current?.recent_releases?.length) return [];
  if (!previous?.recent_releases?.length) return current.recent_releases;

  // Use title+date as dedup key — robust to minor AI extraction variance
  const prevKeys = new Set(
    previous.recent_releases.map(
      (r) => `${r.title.toLowerCase().trim()}||${r.date}`
    )
  );

  return current.recent_releases.filter(
    (r) => !prevKeys.has(`${r.title.toLowerCase().trim()}||${r.date}`)
  );
}

// ── Change score calculation ──────────────────────────────────

function computeScore(
  pricingChanges: PricingChange[],
  hiringDeltaPct: number | null,
  newReleases: ChangelogEntry[],
  reviewDelta: number | null
): number {
  let score = 0;

  // Pricing: high significance = 20pts, medium = 10pts
  for (const pc of pricingChanges) {
    score += pc.significance === "high" ? 20 : 10;
  }

  // Hiring delta
  if (hiringDeltaPct !== null) {
    const abs = Math.abs(hiringDeltaPct);
    if (abs >= 50) score += 25;
    else if (abs >= 20) score += 15;
    else if (abs >= 10) score += 5;
  }

  // New releases
  score += Math.min(newReleases.length * 5, 20);

  // Review score drop/improvement
  if (reviewDelta !== null) {
    const abs = Math.abs(reviewDelta);
    if (abs >= 1.0) score += 20;
    else if (abs >= 0.5) score += 15;
    else if (abs >= 0.3) score += 10;
  }

  return Math.min(100, score);
}

// ── Headline builder ──────────────────────────────────────────

function buildHeadline(
  pricingChanges: PricingChange[],
  hiringDelta: number | null,
  hiringDeltaPct: number | null,
  newReleases: ChangelogEntry[],
  reviewDelta: number | null
): string {
  const parts: string[] = [];

  if (pricingChanges.length > 0) {
    parts.push(`${pricingChanges.length} pricing change${pricingChanges.length > 1 ? "s" : ""}`);
  }

  if (hiringDelta !== null && hiringDeltaPct !== null && Math.abs(hiringDeltaPct) >= 10) {
    const dir = hiringDelta > 0 ? "up" : "down";
    parts.push(`Hiring ${dir} ${Math.abs(hiringDeltaPct)}%`);
  }

  if (newReleases.length > 0) {
    parts.push(`${newReleases.length} new release${newReleases.length > 1 ? "s" : ""}`);
  }

  if (reviewDelta !== null && Math.abs(reviewDelta) >= 0.3) {
    const dir = reviewDelta > 0 ? "improved" : "dropped";
    parts.push(`Reviews ${dir} ${Math.abs(reviewDelta).toFixed(1)}`);
  }

  return parts.length > 0 ? parts.join(" · ") : "No significant changes detected";
}

// ── Main export ───────────────────────────────────────────────

export function diffAnalyses(
  current: CompetitorAnalysis,
  previous: CompetitorAnalysis
): ChangeReport {
  // Pricing diff
  const pricingChanges = diffPricing(
    current.intelligence.pricing,
    previous.intelligence.pricing
  );

  // Hiring diff
  const currRoles = current.intelligence.jobs?.total_open_roles ?? null;
  const prevRoles = previous.intelligence.jobs?.total_open_roles ?? null;
  let hiringDelta: number | null = null;
  let hiringDeltaPct: number | null = null;

  if (currRoles !== null && prevRoles !== null && prevRoles > 0) {
    hiringDelta = currRoles - prevRoles;
    hiringDeltaPct = Math.round((hiringDelta / prevRoles) * 100);
  }

  // Changelog diff
  const newReleases = diffChangelog(
    current.intelligence.changelog,
    previous.intelligence.changelog
  );

  // Review score diff
  const currScore = current.intelligence.reviews?.overall_score ?? null;
  const prevScore = previous.intelligence.reviews?.overall_score ?? null;
  let reviewScoreDelta: number | null = null;

  if (currScore !== null && prevScore !== null) {
    reviewScoreDelta = Math.round((currScore - prevScore) * 10) / 10;
    // Ignore noise (< 0.1)
    if (Math.abs(reviewScoreDelta) < 0.1) reviewScoreDelta = null;
  }

  const changeScore = computeScore(pricingChanges, hiringDeltaPct, newReleases, reviewScoreDelta);
  const headline = buildHeadline(pricingChanges, hiringDelta, hiringDeltaPct, newReleases, reviewScoreDelta);

  const comparedToDate = previous.intelligence.extracted_at;
  const daysSince = Math.max(
    0,
    Math.round((Date.now() - new Date(comparedToDate).getTime()) / (1000 * 60 * 60 * 24))
  );

  return {
    scan_id: current.scan_id,
    compared_to_scan_id: previous.scan_id,
    compared_to_date: comparedToDate,
    days_since_last_scan: daysSince,
    pricing_changes: pricingChanges,
    hiring_delta: hiringDelta,
    hiring_delta_pct: hiringDeltaPct,
    new_releases: newReleases,
    review_score_delta: reviewScoreDelta,
    change_score: changeScore,
    headline,
    has_significant_changes: changeScore >= 20,
  };
}
