// ─────────────────────────────────────────────────────────────
// RivalHQ — Dynamic Web Discovery
//
// Replaces fixed source list with live web search.
// Finds ALL relevant pages about a competitor across the web.
// ─────────────────────────────────────────────────────────────

import { logger } from "../utils/logger.js";

export type DiscoveredUrlCategory =
  | "pricing"
  | "reviews"
  | "jobs"
  | "changelog"
  | "features"
  | "blog"
  | "news"
  | "community"
  | "funding"
  | "comparison"
  | "customers"
  | "integrations"
  | "technical"
  | "other";

export interface DiscoveredUrl {
  url: string;
  title: string;
  snippet: string;
  category: DiscoveredUrlCategory;
  score: number; // 0-10 relevance score
  isExternal: boolean; // external review/news vs company's own site
}

// Category scoring weights (how valuable is each category)
const CATEGORY_SCORE: Record<DiscoveredUrlCategory, number> = {
  pricing: 10,
  reviews: 9,
  jobs: 8,
  comparison: 8,
  changelog: 7,
  features: 7,
  funding: 7,
  community: 6,
  customers: 6,
  integrations: 5,
  news: 5,
  blog: 4,
  technical: 4,
  other: 1,
};

// URL pattern rules for categorization (checked in order)
const URL_CATEGORY_RULES: Array<{ pattern: RegExp; category: DiscoveredUrlCategory }> = [
  { pattern: /\/pricing|\/plans|\/cost|\/buy|\/upgrade/i, category: "pricing" },
  { pattern: /g2\.com|trustpilot|capterra|getapp|softwareadvice|reviews\.io/i, category: "reviews" },
  { pattern: /\/careers|\/jobs|\/join|greenhouse\.io|lever\.co|ashbyhq|workable/i, category: "jobs" },
  { pattern: /\/changelog|\/releases|\/whats-new|\/updates/i, category: "changelog" },
  { pattern: /\/features|\/solutions|\/product|\/capabilities|\/use-cases/i, category: "features" },
  { pattern: /\/customers|\/case-studies|\/success-stories|\/testimonials/i, category: "customers" },
  { pattern: /\/integrations|\/marketplace|\/apps|\/ecosystem|\/partners/i, category: "integrations" },
  { pattern: /reddit\.com|news\.ycombinator|producthunt\.com/i, category: "community" },
  { pattern: /crunchbase\.com|pitchbook|techcrunch.*fund|raised|series/i, category: "funding" },
  { pattern: /vs\s|versus|alternative|compare|comparison/i, category: "comparison" },
  { pattern: /\/blog|\/news|\/articles|\/posts|\/insights/i, category: "blog" },
  { pattern: /\/docs|\/api|\/developers|\/sdk|\/documentation/i, category: "technical" },
  { pattern: /techcrunch|venturebeat|theregister|wired|forbes|bloomberg/i, category: "news" },
];

function categorizeUrl(url: string, title: string, snippet: string): DiscoveredUrlCategory {
  const text = `${url} ${title} ${snippet}`.toLowerCase();
  for (const rule of URL_CATEGORY_RULES) {
    if (rule.pattern.test(text)) return rule.category;
  }
  return "other";
}

// Domains to skip (content farms, aggregators, irrelevant)
const SKIP_DOMAINS = new Set([
  "amazon.com", "wikipedia.org", "linkedin.com", "twitter.com", "x.com",
  "facebook.com", "instagram.com", "youtube.com", "medium.com",
  "indeed.com", "glassdoor.com", "ziprecruiter.com", // job boards are too generic
  "google.com", "bing.com", "yahoo.com", "duckduckgo.com",
  "quora.com", "stackoverflow.com", // too generic
]);

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function shouldSkip(url: string): boolean {
  const domain = getDomain(url);
  if (!domain) return true;
  // Skip common noise domains
  for (const skip of SKIP_DOMAINS) {
    if (domain.includes(skip)) return true;
  }
  return false;
}

// Search query templates — each targets different intel type
function buildSearchQueries(companyName: string, domain: string): string[] {
  const encodedName = encodeURIComponent(`"${companyName}"`);
  const encodedDomain = encodeURIComponent(domain);
  return [
    `${encodedName}+pricing+plans+cost`,
    `${encodedName}+reviews+pros+cons`,
    `${encodedName}+vs+alternatives+comparison`,
    `site%3A${encodedDomain}+changelog+OR+features+OR+blog`,
    `${encodedName}+funding+investors+raised`,
    `${encodedName}+reddit+OR+%22hacker+news%22`,
    `${encodedName}+new+features+announcement+2024+2025`,
    `${encodedName}+hiring+jobs+2025`,
  ];
}

