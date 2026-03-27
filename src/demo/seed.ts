// ─────────────────────────────────────────────────────────────
// RivalHQ — Demo Mode Seed Data
// NimbleHR competing against Rippling, Gusto, Lattice
// ─────────────────────────────────────────────────────────────

import type { CompetitorAnalysis, LandscapeAssessment, MarketAnalysis, DepartmentBriefs, SelfAnalysis, KnowledgeEntry } from "../types/index.js";
import type { TrendSignal } from "../agent/trendAnalyzer.js";
import type { PositioningMatrix } from "../agent/icpPositioning.js";

// ── Mirror Intelligence (Self-Analysis) ───────────────────────
// Populated after "Analyze My Company" runs.
// Injected as context into every future competitor synthesis call.

export const DEMO_SELF_ANALYSIS: SelfAnalysis = {
  key_differentiators: [
    "2-day onboarding vs 2-week industry average",
    "Dedicated human support included in all plans",
    "No setup fees or annual lock-in required",
    "Clean, minimal UX — no certification needed to operate",
  ],
  market_vulnerabilities: [
    "No SSO or SCIM — mentioned in 34% of G2 reviews as blocking enterprise deals",
    "Payroll supports US only — loses any company with a Canada or UK team",
    "No native Slack integration — losing prospects to Rippling's Workflow Automator",
    "Reporting module is the #1 complaint — limited export options vs competitors",
  ],
  competitive_moats: [
    "Speed of implementation — structurally faster because architecture is startup-first, not enterprise-adapted",
    "Support response time under 4 hours — incumbents route to ticket queues",
    "Pricing transparency — no hidden per-module fees, single page, no sales call required",
  ],
  customer_perception_summary:
    "Simple and effective for small teams, but limited as you grow. Customers love how fast it's up and running — but hit walls around reporting, integrations, and multi-country payroll by the time they reach 80 people.",
  generated_at: "2025-03-01T09:00:00Z",
};

export const DEMO_COMPANY = {
  id: "demo-company",
  name: "NimbleHR",
  url: "https://nimblehr.io",
  description: "Lightweight HR software for fast-growing startups — onboarding, payroll, and PTO in one place",
  target_market: "Startups 10–200 employees, US",
  key_strengths: ["fast onboarding", "clean UX", "startup-friendly pricing"],
  self_analysis: DEMO_SELF_ANALYSIS,
};

export const DEMO_COMPETITORS = [
  { id: "demo-rippling", company_name: "Rippling", base_url: "https://rippling.com", sources: ["pricing", "jobs", "changelog", "reviews_g2"] },
  { id: "demo-gusto", company_name: "Gusto", base_url: "https://gusto.com", sources: ["pricing", "jobs", "reviews_trustpilot"] },
  { id: "demo-lattice", company_name: "Lattice", base_url: "https://lattice.com", sources: ["pricing", "jobs", "changelog"] },
];

