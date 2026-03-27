// ─────────────────────────────────────────────────────────────
// RivalHQ — Data Quality Validator
//
// Converts raw extraction results into structured DataBlock
// quality records and computes a completeness score (0–100).
//
// Scoring weights:
//   Critical  (pricing, jobs)          25 pts each  → 50 max
//   Important (changelog, reviews)     15 pts each  → 30 max
//   Supplemental (blog, news, etc.)     5 pts each  → 20 max
//
// Confidence multipliers: high=1.0, medium=0.6, low=0.3
// Tiers: sufficient ≥60  |  partial 30–59  |  insufficient <30
// ─────────────────────────────────────────────────────────────

import type {
  DataBlock,
  DataSource,
  DataBlockStatus,
  DataBlockConfidence,
  CompletenessTier,
} from "../types/index.js";

export interface RawResult {
  source: DataSource | string;
  url: string;
  success: boolean;
  data: Record<string, unknown> | null;
  error?: string;
}

const CRITICAL_SOURCES: string[] = ["pricing", "jobs"];
const IMPORTANT_SOURCES: string[] = [
  "changelog", "reviews_g2", "reviews_trustpilot", "reviews",
  "features", "customers", "integrations",
  "crunchbase", "linkedin_company",
];
const SUPPLEMENTAL_SOURCES: string[] = ["blog", "news", "reddit", "producthunt"];

const CRITICAL_WEIGHT = 25;
const IMPORTANT_WEIGHT = 15;
const SUPPLEMENTAL_WEIGHT = 5;

const CONFIDENCE_MULTIPLIER: Record<DataBlockConfidence, number> = {
  high: 1.0,
  medium: 0.6,
  low: 0.3,
};

// ── Per-source quality assessment ─────────────────────────────

