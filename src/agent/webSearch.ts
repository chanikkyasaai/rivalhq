// ─────────────────────────────────────────────────────────────
// RivalHQ — Dynamic Web Discovery
//
// Primary: Groq LLM knows URLs for well-known companies + can
//          intelligently construct URLs for any company.
// Fallback: DDG HTML search when Groq isn't available.
// ─────────────────────────────────────────────────────────────

import { config } from "../config/index.js";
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

// Domains to skip (Cloudflare-heavy, CAPTCHA-blocked, or low-signal)
const SKIP_DOMAINS = new Set([
  "amazon.com", "wikipedia.org", "linkedin.com", "twitter.com", "x.com",
  "facebook.com", "instagram.com", "youtube.com", "medium.com",
  "indeed.com", "glassdoor.com", "ziprecruiter.com",
  "google.com", "bing.com", "yahoo.com", "duckduckgo.com",
  "quora.com", "stackoverflow.com",
  "crunchbase.com",     // Cloudflare-protected, always fails
  "pitchbook.com",      // paywalled
  "getapp.com",         // Cloudflare-heavy
  "softwareadvice.com", // blocks bots consistently
  "g2.com",             // CAPTCHA on every bot request — use DDG search instead
  "capterra.com",       // Cloudflare + CAPTCHA — consistently fails
  "trustpilot.com",     // bot detection blocks TinyFish reliably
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

// ── Groq-powered URL discovery ────────────────────────────────
// Uses LLM knowledge to find accurate URLs for well-known companies
// and intelligently construct URLs for any company.

async function discoverUrlsWithGroq(
  companyName: string,
  domain: string
): Promise<DiscoveredUrl[]> {
  const apiKey = config.GROQ_API_KEY;
  if (!apiKey) return [];

  const prompt = `You are a competitive intelligence researcher. Find the 8 most valuable URLs for gathering competitive intelligence about this company.

Company: ${companyName}
Domain: ${domain}

IMPORTANT: Only include URLs that are VERY LIKELY TO EXIST and NOT blocked by Cloudflare or CAPTCHA.
DO NOT include: crunchbase.com, pitchbook.com, getapp.com, softwareadvice.com, linkedin.com, g2.com, capterra.com, trustpilot.com (all CAPTCHA-blocked).

Prioritize in this order:
1. Pricing page (their own site, e.g. ${domain}/pricing)
2. Jobs/careers page (their own site or greenhouse.io/lever.co/ashby.com)
3. Changelog or releases page (their own site)
4. Reddit community (reddit.com/r/{name} — very reliable, never blocked)
5. Blog (their own site)
6. Features or product page (their own site)
7. Product Hunt page (producthunt.com/products/{slug} — accessible)
8. News/press page (their own site /press or /newsroom)

Use your knowledge of the actual URL slugs for this specific company.

Return ONLY a JSON array:
[{"url":"https://...","category":"pricing","title":"Company Pricing"},...]

Categories: pricing, reviews, jobs, changelog, features, community, blog, news, customers, comparison, integrations, other

Return exactly 6-8 URLs. Real URLs only, no guesses for obscure pages.`;

  try {
    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        max_tokens: 1500,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!resp.ok) return [];
    const json = await resp.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = json.choices?.[0]?.message?.content ?? "";

    // Parse JSON — might be wrapped in object or be an array
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return [];
    }

    const arr: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Record<string, unknown>).urls)
        ? (parsed as Record<string, unknown>).urls as unknown[]
        : Object.values(parsed as Record<string, unknown>).find(Array.isArray) as unknown[] ?? [];

    const results: DiscoveredUrl[] = [];
    for (const item of arr) {
      if (typeof item !== "object" || !item) continue;
      const rec = item as Record<string, unknown>;
      const url = typeof rec.url === "string" ? rec.url.trim() : "";
      const title = typeof rec.title === "string" ? rec.title.trim() : companyName;
      const rawCat = typeof rec.category === "string" ? rec.category.trim() : "other";

      if (!url.startsWith("http") || shouldSkip(url)) continue;

      const category: DiscoveredUrlCategory = [
        "pricing","reviews","jobs","changelog","features","customers",
        "integrations","community","funding","comparison","news","blog","technical","other"
      ].includes(rawCat) ? rawCat as DiscoveredUrlCategory : categorizeUrl(url, title, "");

      const isExternal = !url.includes(domain);
      const score = CATEGORY_SCORE[category] + (isExternal ? 0 : 1);
      results.push({ url, title, snippet: "", category, score, isExternal });
    }

    logger.info("[webSearch] Groq discovery complete", { companyName, count: results.length });
    return results;
  } catch (err) {
    logger.warn("[webSearch] Groq discovery failed", { error: String(err) });
    return [];
  }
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

    // Extract snippets first (appear in order matching result links)
    const snippets: string[] = [];
    const snippetRegex = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let sm;
    while ((sm = snippetRegex.exec(html)) !== null) {
      snippets.push(sm[1]!.replace(/<[^>]*>/g, "").trim());
    }

    // Extract result links — DDG href format: //duckduckgo.com/l/?uddg=ENCODED&rut=...
    const results: Array<{ url: string; title: string; snippet: string }> = [];
    const resultARegex = /class="result__a"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/gi;
    let match;
    let i = 0;
    while ((match = resultARegex.exec(html)) !== null && results.length < 7) {
      const href = match[1] ?? "";
      const title = (match[2] ?? "").replace(/&amp;/g, "&").trim();

      // Decode DDG redirect: href is like //duckduckgo.com/l/?uddg=ENCODED_URL&rut=...
      let url = href;
      if (href.includes("uddg=")) {
        try {
          const qs = href.includes("?") ? href.split("?")[1]! : href;
          const params = new URLSearchParams(qs);
          const uddg = params.get("uddg");
          if (uddg) url = uddg; // already decoded by URLSearchParams
        } catch { /* keep href */ }
      }

      if (url.startsWith("http") && title) {
        results.push({ url, title, snippet: snippets[i] ?? "" });
      }
      i++;
    }

    return results;
  } catch (err) {
    logger.warn("[webSearch] DDG fetch failed", { query: query.slice(0, 50), error: String(err) });
    return [];
  }
}