const RIPPLING_RESULT: CompetitorAnalysis = {
  competitor_id: "demo-rippling",
  competitor_name: "Rippling",
  base_url: "https://rippling.com",
  scan_id: "scan-demo-rippling",
  summary: "Rippling is aggressively expanding into SMB with a new $8/user/mo entry tier and 40+ engineering hires suggesting a major product push. Their free trial extension to 30 days poses a direct acquisition threat to your pipeline.",
  signals: [
    {
      type: "pricing_change",
      title: "New $8/user/mo entry tier — direct pricing threat",
      description: "Rippling launched 'Rippling Essentials' at $8/user/mo, matching NimbleHR's pricing exactly. This removes your price advantage for deals under 50 seats.",
      severity: "critical",
      evidence: ["rippling.com/pricing shows new Essentials tier since Feb 2025", "Trial extended from 14 to 30 days"],
      recommended_action: "Lead with implementation speed (you onboard in 2 days, Rippling takes 2 weeks) and dedicated support. Add a competitor page targeting 'Rippling alternative'.",
      relevant_to_you: true,
    },
    {
      type: "aggressive_hiring",
      title: "40 ML/AI engineering hires — product acceleration",
      description: "Rippling posted 40+ ML/AI engineering roles in Q1. Historical pattern: major feature releases 90 days after hiring spikes.",
      severity: "high",
      evidence: ["42 ML/AI roles on careers.rippling.com", "Roles include 'AI Payroll Automation Lead' and 'NLP Engineer, HR Insights'"],
      recommended_action: "Accelerate your own AI roadmap. Position NimbleHR's 'smart onboarding' feature in your next release notes.",
      relevant_to_you: true,
    },
    {
      type: "product_acceleration",
      title: "Partnership with Stripe for integrated payroll",
      description: "Rippling quietly launched Stripe-native payroll processing, making them a stronger option for Stripe-first startups.",
      severity: "medium",
      evidence: ["Blog post: 'Run payroll inside your Stripe dashboard' — March 2025"],
      recommended_action: "Add a Stripe integration to your roadmap. Announce it before Rippling heavily markets this — early mover advantage remains.",
      relevant_to_you: true,
    },
    {
      type: "customer_dissatisfaction",
      title: "G2 reviews trending negative on customer support",
      description: "Rippling's G2 support score dropped from 4.2 to 3.7 in 3 months — 63 reviews mention 'slow support' and 'hard to reach a human'.",
      severity: "high",
      evidence: ["G2 rating: 4.1/5 (3,847 reviews)", "Support subcategory: 3.7/5", "NPS score down 12 points YoY"],
      recommended_action: "Add '2-hour human support SLA' to all sales materials. This is your clearest differentiator right now.",
      relevant_to_you: true,
    },
  ],
  battle_card: {
    their_strengths: [
      "All-in-one platform (HR + IT + Finance)",
      "Enterprise integrations (200+ apps)",
      "Strong brand recognition",
      "Deep Stripe/fintech integration",
    ],
    their_weaknesses: [
      "Slow, hard-to-reach support (G2 3.7/5)",
      "Complex setup — average 2-week onboarding",
      "Overkill for < 50 employees",
      "Pricing jumps sharply above Essentials tier",
    ],
    how_you_win: [
      "We onboard in 2 days, not 2 weeks",
      "Direct human support with 2h SLA vs their ticketing queue",
      "Purpose-built for startups — no enterprise bloat",
      "Flat pricing — no per-module fees at scale",
    ],
    watch_out_for: [
      "Their 30-day free trial now matches yours",
      "Essentials tier will appear in your competitive deals",
      "Stripe-native payroll may steal fintech startups",
    ],
    proof_points: [
      "\"We switched from Rippling — setup took 2 days instead of 3 weeks\" — CEO, 45-person fintech",
      "\"Every support ticket gets a real person in under 2 hours\" — COO, Series A startup",
      "\"Rippling quoted us $28k/yr. NimbleHR is $7.2k.\" — Founder, Seed stage",
    ],
  },
  intelligence: {
    competitor_id: "demo-rippling",
    competitor_name: "Rippling",
    base_url: "https://rippling.com",
    extracted_at: "2025-03-07T10:00:35Z",
    pricing: {
      pricing_model: "per_seat",
      has_free_tier: false,
      trial_days: 30,
      tiers: [
        { name: "Essentials", price_monthly: 8, price_annual: 6, currency: "USD", features: ["HR core", "Payroll", "Benefits"], is_custom: false },
        { name: "Professional", price_monthly: 16, price_annual: 13, currency: "USD", features: ["Everything Essentials", "IT management", "200+ integrations"], is_custom: false },
        { name: "Enterprise", price_monthly: null, price_annual: null, currency: "USD", features: ["Custom workflows", "Dedicated CSM", "SLA"], is_custom: true },
      ],
    },
    jobs: {
      total_open_roles: 187,
      is_actively_hiring: true,
      department_breakdown: { Engineering: 89, Sales: 42, "ML/AI": 40, Marketing: 16 },
      notable_roles: ["AI Payroll Automation Lead", "NLP Engineer HR Insights", "VP Sales EMEA"],
    },
    changelog: {
      release_velocity: 8,
      recent_focus_areas: ["AI automation", "payroll", "integrations"],
      recent_releases: [
        { title: "AI-powered expense categorization", date: "Mar 2025", type: "feature", summary: "Automatically categorizes expenses using ML" },
        { title: "Stripe payroll integration beta", date: "Feb 2025", type: "feature", summary: "Run payroll directly inside Stripe dashboard" },
        { title: "30-day free trial extended", date: "Jan 2025", type: "improvement", summary: "Extended trial period across all plans" },
      ],
    },
    reviews: {
      platform: "g2",
      overall_score: 4.1,
      total_reviews: 3847,
      sentiment: "mixed",
      top_complaints: ["Customer support is slow", "Overly complex for small teams", "Expensive when you add modules"],
      top_praises: ["All-in-one solution", "Strong integration library", "Reliable payroll"],
    },
  },
  data_blocks: [
    { source: "pricing", status: "complete", confidence: "high", items_found: 3, url_used: "https://rippling.com/pricing", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "jobs", status: "complete", confidence: "high", items_found: 187, url_used: "https://rippling.com/careers", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "changelog", status: "partial", confidence: "medium", items_found: 3, url_used: "https://rippling.com/changelog", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "reviews_g2", status: "complete", confidence: "high", items_found: 5, url_used: "https://www.g2.com/search#q=Rippling", fetched_at: "2025-03-07T10:00:35Z" },
  ],
  completeness_score: 74,
  completeness_tier: "sufficient",
  change_report: {
    scan_id: "demo-scan-rippling",
    compared_to_scan_id: "demo-scan-rippling-prev",
    compared_to_date: "2025-02-21T10:00:00Z",
    days_since_last_scan: 14,
    pricing_changes: [
      {
        type: "tier_added",
        tier_name: "Rippling Flex",
        description: `New pricing tier "Rippling Flex" added at $16/mo`,
        significance: "high",
      },
      {
        type: "price_changed",
        tier_name: "Platform",
        old_value: "$8/mo",
        new_value: "$10/mo",
        description: `"Platform" price increased from $8 to $10/mo`,
        significance: "high",
      },
    ],
    hiring_delta: 42,
    hiring_delta_pct: 29,
    new_releases: [
      { title: "Rippling Analytics 2.0", date: "2025-03-04", type: "feature", summary: "Rebuilt analytics dashboard with real-time workforce insights and custom report builder." },
      { title: "Slack & Teams deep integration", date: "2025-02-28", type: "feature", summary: "Native identity sync with Slack and Microsoft Teams — auto-deprovision on termination." },
    ],
    review_score_delta: -0.4,
    change_score: 72,
    headline: "2 pricing changes · Hiring up 29% · 2 new releases · Reviews dropped 0.4",
    has_significant_changes: true,
  },
  department_briefs: {
    sales: {
      role: "sales",
      headline: "What Sales needs to know about Rippling right now",
      key_points: [
        "Rippling just raised prices on their Platform tier from $8 to $10/mo — use this in deals: NimbleHR is 40% cheaper for the same core HR features",
        "They added a 'Rippling Flex' tier at $16/mo — signals they're trying to capture the mid-market we already own",
        "187 open engineering roles means their product is still in flux — customers are nervous about change",
        "G2 reviews dropped 0.4 points — top complaint is 'too complex for small teams', which is exactly our pitch",
        "Counter-objection: when prospects say 'Rippling does more', ask if they need IT management or just great HR — Rippling bundles what most startups don't need",
      ],
      talking_points: [
        "Rippling just raised their prices again — companies our size are switching because they're paying for enterprise features they'll never use.",
        "We've helped 3 companies move from Rippling in the last 6 months — setup took under a week and they cut their HR software spend by 35%.",
        "Their own G2 reviews flag complexity as the #1 complaint. Our customers tell us they were live in 2 days.",
      ],
      watch_out_for: [
        "Rippling may offer steep discounts late in deals — they have the runway to subsidize. Hold firm on value, not price.",
        "Their Slack/Teams deep integration is genuinely strong — if the prospect is IT-led, this may matter more than HR ease-of-use.",
      ],
    },
    product: {
      role: "product",
      headline: "What Product needs to know about Rippling's trajectory",
      key_points: [
        "Rippling shipped Analytics 2.0 with real-time workforce insights — we don't have custom reporting yet, this is an active gap",
        "Native identity sync with Slack/Teams (auto-deprovision on termination) is a feature segment wants — evaluate for Q3 roadmap",
        "187 open engineering roles signals 3-5 major features inbound over the next 6 months",
        "Their pricing model is getting more complex (now 3 tiers + add-ons) — opportunity for us to stay simple and make that a product differentiator",
        "Customers complain Rippling is 'overly complex for small teams' — double down on our onboarding simplicity in product decisions",
      ],
      talking_points: [
        "Rippling's Analytics 2.0 launch confirms that custom workforce reporting is becoming a table-stakes feature — we should prioritize this.",
        "Their Slack/Teams integration with auto-deprovision is a genuine product capability gap for us worth evaluating.",
      ],
      watch_out_for: [
        "With 187 eng hires in motion, expect Rippling to ship aggressively in H2 — we need to ship faster on our top differentiated features.",
        "If we add complexity to match their feature set, we lose our positioning — be selective about what we build.",
      ],
    },
    marketing: {
      role: "marketing",
      headline: "How to position NimbleHR against Rippling in the market",
      key_points: [
        "Rippling's price increase is a campaign moment — 'Still paying Rippling prices?' messaging is timely and accurate",
        "Their G2 score dropped — a comparison landing page against Rippling highlighting simplicity and value would convert",
        "They're going upmarket with 'Rippling Flex' — our startup/SMB positioning has room to sharpen around '10–200 employee companies'",
        "Their content strategy focuses on enterprise HR — we can own 'HR for startups' in SEO and thought leadership",
        "Their support complaints are real — 'Onboarding in days, not months' is a credible differentiator to lead with",
      ],
      talking_points: [
        "Rippling raised prices and added complexity — we're doubling down on simplicity and startup-friendly pricing.",
        "Their customers say setup takes months. Our customers say they were live in a week. That's the message.",
      ],
      watch_out_for: [
        "Rippling has significant marketing budget — they can outspend on paid search. Focus on content and community where we have organic advantage.",
        "Don't position purely on price — they can undercut if they choose. Lead with speed-to-value and fit for startups.",
      ],
    },
    leadership: {
      role: "leadership",
      headline: "Strategic threat assessment: Rippling vs NimbleHR",
      key_points: [
        "Rippling is moving downmarket with new Flex tier — they are now directly competing for our core 10–200 employee segment",
        "47 engineering hires + 2 major releases in 2 weeks signals they have the capital to accelerate — this is an actively funded competitor",
        "Price increase on existing tiers creates a 6-month churn window in their customer base — opportunity for targeted acquisition campaigns",
        "Their G2 score declining while ours grows is a strategic signal we should capture in investor and sales materials",
        "Threat level: HIGH — Rippling entering our segment with capital and distribution is the most significant competitive pressure we face",
      ],
      talking_points: [
        "Rippling is our #1 competitive threat — they're moving into our market with their Flex tier while raising prices on existing customers.",
        "Their price increase and G2 score decline give us a 6-month window to accelerate acquisition from their frustrated customers.",
      ],
      watch_out_for: [
        "If Rippling acquires or builds a lightweight product specifically for startups, our differentiation narrows significantly.",
        "Their hiring surge in engineering suggests major product announcements in H2 — we need to stay close to their roadmap.",
      ],
    },
    customer_success: {
      role: "customer_success",
      headline: "How to retain customers considering Rippling and win back those who left",
      key_points: [
        "Rippling's top G2 complaints — 'slow support', 'too complex', 'expensive for small teams' — are exactly why customers stay with us",
        "Their price increase (Platform $8 → $10/mo + Rippling Flex at $16/mo) means customers who switched to them may regret it — contact churned accounts",
        "Any customer evaluating Rippling should hear: Rippling's setup typically takes 1–3 months; ours averages under a week",
        "If a customer mentions the Slack/Teams auto-deprovision feature, ask if they have a dedicated IT team — if not, the feature may be overkill",
        "Rippling's 'overly complex for small teams' complaint is a churn driver for them — proactively ask customers if NimbleHR feels simple enough as they grow",
      ],
      talking_points: [
        "We've seen customers move to Rippling for the feature breadth and come back 6 months later because the complexity wasn't worth it for a team their size.",
        "Rippling just raised their prices — if you're ever approached by them, I want to make sure you have the full picture on total cost of ownership.",
      ],
      watch_out_for: [
        "Customers with IT complexity needs (Slack/Teams provisioning, device management) may find Rippling's bundle genuinely compelling — flag these accounts for engineering roadmap review.",
        "Rippling is offering steep discounts in competitive deals — if a customer brings up a Rippling quote, escalate quickly before they sign.",
      ],
    },
    generated_at: "2025-03-07T11:30:00Z",
  } satisfies DepartmentBriefs,
  positioning_matrix: {
    competitor_id: "demo-rippling",
    competitor_name: "Rippling",
    win_conditions: [
      {
        segment: "10-50 seat SaaS startups with Stripe/Notion/Linear stack, seed to Series A",
        reason: "Rippling's 2-week onboarding and enterprise complexity is overkill. NimbleHR deploys in 2 days with zero training required.",
        proof_point: "We get you running in 2 days — Rippling averages 2 weeks just for the kickoff call. If you need payroll live before your next pay cycle, we're the only option.",
        confidence: "high",
      },
      {
        segment: "Companies switching from Gusto due to billing errors, 20-100 employees",
        reason: "Gusto refugees are actively looking. We're the 'Gusto but better support' answer with comparable pricing.",
        proof_point: "We've onboarded 40+ companies this quarter who came from Gusto. Our payroll accuracy SLA is 99.9% — we put it in the contract.",
        confidence: "high",
      },
      {
        segment: "Non-technical founders who need HR done without an HR team",
        reason: "Rippling requires a certified admin for setup. NimbleHR is self-serve by design.",
        proof_point: "You don't need to hire an HR ops person to use us. Rippling recommends a full-time admin for their platform.",
        confidence: "medium",
      },
    ],
    loss_conditions: [
      {
        segment: "Companies >200 employees requiring SCIM/SSO, SOC 2, or HIPAA compliance",
        reason: "We don't have SSO, SCIM, or compliance certifications. IT/security will block us at 200+ seats.",
        risk_level: "high",
        mitigation: "Qualify hard on IT security requirements in discovery. If SSO is required, disengage early — don't waste 3 weeks of sales cycle.",
      },
      {
        segment: "Companies with employees in Canada, UK, or EU needing multi-country payroll",
        reason: "We're US-only payroll. Rippling handles 50+ countries. This is a hard product gap.",
        risk_level: "high",
        mitigation: "Ask 'where are your employees located?' in the first call. If international, refer to a partner and exit gracefully — it builds trust for the domestic split.",
      },
      {
        segment: "CFO-led evaluations at 150+ seat companies prioritizing Slack Workflow Automator integration",
        reason: "Rippling's native Slack/Teams identity sync is a real differentiator for ops-heavy companies. We require a Zapier workaround.",
        risk_level: "medium",
        mitigation: "Lead with support quality and onboarding speed. Slack integration is on our roadmap — offer beta access commitment to close.",
      },
    ],
    positioning_summary: "NimbleHR wins consistently against Rippling in 10-100 seat startups on US payroll who need to be operational in days, not weeks — especially companies migrating from Gusto. We lose definitively when SSO, SCIM, multi-country payroll, or compliance certifications are hard requirements.",
    generated_at: "2025-03-07T11:30:00Z",
  } satisfies PositioningMatrix,
  trend_signals: [
    {
      type: "pricing_pattern",
      title: "Pricing changed 3× in the last 4 scans",
      description: "Rippling has modified their pricing in 3 of the last 4 scan cycles. Repeated pricing changes signal an active GTM strategy test — testing price elasticity across segments. Expect a major pricing restructure targeting SMB by Q3.",
      evidence: ["Scan 1: tier_added — Rippling Essentials at $8/mo", "Scan 2: price_changed — Platform $8 → $10/mo", "Scan 3: tier_added — Rippling Flex at $16/mo"],
      scan_count: 4,
      confidence: "high",
      severity: "critical",
    } satisfies TrendSignal,
    {
      type: "hiring_acceleration",
      title: "Sustained hiring acceleration: +89 roles over 3 scans",
      description: "Rippling has consistently added headcount across the last 3 scan cycles. This sustained hiring pattern signals an active investment phase. Expect product or market expansion — particularly in AI-assisted HR and enterprise sales — within 2 quarters.",
      evidence: ["Scan 1: +18 roles (Engineering-heavy)", "Scan 2: +29 roles (ML/AI focus)", "Scan 3: +42 roles (ML/AI + Enterprise Sales)"],
      scan_count: 3,
      confidence: "high",
      severity: "high",
    } satisfies TrendSignal,
    {
      type: "signal_escalation",
      title: "Recurring enterprise_push: 3 scans showing this signal",
      description: "The \"Enterprise Push\" signal has appeared in 3 consecutive scan cycles for Rippling. This is no longer a one-time observation — it is an established strategic direction. NimbleHR's enterprise readiness (SSO, SCIM, compliance) must be addressed urgently.",
      evidence: ["Current: \"Enterprise Solutions Engineer roles up 60%\"", "Also flagged in 2 previous scan(s)"],
      scan_count: 3,
      confidence: "high",
      severity: "critical",
    } satisfies TrendSignal,
  ],
};