function assessQuality(
  source: DataSource | string,
  data: Record<string, unknown>
): { status: DataBlockStatus; confidence: DataBlockConfidence; items_found: number } {
  // Safety net: if we only have raw_text (static fallback without successful extraction),
  // give partial/medium if the text is substantial (page was reached, just not structured).
  // This prevents critical/important sources from scoring partial/low just because
  // the structured extractor returned nothing usable.
  if (data.raw_text && typeof data.raw_text === "string" && data.raw_text.length > 1500) {
    return { status: "partial", confidence: "medium", items_found: 0 };
  }
  if (data.raw_text && typeof data.raw_text === "string" && data.raw_text.length > 200) {
    return { status: "partial", confidence: "low", items_found: 0 };
  }

  switch (source) {
    case "pricing": {
      const tiers = data.tiers as unknown[] | undefined;
      const count = Array.isArray(tiers) ? tiers.length : 0;
      // 2+ tiers with model info = high quality intel
      if (count >= 2 && data.pricing_model) return { status: "complete", confidence: "high", items_found: count };
      // Any tier found = complete (we have pricing info, which is the goal)
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      // Any pricing metadata = partial/medium (page reached, structure known)
      if (data.pricing_model || data.has_free_tier != null || data.has_free_trial != null) return { status: "partial", confidence: "medium", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "jobs": {
      const total = typeof data.total_open_roles === "number" ? data.total_open_roles : -1;
      // 0 open roles is VALID intel — company is not hiring. Mark complete.
      if (total >= 0) return { status: "complete", confidence: "high", items_found: total };
      // Hiring status known even without count
      if (data.is_actively_hiring != null) return { status: "complete", confidence: "medium", items_found: 0 };
      // Any hiring signal from extraction (areas, roles) = company is actively hiring
      const areas = data.hiring_areas as unknown[] | undefined;
      const roles = data.notable_roles as unknown[] | undefined;
      if (Array.isArray(areas) && areas.length > 0) return { status: "complete", confidence: "medium", items_found: areas.length };
      if (Array.isArray(roles) && roles.length > 0) return { status: "complete", confidence: "medium", items_found: roles.length };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "changelog": {
      const releases = data.recent_releases as unknown[] | undefined;
      const count = Array.isArray(releases) ? releases.length : 0;
      // 3+ releases = excellent data
      if (count >= 3) return { status: "complete", confidence: "high", items_found: count };
      // 1-2 releases = still good intel
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      // Got the page but no releases (product is stable/no changelog page)
      if (data.release_velocity != null) return { status: "partial", confidence: "medium", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "reviews_g2":
    case "reviews_trustpilot":
    case "reviews": {
      const praises = data.top_praises as unknown[] | undefined;
      const complaints = data.top_complaints as unknown[] | undefined;
      const praiseCount = Array.isArray(praises) ? praises.length : 0;
      const complaintCount = Array.isArray(complaints) ? complaints.length : 0;
      const total = praiseCount + complaintCount;
      // Score + multiple reviews = high quality
      if (data.overall_score != null && total >= 4)
        return { status: "complete", confidence: "high", items_found: total };
      // Any reviews with score = complete
      if (data.overall_score != null && total >= 1)
        return { status: "complete", confidence: "medium", items_found: total };
      // Some review text = partial complete
      if (total >= 2) return { status: "complete", confidence: "medium", items_found: total };
      if (total >= 1) return { status: "partial", confidence: "medium", items_found: total };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "features": {
      const features = data.key_features as unknown[] | undefined;
      const count = Array.isArray(features) ? features.length : 0;
      if (count >= 4) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      if (data.product_categories != null || data.headline_capability != null) return { status: "partial", confidence: "medium", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "customers": {
      const logos = data.customer_logos as unknown[] | undefined;
      const count = Array.isArray(logos) ? logos.length : 0;
      if (count >= 5) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      if (data.total_customers != null) return { status: "complete", confidence: "medium", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "integrations": {
      const list = data.integrations as unknown[] | undefined;
      const count = Array.isArray(list) ? list.length : 0;
      if (count >= 5) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "blog": {
      const posts = data.recent_posts as unknown[] | undefined;
      const count = Array.isArray(posts) ? posts.length : 0;
      if (count >= 3) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "news": {
      const articles = data.recent_news as unknown[] | undefined;
      const count = Array.isArray(articles) ? articles.length : 0;
      if (count >= 3) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "medium", items_found: count };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "reddit": {
      const mentions = typeof data.total_mentions === "number" ? data.total_mentions : 0;
      if (mentions > 5) return { status: "complete", confidence: "high", items_found: mentions };
      if (mentions > 0) return { status: "complete", confidence: "medium", items_found: mentions };
      // Searched but no mentions = valid (company has no Reddit presence)
      if (data.sentiment != null) return { status: "complete", confidence: "low", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "producthunt": {
      if (data.upvotes != null) return { status: "complete", confidence: "high", items_found: 1 };
      if (data.name != null) return { status: "complete", confidence: "medium", items_found: 1 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "crunchbase": {
      const rounds = data.funding_rounds as unknown[] | undefined;
      const count = Array.isArray(rounds) ? rounds.length : 0;
      if (count >= 2) return { status: "complete", confidence: "high", items_found: count };
      if (count >= 1) return { status: "complete", confidence: "high", items_found: count };
      // Total funding known even without rounds = medium
      if (data.total_funding != null) return { status: "complete", confidence: "medium", items_found: 0 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    case "linkedin_company": {
      if (data.followers != null && data.employee_count != null)
        return { status: "complete", confidence: "high", items_found: 1 };
      if (data.followers != null || data.employee_count != null)
        return { status: "complete", confidence: "medium", items_found: 1 };
      return { status: "partial", confidence: "low", items_found: 0 };
    }

    default:
      return { status: "partial", confidence: "low", items_found: 0 };
  }
}

// ── Public API ─────────────────────────────────────────────────

export function buildDataBlocks(rawResults: RawResult[]): DataBlock[] {
  return rawResults.map((r) => {
    if (!r.success || !r.data) {
      const block: DataBlock = {
        source: r.source,
        status: "failed",
        confidence: "low",
        items_found: 0,
        url_used: r.url,
        fetched_at: new Date().toISOString(),
      };
      if (r.error !== undefined) block.error = r.error;
      return block;
    }

    const { status, confidence, items_found } = assessQuality(r.source, r.data);
    return {
      source: r.source,
      status,
      confidence,
      items_found,
      url_used: r.url,
      fetched_at: new Date().toISOString(),
    };
  });
}

export function scoreCompleteness(blocks: DataBlock[]): {
  score: number;
  tier: CompletenessTier;
} {
  let raw = 0;

  for (const block of blocks) {
    if (block.status === "failed" || block.status === "skipped") continue;

    const multiplier = CONFIDENCE_MULTIPLIER[block.confidence];
    let weight: number;

    if (CRITICAL_SOURCES.includes(block.source)) {
      weight = CRITICAL_WEIGHT;
    } else if (IMPORTANT_SOURCES.includes(block.source)) {
      weight = IMPORTANT_WEIGHT;
    } else if (SUPPLEMENTAL_SOURCES.includes(block.source)) {
      weight = SUPPLEMENTAL_WEIGHT;
    } else {
      weight = SUPPLEMENTAL_WEIGHT; // unknown sources treated as supplemental
    }

    raw += weight * multiplier;
  }

  const score = Math.min(100, Math.round(raw));
  const tier: CompletenessTier =
    score >= 60 ? "sufficient" : score >= 30 ? "partial" : "insufficient";

  return { score, tier };
}