// Fetch DDG results for a single query
async function fetchDDGResults(query: string): Promise<Array<{ url: string; title: string; snippet: string }>> {
  try {
    const response = await fetch(
      `https://html.duckduckgo.com/html/?q=${query}`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!response.ok) return [];
    const html = await response.text();

    // Parse results from DDG HTML
    const results: Array<{ url: string; title: string; snippet: string }> = [];

    // Extract result blocks: <div class="result__body">
    const resultRegex = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([^<]*(?:<[^>]*>[^<]*<\/[^>]*>)*[^<]*)<\/a>/gi;
    let match;
    while ((match = resultRegex.exec(html)) !== null && results.length < 6) {
      let url = match[1] ?? "";
      const title = (match[2] ?? "").replace(/<[^>]*>/g, "").trim();
      const snippet = (match[3] ?? "").replace(/<[^>]*>/g, "").trim();

      // DDG wraps in redirect — decode actual URL
      if (url.includes("uddg=")) {
        try {
          const urlParams = new URL("https://duckduckgo.com" + url).searchParams;
          const actualUrl = urlParams.get("uddg");
          if (actualUrl) url = decodeURIComponent(actualUrl);
        } catch { /* keep original */ }
      }

      if (url.startsWith("http") && title) {
        results.push({ url, title, snippet });
      }
    }

    // Fallback: simpler href extraction
    if (results.length === 0) {
      const hrefRegex = /class="result__a"[^>]*href="([^"]+)"/gi;
      const titleRegex = /class="result__a"[^>]*>([^<]+)<\/a>/gi;
      const hrefMatches = [...html.matchAll(hrefRegex)].slice(0, 6);
      const titleMatches = [...html.matchAll(titleRegex)].slice(0, 6);
      for (let i = 0; i < Math.min(hrefMatches.length, titleMatches.length); i++) {
        let url = hrefMatches[i]![1]!;
        if (url.includes("uddg=")) {
          try {
            const actualUrl = new URL("https://duckduckgo.com" + url).searchParams.get("uddg");
            if (actualUrl) url = decodeURIComponent(actualUrl);
          } catch { /* keep */ }
        }
        if (url.startsWith("http")) {
          results.push({ url, title: titleMatches[i]![1]!.trim(), snippet: "" });
        }
      }
    }

    return results;
  } catch (err) {
    logger.warn("[webSearch] DDG fetch failed", { query: query.slice(0, 50), error: String(err) });
    return [];
  }
}

// Main: discover all relevant URLs for a competitor
export async function discoverCompetitorUrls(
  companyName: string,
  baseUrl: string,
  maxResults = 15
): Promise<DiscoveredUrl[]> {
  let domain = baseUrl;
  try { domain = new URL(baseUrl).hostname.replace(/^www\./, ""); } catch { /* keep */ }

  logger.info("[webSearch] Starting URL discovery", { companyName, domain });

  const queries = buildSearchQueries(companyName, domain);
  const seen = new Set<string>();
  const all: DiscoveredUrl[] = [];

  // Run searches with small delay between them to be polite
  for (const query of queries) {
    const results = await fetchDDGResults(query);
    for (const r of results) {
      if (seen.has(r.url) || shouldSkip(r.url)) continue;
      seen.add(r.url);

      const isExternal = !r.url.includes(domain);
      const category = categorizeUrl(r.url, r.title, r.snippet);
      const score = CATEGORY_SCORE[category] + (isExternal ? 0 : 1);

      all.push({ url: r.url, title: r.title, snippet: r.snippet, category, score, isExternal });
    }
    // Small delay between queries
    await new Promise(r => setTimeout(r, 500));
  }

  // Also add the company's own homepage as high-value for recon
  if (!seen.has(baseUrl)) {
    all.push({ url: baseUrl, title: companyName, snippet: "Company homepage", category: "other", score: 5, isExternal: false });
  }

  // Sort by score desc, then deduplicate similar URLs
  all.sort((a, b) => b.score - a.score);

  // Keep diversity: no more than 2 per category, except reviews (allow 3)
  const categoryCount: Record<string, number> = {};
  const categoryMax: Record<DiscoveredUrlCategory, number> = {
    pricing: 1, reviews: 3, jobs: 1, changelog: 1, features: 1,
    customers: 1, integrations: 1, comparison: 2, community: 2,
    blog: 1, news: 2, funding: 1, technical: 1, other: 1,
  };

  const selected: DiscoveredUrl[] = [];
  for (const item of all) {
    const count = categoryCount[item.category] ?? 0;
    const max = categoryMax[item.category] ?? 2;
    if (count < max) {
      selected.push(item);
      categoryCount[item.category] = count + 1;
    }
    if (selected.length >= maxResults) break;
  }

  logger.info("[webSearch] Discovery complete", {
    companyName,
    found: all.length,
    selected: selected.length,
    categories: Object.keys(categoryCount).join(", "),
  });

  return selected;
}