const GUSTO_RESULT: CompetitorAnalysis = {
  competitor_id: "demo-gusto",
  competitor_name: "Gusto",
  base_url: "https://gusto.com",
  scan_id: "scan-demo-gusto",
  summary: "Gusto remains strong in payroll-first SMBs but shows weak hiring signals and no major product updates in 4 months. This is your window to steal their customers.",
  signals: [
    {
      type: "product_acceleration",
      title: "No major releases in 4 months — product slowdown",
      description: "Gusto's changelog shows only bug fixes since November 2024. No new features shipped.",
      severity: "medium",
      evidence: ["Last feature release: 'Benefits enrollment improvements' — Nov 2024", "14 patch releases since then"],
      recommended_action: "Target Gusto customers asking for features they haven't shipped. Their community forum is full of onboarding automation requests.",
      relevant_to_you: true,
    },
    {
      type: "customer_dissatisfaction",
      title: "Trustpilot score dropped to 2.9/5",
      description: "Gusto's Trustpilot rating has fallen sharply. Primary complaints: billing errors and slow support.",
      severity: "high",
      evidence: ["Trustpilot 2.9/5 (1,203 reviews)", "41% of recent reviews are 1-star", "Top complaint: 'Payroll error took 3 weeks to fix'"],
      recommended_action: "Create a 'Switching from Gusto' landing page. Target disgruntled customers with your accuracy and support guarantees.",
      relevant_to_you: true,
    },
  ],
  battle_card: {
    their_strengths: ["Payroll-first reputation", "Strong accountant network", "Simple pricing"],
    their_weaknesses: ["Product stagnation", "Poor Trustpilot rating (2.9)", "Limited onboarding tools"],
    how_you_win: ["Full onboarding suite vs Gusto's payroll-only focus", "Better support reputation", "Modern UX"],
    watch_out_for: ["Accountant referral network is sticky"],
    proof_points: ["\"Gusto is just payroll. NimbleHR does payroll plus everything else.\" — HR Manager, 80-person startup"],
  },
  intelligence: {
    competitor_id: "demo-gusto",
    competitor_name: "Gusto",
    base_url: "https://gusto.com",
    extracted_at: "2025-03-07T10:00:35Z",
    pricing: {
      pricing_model: "per_seat",
      has_free_tier: false,
      trial_days: null,
      tiers: [
        { name: "Simple", price_monthly: 40, price_annual: 40, currency: "USD", features: ["Payroll", "Basic HR"], is_custom: false },
        { name: "Plus", price_monthly: 80, price_annual: 80, currency: "USD", features: ["Everything Simple", "HR tools", "Onboarding"], is_custom: false },
        { name: "Premium", price_monthly: null, price_annual: null, currency: "USD", features: ["Full suite + dedicated support"], is_custom: true },
      ],
    },
    jobs: { total_open_roles: 34, is_actively_hiring: false, department_breakdown: { Engineering: 18, Sales: 10, Marketing: 6 }, notable_roles: [] },
    changelog: {
      release_velocity: 2,
      recent_focus_areas: ["bug fixes", "compliance"],
      recent_releases: [
        { title: "W-2 filing improvements", date: "Feb 2025", type: "fix", summary: "Fixed edge cases in multi-state W-2 generation" },
      ],
    },
    reviews: {
      platform: "trustpilot",
      overall_score: 2.9,
      total_reviews: 1203,
      sentiment: "negative",
      top_complaints: ["Payroll errors take weeks to fix", "Customer service unreachable", "Billing mistakes"],
      top_praises: ["Simple interface", "Good for basic payroll", "Accountant integration works well"],
    },
  },
  data_blocks: [
    { source: "pricing", status: "complete", confidence: "high", items_found: 3, url_used: "https://gusto.com/product/pricing", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "jobs", status: "complete", confidence: "high", items_found: 34, url_used: "https://gusto.com/about/careers", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "reviews_trustpilot", status: "complete", confidence: "high", items_found: 5, url_used: "https://www.trustpilot.com/search?query=Gusto", fetched_at: "2025-03-07T10:00:35Z" },
  ],
  completeness_score: 65,
  completeness_tier: "sufficient",
};

