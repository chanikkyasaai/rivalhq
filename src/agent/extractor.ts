// ─────────────────────────────────────────────────────────────
// RivalHQ — Goal Templates & URL Discovery
// ─────────────────────────────────────────────────────────────

import type { DataSource } from "../types/index.js";

export const GOALS: Record<string, string> = {
  pricing: `Navigate to this pricing page and extract the plan names and prices EXACTLY as shown.
DO NOT interact with any sliders, toggles, or team-size inputs — just read what is visible on first load.
Return JSON:
{
  "tiers": [{ "name": string, "price": number|null, "currency": "USD", "billing_period": "monthly"|"annual"|"per-seat", "features": string[] }],
  "has_free_tier": boolean,
  "has_free_trial": boolean,
  "pricing_model": "per-seat"|"usage"|"flat"|"freemium"|"contact"
}
If price says "Contact us" or "Custom", set price: null. Include ALL tiers visible. Stop after extracting — do not navigate away.`,

  jobs: `Navigate to this careers page and extract job posting data visible on the current page.
DO NOT paginate through all jobs — just extract what's visible and any total count shown.
Return JSON:
{
  "total_open_roles": number,
  "is_actively_hiring": boolean,
  "hiring_areas": ["Engineering", "Sales", "ML/AI", "Product"],
  "notable_roles": ["string"]
}
If a total job count is displayed anywhere on the page, use that number. If no count is shown, count visible listings. Stop after first page — do not navigate further.`,

  changelog: `Navigate to this changelog or releases page and extract recent updates.
Return as JSON:
{
  "recent_releases": [{ "title": string, "date": string, "type": "feature"|"fix"|"improvement"|"unknown", "summary": string }],
  "release_velocity": number,
  "recent_focus_areas": string[]
}
Extract up to 15 most recent entries. Estimate release_velocity as releases per month.
Infer focus_areas from what types of things are being built (e.g., "AI features", "Enterprise", "Performance").`,

  reviews_g2: `Search for this company on G2.com and extract their review summary.
The URL will be a G2 search page. Find the company listing and extract:
{
  "platform": "g2",
  "overall_score": number|null,
  "total_reviews": number|null,
  "top_praises": string[],
  "top_complaints": string[],
  "sentiment": "positive"|"mixed"|"negative"
}
Extract the top 5 things users praise and top 5 complaints from visible reviews.`,

  reviews_trustpilot: `Extract review data from this Trustpilot page.
{
  "platform": "trustpilot",
  "overall_score": number|null,
  "total_reviews": number|null,
  "top_praises": string[],
  "top_complaints": string[],
  "sentiment": "positive"|"mixed"|"negative"
}
Extract the top 5 things users praise and top 5 complaints from visible reviews.`,

  blog: `Navigate to this blog or news section and extract the most recent posts.
Return as JSON:
{
  "recent_posts": [{ "title": string, "date": string, "url": string, "summary": string }],
  "posting_frequency": "daily"|"weekly"|"monthly"|"irregular",
  "focus_areas": string[]
}
Extract up to 10 most recent posts. Infer focus_areas from post topics (e.g. "AI features", "Enterprise", "Integrations", "Customer Stories").`,

  news: `Search this page for recent news and press coverage about the company.
Return as JSON:
{
  "recent_news": [{ "headline": string, "source": string, "date": string, "summary": string, "sentiment": "positive"|"neutral"|"negative" }],
  "total_found": number,
  "overall_sentiment": "positive"|"mixed"|"negative",
  "key_themes": string[]
}
Extract up to 10 recent articles. Focus on funding rounds, product launches, partnerships, leadership changes, controversies. key_themes should capture what's happening (e.g. "Series B funding", "Market expansion", "Layoffs").`,

  reddit: `Search this Reddit page for discussions and mentions of the company. Extract honest community sentiment.
Return as JSON:
{
  "subreddits_found": string[],
  "total_mentions": number,
  "top_praises": string[],
  "top_complaints": string[],
  "sentiment": "positive"|"mixed"|"negative",
  "notable_threads": string[]
}
Look for authentic user opinions — praise, complaints, comparisons to alternatives, and feature requests. notable_threads should list thread titles only.`,

  producthunt: `Find this company's product on Product Hunt and extract data.
Return as JSON:
{
  "product_name": string,
  "tagline": string,
  "upvotes": number|null,
  "reviews_count": number|null,
  "rating": number|null,
  "top_praises": string[],
  "top_complaints": string[],
  "featured_in": string[],
  "launch_date": string|null
}
If multiple products found, pick the main/most upvoted one. Extract up to 5 praises and 5 complaints from visible reviews.`,

  crunchbase: `Find this company on Crunchbase and extract funding and company data.
Return as JSON:
{
  "funding_total": string|null,
  "funding_rounds": [{"round": string, "amount": string|null, "date": string|null, "investors": string[]}],
  "employee_count": string|null,
  "founded_year": number|null,
  "headquarters": string|null,
  "key_investors": string[],
  "revenue_range": string|null
}
Extract all visible funding rounds. If data is behind a paywall, extract whatever is publicly visible.`,

  linkedin_company: `Visit this LinkedIn company page and extract company information.
Return as JSON:
{
  "followers": number|null,
  "employee_count": string|null,
  "recent_posts": [{"text": string, "engagement": string}],
  "specialties": string[],
  "recent_activity_themes": string[]
}
Extract up to 5 recent posts. recent_activity_themes describes what they post about (e.g., "product launches", "hiring", "customer wins").`,

  features: `Navigate to this product features, solutions, or capabilities page and extract competitive intelligence.
Return ONLY this JSON:
{
  "key_features": string[],
  "positioning_angles": string[],
  "target_segments": string[],
  "differentiators": string[],
  "missing_features": string[]
}
key_features: all major product capabilities listed. positioning_angles: HOW they describe/frame their product. target_segments: which customer types/sizes/industries they emphasize. differentiators: what they claim makes them unique. missing_features: capabilities their competitors commonly have that appear absent from this page.`,

  customers: `Navigate to this customers, case studies, or social proof page and extract who uses this product.
Return ONLY this JSON:
{
  "industries": string[],
  "company_sizes": string[],
  "notable_customers": string[],
  "use_cases": string[],
  "quoted_outcomes": string[]
}
industries: all industry verticals represented. company_sizes: SMB/mid-market/enterprise signals. notable_customers: recognizable brand names. use_cases: specific problems solved (from case study titles/summaries). quoted_outcomes: specific ROI/metric claims from testimonials.`,

  integrations: `Navigate to this integrations, marketplace, or apps page and extract ecosystem data.
Return ONLY this JSON:
{
  "total_integrations": number|null,
  "categories": string[],
  "key_integrations": string[],
  "has_native_integrations": boolean
}
total_integrations: count shown on page or estimate. categories: integration types (CRM, Analytics, Payments, etc.). key_integrations: major platform names (Salesforce, HubSpot, Slack, etc.). has_native_integrations: true if they have built-in/native integrations vs only Zapier/webhook.`,
};