// Main: discover all relevant URLs for a competitor
// Primary: Groq LLM (knows real URLs for known companies + constructs likely ones for others)
// Fallback: DDG HTML search
export async function discoverCompetitorUrls(
  companyName: string,
  baseUrl: string,
  maxResults = 15
): Promise<DiscoveredUrl[]> {
  let domain = baseUrl;
  try { domain = new URL(baseUrl).hostname.replace(/^www\./, ""); } catch { /* keep */ }

  logger.info("[webSearch] Starting URL discovery", { companyName, domain });

  const seen = new Set<string>();
  let all: DiscoveredUrl[] = [];

  // Primary: Groq-powered discovery (fast, accurate, no rate limits)
  const groqResults = await discoverUrlsWithGroq(companyName, domain);
  for (const r of groqResults) {
    if (!seen.has(r.url)) {
      seen.add(r.url);
      all.push(r);
    }
  }

  // Fallback: DDG search if Groq returned too few results
  if (all.length < 5) {
    logger.info("[webSearch] Groq returned few results, trying DDG fallback", { count: all.length });
    const queries = buildSearchQueries(companyName, domain);
    for (const query of queries.slice(0, 4)) { // only 4 queries to avoid rate limits
      const results = await fetchDDGResults(query);
      for (const r of results) {
        if (seen.has(r.url) || shouldSkip(r.url)) continue;
        seen.add(r.url);
        const isExternal = !r.url.includes(domain);
        const category = categorizeUrl(r.url, r.title, r.snippet);
        const score = CATEGORY_SCORE[category] + (isExternal ? 0 : 1);
        all.push({ url: r.url, title: r.title, snippet: r.snippet, category, score, isExternal });
      }
      await new Promise(r => setTimeout(r, 500));
    }
  }

  // Always ensure the company's own homepage is included
  if (!seen.has(baseUrl)) {
    all.push({ url: baseUrl, title: companyName, snippet: "Company homepage", category: "other", score: 5, isExternal: false });
  }

  // Sort by score desc
  all.sort((a, b) => b.score - a.score);

  // Keep diversity: no more than N per category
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
    source: groqResults.length > 0 ? "groq" : "ddg",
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