const LATTICE_RESULT: CompetitorAnalysis = {
  competitor_id: "demo-lattice",
  competitor_name: "Lattice",
  base_url: "https://lattice.com",
  scan_id: "scan-demo-lattice",
  summary: "Lattice is a performance management tool, not a direct competitor — but they're expanding into HR features. Watch their compensation module launch next quarter.",
  signals: [
    {
      type: "market_expansion",
      title: "Compensation module launch — entering your space",
      description: "Lattice announced 'Compensation' launching Q2 2025, moving them closer to full-stack HR.",
      severity: "medium",
      evidence: ["Product roadmap blog: 'Compensation coming Q2 2025'", "3 Compensation Engineer hires in past 60 days"],
      recommended_action: "Add a NimbleHR vs Lattice comparison page. Emphasize payroll + onboarding + PTO vs their performance review focus.",
      relevant_to_you: false,
    },
  ],
  battle_card: {
    their_strengths: ["Best-in-class performance management", "Strong Series D funding", "Enterprise brand recognition"],
    their_weaknesses: ["No payroll", "No true HR core yet", "Expensive for small teams"],
    how_you_win: ["Full HR suite vs Lattice's performance-only focus", "Much cheaper for small teams"],
    watch_out_for: ["Enterprise deals where Lattice is already embedded"],
    proof_points: [],
  },
  intelligence: {
    competitor_id: "demo-lattice",
    competitor_name: "Lattice",
    base_url: "https://lattice.com",
    extracted_at: "2025-03-07T10:00:35Z",
    pricing: {
      pricing_model: "per_seat",
      has_free_tier: false,
      trial_days: 14,
      tiers: [
        { name: "Performance", price_monthly: 11, price_annual: 9, currency: "USD", features: ["Goals", "Reviews", "1:1s"], is_custom: false },
        { name: "Engagement", price_monthly: 4, price_annual: 4, currency: "USD", features: ["Surveys", "eNPS"], is_custom: false },
        { name: "Grow", price_monthly: 4, price_annual: 4, currency: "USD", features: ["Career development"], is_custom: false },
      ],
    },
    jobs: { total_open_roles: 28, is_actively_hiring: true, department_breakdown: { Engineering: 16, Product: 8, Sales: 4 }, notable_roles: ["Compensation Engineer", "Head of Partnerships"] },
    changelog: {
      release_velocity: 4,
      recent_focus_areas: ["compensation", "career growth"],
      recent_releases: [
        { title: "Compensation module beta", date: "Mar 2025", type: "feature", summary: "Early access to comp bands and salary benchmarking" },
      ],
    },
    reviews: {
      platform: "g2",
      overall_score: 4.4,
      total_reviews: 2891,
      sentiment: "positive",
      top_complaints: ["No payroll integration", "Expensive add-ons", "Too complex for < 50 employees"],
      top_praises: ["Best performance management tool", "Great goal tracking", "Excellent review templates"],
    },
  },
  data_blocks: [
    { source: "pricing", status: "complete", confidence: "high", items_found: 3, url_used: "https://lattice.com/pricing", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "jobs", status: "complete", confidence: "high", items_found: 28, url_used: "https://lattice.com/careers", fetched_at: "2025-03-07T10:00:35Z" },
    { source: "changelog", status: "partial", confidence: "medium", items_found: 1, url_used: "https://lattice.com/changelog", fetched_at: "2025-03-07T10:00:35Z" },
  ],
  completeness_score: 59,
  completeness_tier: "partial",
};