// Map a discovered URL category to an extraction goal
export function buildGoalForUrl(discovered: DiscoveredUrl): string {
  const { category, url, title } = discovered;

  const baseGoals: Record<DiscoveredUrlCategory, string> = {
    pricing: `Extract ALL pricing information from this page. Return JSON:
{"tiers":[{"name":string,"price_monthly":number|null,"price_annual":number|null,"currency":"USD","is_custom":boolean,"features":string[]}],"has_free_tier":boolean,"trial_days":number|null,"pricing_model":"per_seat"|"usage"|"flat"|"tiered"|"unknown"}`,

    reviews: `Extract review data from this page. Return JSON:
{"platform":string,"overall_score":number|null,"total_reviews":number|null,"top_praises":string[],"top_complaints":string[],"sentiment":"positive"|"mixed"|"negative"}
Extract top 5 praises and top 5 complaints from visible reviews.`,

    jobs: `Extract ALL open job positions. Return JSON:
{"total_open_roles":number,"department_breakdown":{"Engineering":number,"Sales":number},"notable_roles":string[],"is_actively_hiring":boolean}`,

    changelog: `Extract recent product updates. Return JSON:
{"recent_releases":[{"title":string,"date":string,"type":"feature"|"fix"|"improvement"|"unknown","summary":string}],"release_velocity":number,"recent_focus_areas":string[]}
Up to 15 most recent entries. release_velocity = releases per month.`,

    features: `Extract product features and positioning. Return JSON:
{"key_features":string[],"positioning_angles":string[],"target_segments":string[],"differentiators":string[],"missing_features":string[]}`,

    customers: `Extract customer and case study data. Return JSON:
{"industries":string[],"company_sizes":string[],"notable_customers":string[],"use_cases":string[],"quoted_outcomes":string[]}`,

    integrations: `Extract integration ecosystem data. Return JSON:
{"total_integrations":number|null,"categories":string[],"key_integrations":string[],"has_native_integrations":boolean}`,

    community: `Extract community discussions and sentiment about this company. Return JSON:
{"subreddits_found":string[],"total_mentions":number,"top_praises":string[],"top_complaints":string[],"sentiment":"positive"|"mixed"|"negative","notable_threads":string[]}`,

    funding: `Extract funding and company data. Return JSON:
{"funding_total":string|null,"funding_rounds":[{"round":string,"amount":string|null,"date":string|null,"investors":string[]}],"employee_count":string|null,"founded_year":number|null,"key_investors":string[]}`,

    comparison: `This is a comparison page. Extract what advantages and disadvantages are mentioned for each product. Return JSON:
{"company_name":string,"compared_to":string[],"claimed_advantages":string[],"claimed_disadvantages":string[],"recommended_for":string[],"not_recommended_for":string[]}`,

    news: `Extract recent news about this company. Return JSON:
{"headlines":[{"title":string,"date":string,"summary":string,"sentiment":"positive"|"neutral"|"negative"}],"key_themes":string[],"overall_sentiment":"positive"|"mixed"|"negative"}`,

    blog: `Extract recent blog posts and content strategy signals. Return JSON:
{"recent_posts":[{"title":string,"date":string,"summary":string}],"posting_frequency":"daily"|"weekly"|"monthly"|"irregular","focus_areas":string[]}`,

    technical: `Extract technical capabilities, API features, and developer experience signals. Return JSON:
{"has_api":boolean,"api_features":string[],"tech_stack_signals":string[],"developer_focus":string[],"documentation_quality":"excellent"|"good"|"basic"|"poor"}`,

    other: `Extract all relevant competitive intelligence from this page. Return structured JSON with whatever useful business intelligence is visible — pricing, features, positioning, customer focus, or strategic direction.`,
  };

  return `${baseGoals[category] ?? baseGoals.other}\n\nPage URL: ${url}\nPage title: ${title}`;
}
