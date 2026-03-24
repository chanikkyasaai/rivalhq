// ─────────────────────────────────────────────────────────────
// RivalHQ — Competitor Reconnaissance
//
// Step 0 of the scan pipeline.
// Crawls the competitor homepage once to discover:
//   - Real URLs for pricing, careers, blog, changelog
//   - Third-party profile links (G2, Trustpilot, PH, Crunchbase, LI, Twitter)
//   - Company type classification
//
// Result is stored on the competitor record and reused for 30 days.
// ─────────────────────────────────────────────────────────────

import type { UrlMap, CompanyType } from "../types/index.js";
import { runAgent } from "./tinyfish.js";
import { logger } from "../utils/logger.js";

// Recon only crawls the homepage — 45s is plenty, fail fast so scan continues
const RECON_TIMEOUT_MS = 45_000;

export interface ReconResult {
  url_map: UrlMap;
  company_type: CompanyType;
}

const RECON_GOAL = `You are doing competitive intelligence reconnaissance on a company's website.
Visit this homepage and discover the following information.

1. INTERNAL PAGES — Find the actual full URLs for these pages if they exist on this domain:
   - Pricing page (could be /pricing, /plans, /cost, /buy, etc.)
   - Careers/Jobs page (could be /careers, /jobs, /join-us, /work-with-us, etc.)
   - Blog or news section (could be /blog, /news, /updates, /articles, /stories)
   - Changelog or release notes (could be /changelog, /releases, /whats-new, /updates)
   - Features or solutions page (could be /features, /solutions, /use-cases, /product)
   - Customers or case studies page (could be /customers, /case-studies, /success-stories)
   - Integrations or marketplace page (could be /integrations, /marketplace, /apps, /ecosystem)

2. THIRD-PARTY PROFILES — Look for outbound links in footer/header/about to:
   - G2 reviews page (g2.com)
   - Trustpilot profile (trustpilot.com)
   - ProductHunt page (producthunt.com)
   - Crunchbase profile (crunchbase.com)
   - LinkedIn company page (linkedin.com/company/...)
   - Twitter or X profile (twitter.com or x.com)

3. COMPANY TYPE — Classify as exactly one of:
   - "b2b_saas": Software sold to businesses (pricing tiers, team/enterprise plans)
   - "b2c": Direct-to-consumer product or app targeting individuals
   - "dev_tool": Developer tools, APIs, SDKs, infrastructure, CLI tools
   - "marketplace": Platform connecting buyers and sellers
   - "agency": Services company, consulting, creative/marketing agency
   - "unknown": Cannot confidently determine

Return ONLY this JSON object (use null for any field you cannot find):
{
  "pricing_url": string | null,
  "careers_url": string | null,
  "blog_url": string | null,
  "changelog_url": string | null,
  "g2_url": string | null,
  "trustpilot_url": string | null,
  "producthunt_url": string | null,
  "crunchbase_url": string | null,
  "linkedin_url": string | null,
  "twitter_url": string | null,
  "features_url": string | null,
  "customers_url": string | null,
  "integrations_url": string | null,
  "company_type": "b2b_saas" | "b2c" | "dev_tool" | "marketplace" | "agency" | "unknown"
}`;

const VALID_COMPANY_TYPES: CompanyType[] = [
  "b2b_saas",
  "b2c",
  "dev_tool",
  "marketplace",
  "agency",
  "unknown",
];

function parseReconData(data: Record<string, unknown>): ReconResult {
  const companyType: CompanyType = VALID_COMPANY_TYPES.includes(
    data.company_type as CompanyType
  )
    ? (data.company_type as CompanyType)
    : "unknown";

  const url_map: UrlMap = {
    pricing_url: typeof data.pricing_url === "string" ? data.pricing_url : null,
    careers_url: typeof data.careers_url === "string" ? data.careers_url : null,
    blog_url: typeof data.blog_url === "string" ? data.blog_url : null,
    changelog_url: typeof data.changelog_url === "string" ? data.changelog_url : null,
    g2_url: typeof data.g2_url === "string" ? data.g2_url : null,
    trustpilot_url: typeof data.trustpilot_url === "string" ? data.trustpilot_url : null,
    producthunt_url: typeof data.producthunt_url === "string" ? data.producthunt_url : null,
    crunchbase_url: typeof data.crunchbase_url === "string" ? data.crunchbase_url : null,
    linkedin_url: typeof data.linkedin_url === "string" ? data.linkedin_url : null,
    twitter_url: typeof data.twitter_url === "string" ? data.twitter_url : null,
    features_url: typeof data.features_url === "string" ? data.features_url : null,
    customers_url: typeof data.customers_url === "string" ? data.customers_url : null,
    integrations_url: typeof data.integrations_url === "string" ? data.integrations_url : null,
    discovered_at: new Date().toISOString(),
  };

  return { url_map, company_type: companyType };
}

export async function reconCompetitor(
  baseUrl: string,
  companyName: string
): Promise<ReconResult | null> {
  logger.info(`[recon] Starting for ${companyName} at ${baseUrl}`);

  const result = await runAgent({
    url: baseUrl,
    goal: RECON_GOAL,
    browserProfile: "lite",
    timeoutMs: RECON_TIMEOUT_MS,
  });

  if (!result.success || !result.data) {
    logger.warn(`[recon] Failed for ${companyName}: ${result.error ?? "No data returned"}`);
    return null;
  }

  const parsed = parseReconData(result.data);
  logger.info(
    `[recon] Done for ${companyName}: type=${parsed.company_type} ` +
      `pricing=${parsed.url_map.pricing_url ? "✓" : "✗"} ` +
      `careers=${parsed.url_map.careers_url ? "✓" : "✗"} ` +
      `blog=${parsed.url_map.blog_url ? "✓" : "✗"}`
  );

  return parsed;
}

// Returns true if the cached recon is older than 30 days
export function isReconStale(discoveredAt: string): boolean {
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  return Date.now() - new Date(discoveredAt).getTime() > THIRTY_DAYS_MS;
}