export const DEMO_SCAN_RESULTS: Record<string, CompetitorAnalysis> = {
  "demo-rippling": RIPPLING_RESULT,
  "demo-gusto": GUSTO_RESULT,
  "demo-lattice": LATTICE_RESULT,
};

const DEMO_MARKET_ANALYSIS: MarketAnalysis = {
  market_signals: [
    {
      type: "pricing_trend",
      severity: "critical",
      title: "Market-wide pricing pressure — all three moving upmarket",
      description: "Rippling launched a new Flex tier and raised Platform pricing. Gusto quietly increased per-seat fees. Lattice bundled previously free features behind paid tiers. All three incumbents are squeezing margins simultaneously — a classic market maturation signal.",
      competitors_involved: ["Rippling", "Gusto", "Lattice"],
    },
    {
      type: "shared_weakness",
      severity: "high",
      title: "Customer support is a universal pain point across all three",
      description: "G2 and Trustpilot reviews across Rippling, Gusto, and Lattice consistently cite slow support response times and difficult onboarding as top complaints. No incumbent has solved this. It is the single most repeated theme across 3,800+ combined reviews.",
      competitors_involved: ["Rippling", "Gusto", "Lattice"],
    },
    {
      type: "product_convergence",
      severity: "medium",
      title: "AI-assisted onboarding flows becoming table stakes",
      description: "Rippling's changelog shows two AI onboarding releases in 30 days. Lattice shipped guided setup flows. Gusto has signaled AI hiring tools in job postings. Companies that don't ship AI-assisted onboarding in H1 will look legacy by Q3.",
      competitors_involved: ["Rippling", "Lattice"],
    },
  ],
  consensus_weaknesses: [
    "Slow customer support response — cited in top complaints for all three competitors",
    "Overly complex setup for small teams under 50 employees",
    "Pricing becomes opaque and expensive when adding modules or seats",
    "Poor mobile experience — all three are desktop-first products",
  ],
  product_convergence: [
    "AI-assisted onboarding and guided setup flows",
    "Slack and Microsoft Teams native integrations",
    "Real-time workforce analytics dashboards",
    "Automated offboarding and deprovisioning",
  ],
  threat_ranking: [
    {
      competitor_id: "demo-rippling",
      competitor_name: "Rippling",
      threat_level: "critical",
      reason: "New Flex tier directly targets NimbleHR's price point with a $16/mo entry offer — eliminates the startup-friendly pricing moat",
    },
    {
      competitor_id: "demo-gusto",
      competitor_name: "Gusto",
      threat_level: "high",
      reason: "Strong brand trust in the SMB market despite review decline — sales team actively targeting 10-200 employee segment",
    },
    {
      competitor_id: "demo-lattice",
      competitor_name: "Lattice",
      threat_level: "medium",
      reason: "Moving downmarket with simplified tiers — risk of overlap in the performance + HR combined buyer",
    },
  ],
  your_best_opportunity: "Position NimbleHR explicitly as the 'fast support + simple setup' alternative — all three incumbents are failing on exactly these points and none have fixed it despite years of complaints.",
  overall_narrative: "The SMB HR market is tightening — incumbents are raising prices and shipping AI features simultaneously, leaving a clear gap for a fast, well-supported alternative. NimbleHR's strongest window is the next 90 days before Rippling's new tier gains traction.",
  market_position: "competitive",
  generated_at: "2025-03-07T10:05:00Z",
  competitor_count: 3,
};