// Browser profile to use per source
export const BROWSER_PROFILE: Record<string, "lite" | "stealth"> = {
  pricing: "lite",
  jobs: "lite",
  changelog: "lite",
  reviews_g2: "stealth",
  reviews_trustpilot: "stealth",
  twitter: "stealth",
  linkedin: "stealth",
  blog: "lite",
  news: "stealth",
  reddit: "stealth",
  producthunt: "stealth",
  crunchbase: "stealth",
  linkedin_company: "stealth",
  features: "lite",
  customers: "lite",
  integrations: "lite",
};

export function buildGoal(source: DataSource): string {
  return GOALS[source] ?? `Extract all relevant data from this page and return it as JSON.`;
}

export function getBrowserProfile(source: DataSource): "lite" | "stealth" {
  return BROWSER_PROFILE[source] ?? "lite";
}

/**
 * Guess the URL for a given source type from the competitor's base URL.
 * Falls back to external review platforms where needed.
 */
export function getSourceUrl(baseUrl: string, source: DataSource, companyName: string): string {
  const encodedName = encodeURIComponent(companyName);
  // Use domain for review-site searches — more reliable than company name (avoids suffix garbage)
  let domain = baseUrl;
  try { domain = new URL(baseUrl).hostname.replace(/^www\./, ""); } catch { /* keep baseUrl */ }
  const encodedDomain = encodeURIComponent(domain);

  switch (source) {
    case "pricing":
      return `${baseUrl}/pricing`;

    case "jobs":
      return `${baseUrl}/careers`;

    case "changelog":
      return `${baseUrl}/changelog`;

    case "reviews_g2":
      return `https://www.g2.com/search#q=${encodedDomain}`;

    case "reviews_trustpilot":
      return `https://www.trustpilot.com/search?query=${encodedDomain}`;

    case "twitter":
      return `https://twitter.com/search?q=${encodedName}&f=live`;

    case "linkedin":
      return `https://www.linkedin.com/company/${encodedName.toLowerCase().replace(/%20/g, "-")}`;

    case "blog":
      return `${baseUrl}/blog`;

    case "news":
      return `https://news.google.com/search?q=${encodedName}+company&hl=en`;

    case "reddit":
      return `https://www.reddit.com/search/?q=${encodedName}&sort=new`;

    case "producthunt":
      return `https://www.producthunt.com/search?q=${encodedName}`;

    case "crunchbase":
      return `https://www.crunchbase.com/search/organizations/field/organizations/facet_ids/company?q=${encodedName}`;

    case "linkedin_company":
      return `https://www.linkedin.com/company/${encodedName.toLowerCase().replace(/%20/g, "-")}`;

    case "features":
      return `${baseUrl}/features`;
    case "customers":
      return `${baseUrl}/customers`;
    case "integrations":
      return `${baseUrl}/integrations`;

    default:
      return baseUrl;
  }
}
