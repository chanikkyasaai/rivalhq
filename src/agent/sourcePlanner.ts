// ─────────────────────────────────────────────────────────────
// RivalHQ — Adaptive Source Planner
//
// Given the recon UrlMap and company_type, produces an ordered
// list of PlannedSource entries with actual URLs to scrape.
//
// Priority: critical → important → supplemental
//
// URL resolution rules:
//   1. Use discovered URL from url_map when available
//   2. External services (G2, Trustpilot, Reddit, etc.) always use their search URL
//   3. Critical/important internal pages fall back to guessed URL (/pricing, /careers)
//   4. Supplemental internal pages without a discovered URL are skipped
// ─────────────────────────────────────────────────────────────

import type { DataSource, UrlMap, CompanyType } from "../types/index.js";
import { getSourceUrl } from "./extractor.js";

export interface PlannedSource {
  source: DataSource;
  url: string;
  priority: "critical" | "important" | "supplemental";
}

// Which UrlMap field corresponds to each source
const URL_MAP_KEYS: Partial<Record<DataSource, keyof UrlMap>> = {
  pricing: "pricing_url",
  jobs: "careers_url",
  blog: "blog_url",
  changelog: "changelog_url",
  reviews_g2: "g2_url",
  reviews_trustpilot: "trustpilot_url",
  producthunt: "producthunt_url",
  crunchbase: "crunchbase_url",
  linkedin_company: "linkedin_url",
  twitter: "twitter_url",
  features: "features_url",
  customers: "customers_url",
  integrations: "integrations_url",
};

const SOURCE_PRIORITY: Record<DataSource, "critical" | "important" | "supplemental"> = {
  pricing: "critical",
  jobs: "critical",
  changelog: "important",
  reviews_g2: "important",
  reviews_trustpilot: "important",
  blog: "supplemental",
  news: "supplemental",
  reddit: "supplemental",
  producthunt: "supplemental",
  crunchbase: "supplemental",
  linkedin_company: "supplemental",
  twitter: "supplemental",
  linkedin: "supplemental",
  features: "important",
  customers: "important",
  integrations: "supplemental",
};

// External services that are always searchable — no discovered URL needed
const ALWAYS_USE_EXTERNAL: DataSource[] = [
  "reviews_g2",
  "reviews_trustpilot",
  "news",
  "reddit",
  "producthunt",
  "crunchbase",
];

// Sources that are not useful for certain company types
const SKIP_FOR_COMPANY_TYPE: Partial<Record<CompanyType, DataSource[]>> = {
  b2c: ["reviews_g2"],                          // G2 focuses on B2B software
  agency: ["reviews_g2", "changelog", "producthunt", "features", "integrations"], // Agencies rarely have these
};

export function planSources(
  requestedSources: DataSource[],
  urlMap: UrlMap | null,
  companyType: CompanyType,
  baseUrl: string,
  companyName: string
): PlannedSource[] {
  const skipList = SKIP_FOR_COMPANY_TYPE[companyType] ?? [];
  const planned: PlannedSource[] = [];

  for (const source of requestedSources) {
    if (skipList.includes(source)) continue;

    const priority = SOURCE_PRIORITY[source] ?? "supplemental";
    const mapKey = URL_MAP_KEYS[source];
    const discoveredUrl = urlMap && mapKey ? (urlMap[mapKey] as string | null) : null;

    let url: string;

    if (discoveredUrl) {
      // Best case: use the actually-discovered URL
      url = discoveredUrl;
    } else if (ALWAYS_USE_EXTERNAL.includes(source)) {
      // External platforms: always build their search URL
      url = getSourceUrl(baseUrl, source, companyName);
    } else if (priority === "critical" || priority === "important") {
      // Internal page not found during recon: fall back to guessed path
      url = getSourceUrl(baseUrl, source, companyName);
    } else {
      // Supplemental internal page not found during recon → skip entirely
      continue;
    }

    planned.push({ source, url, priority });
  }

  // Sort: critical first, then important, then supplemental
  const ORDER: Record<"critical" | "important" | "supplemental", number> = {
    critical: 0,
    important: 1,
    supplemental: 2,
  };
  planned.sort((a, b) => ORDER[a.priority] - ORDER[b.priority]);

  return planned;
}