export const DEMO_WARROOM = {
  market_position: "competitive" as const,
  overall_recommendation: "Position NimbleHR explicitly as the 'fast support + simple setup' alternative — all three incumbents are failing on exactly these points and none have fixed it despite years of complaints.",
  market_analysis: DEMO_MARKET_ANALYSIS,
};

export const DEMO_ASSESSMENT: LandscapeAssessment = {
  crowding_score: 7,
  market_label: "SMB HR Software — US Startups",
  position: "competitive",
  position_description: "You're in a competitive market with well-funded incumbents. Your advantages are speed and simplicity, but Rippling's new entry tier eliminates your price moat. Focus on support and onboarding experience to differentiate.",
  recommended_plan: "growth",
  recommendation_reason: "With 3 active competitors including a well-funded giant (Rippling), you need daily monitoring to catch pricing moves. The growth plan's Slack alerts would have caught Rippling's Essentials launch the day it happened.",
  upgrade_trigger: "When you hit 8+ competitors or need CRM sync for your sales team's battle cards",
  domain_ranking: [
    { company_name: "Rippling", url: "https://rippling.com", rank: 1, relative_strength: 92, strength_label: "Dominant", is_user_company: false },
    { company_name: "Gusto", url: "https://gusto.com", rank: 2, relative_strength: 68, strength_label: "Strong", is_user_company: false },
    { company_name: "Lattice", url: "https://lattice.com", rank: 3, relative_strength: 55, strength_label: "Growing", is_user_company: false },
    { company_name: "NimbleHR", url: "https://nimblehr.io", rank: 4, relative_strength: 23, strength_label: "Emerging", is_user_company: true },
  ],
};

