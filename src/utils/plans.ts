// ─────────────────────────────────────────────────────────────
// RivalHQ — Plan Definitions & Recommendation Logic
// ─────────────────────────────────────────────────────────────

export const PLANS = {
  starter: {
    id: "starter",
    name: "Starter",
    price_monthly: 99,
    price_annual: 79,
    competitors_limit: 3,
    sources: ["pricing", "jobs", "changelog", "reviews_g2", "reviews_trustpilot"],
    auto_scan_frequency: "weekly",
    history_days: 90,
    seats: 1,
    battle_cards: true,
    slack_alerts: false,
    pdf_export: true,
    context_docs: true,
    sso: false,
    crm_integrations: false,
  },
  growth: {
    id: "growth",
    name: "Growth",
    price_monthly: 299,
    price_annual: 239,
    competitors_limit: 10,
    sources: [
      "pricing",
      "jobs",
      "changelog",
      "reviews_g2",
      "reviews_trustpilot",
      "twitter",
      "linkedin",
      "seo",
    ],
    auto_scan_frequency: "daily",
    history_days: -1,
    seats: 5,
    battle_cards: true,
    slack_alerts: true,
    pdf_export: true,
    context_docs: true,
    sso: false,
    crm_integrations: false,
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    price_monthly: null,
    price_annual: null,
    competitors_limit: -1,
    sources: "all" as const,
    auto_scan_frequency: "realtime",
    history_days: -1,
    seats: -1,
    battle_cards: true,
    slack_alerts: true,
    pdf_export: true,
    context_docs: true,
    sso: true,
    crm_integrations: true,
  },
} as const;

export type PlanId = keyof typeof PLANS;

export function recommendPlan(competitorCount: number, _crowdingScore: number): PlanId {
  // NEVER return free — minimum is always starter
  if (competitorCount <= 3) return "starter";
  if (competitorCount <= 10) return "growth";
  return "enterprise";
}