export const DEMO_SCAN_LOGS = [
  { type: "info", source: "system", message: "Scan started for rippling.com", timestamp: "2025-03-07T10:00:00Z", elapsed_ms: 0 },
  { type: "info", source: "pricing", message: "Deploying agent → rippling.com/pricing", timestamp: "2025-03-07T10:00:01Z", elapsed_ms: 1200 },
  { type: "info", source: "pricing", message: "Found pricing table with 3 tiers", timestamp: "2025-03-07T10:00:08Z", elapsed_ms: 8300 },
  { type: "info", source: "pricing", message: "Extracted: Essentials $8/user, Professional $16/user", timestamp: "2025-03-07T10:00:10Z", elapsed_ms: 10100 },
  { type: "complete", source: "pricing", message: "Pricing extracted in 11.2s", timestamp: "2025-03-07T10:00:12Z", elapsed_ms: 12000 },
  { type: "info", source: "jobs", message: "Deploying agent → rippling.com/careers", timestamp: "2025-03-07T10:00:12Z", elapsed_ms: 12200 },
  { type: "info", source: "jobs", message: "Found 187 open roles across 4 departments", timestamp: "2025-03-07T10:00:19Z", elapsed_ms: 19400 },
  { type: "info", source: "jobs", message: "Notable: 40 ML/AI roles — unusual concentration", timestamp: "2025-03-07T10:00:21Z", elapsed_ms: 21100 },
  { type: "complete", source: "jobs", message: "Jobs extracted in 9.4s", timestamp: "2025-03-07T10:00:22Z", elapsed_ms: 22000 },
  { type: "info", source: "synthesis", message: "Sending all intelligence to Claude...", timestamp: "2025-03-07T10:00:22Z", elapsed_ms: 22500 },
  { type: "info", source: "synthesis", message: "Claude analyzing pricing + hiring correlation", timestamp: "2025-03-07T10:00:28Z", elapsed_ms: 28000 },
  { type: "complete", source: "synthesis", message: "4 strategic signals generated", timestamp: "2025-03-07T10:00:35Z", elapsed_ms: 35200 },
];

// ── Knowledge Trail — Rippling ─────────────────────────────────
// 3 narrative documents showing Rippling's historical trajectory.
// These appear in the "Knowledge Trail" section of the Intelligence tab.

export const DEMO_RIPPLING_KNOWLEDGE: KnowledgeEntry[] = [
  {
    id: "kb-demo-001",
    org_id: "demo-org",
    competitor_id: "demo-rippling",
    scan_id: "scan-demo-rippling",
    title: "Rippling executing a clear downmarket expansion via Essentials tier",
    body: "Rippling launched an $8/user/mo 'Essentials' tier in Q1 2025, directly matching NimbleHR's price point. Simultaneously, they extended their free trial from 14 to 30 days — a classic land-and-expand move designed to reduce switching friction for SMB buyers who would previously have defaulted to simpler tools. This represents their second pricing restructure in 6 months.",
    entry_type: "risk",
    tags: ["pricing", "smb", "competitive"],
    created_at: "2025-03-07T10:00:35Z",
  },
  {
    id: "kb-demo-002",
    org_id: "demo-org",
    competitor_id: "demo-rippling",
    scan_id: "scan-demo-rippling",
    title: "G2 support score declining — third consecutive quarter",
    body: "Rippling's G2 customer support score dropped from 4.2 to 3.7 over the past three months, with 63 new reviews specifically citing 'slow support' and 'hard to reach a human.' This is the third consecutive quarter of decline since their headcount doubled in 2024. The pattern suggests their support infrastructure has not scaled with their user base, creating a consistent and growing gap that NimbleHR's dedicated support model could exploit directly in competitive sales conversations.",
    entry_type: "opportunity",
    tags: ["reviews", "support", "g2"],
    created_at: "2025-02-07T10:00:00Z",
  },
  {
    id: "kb-demo-003",
    org_id: "demo-org",
    competitor_id: "demo-rippling",
    scan_id: "scan-demo-prev-rippling",
    title: "40+ ML/AI engineering hires signal major product acceleration",
    body: "Rippling posted 42 ML/AI engineering roles in Q1 2025 — an unusual concentration representing 22% of all open roles. Historical pattern from their 2023 Workflow Automator launch: major feature releases follow hiring spikes by 90 days. Roles titled 'AI Payroll Automation Lead' and 'NLP Engineer, HR Insights' suggest the next push will be around automated payroll and intelligent HR reporting — both areas where NimbleHR's product is currently weakest according to customer reviews.",
    entry_type: "pattern",
    tags: ["hiring", "ai", "product"],
    created_at: "2025-01-15T10:00:00Z",
  },
];
