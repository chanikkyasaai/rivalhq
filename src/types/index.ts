// ─────────────────────────────────────────────────────────────
// RivalHQ — Shared Type System
// ─────────────────────────────────────────────────────────────

// ── Data Sources ──────────────────────────────────────────────

export type DataSource =
  | "pricing"
  | "jobs"
  | "changelog"
  | "reviews_g2"
  | "reviews_trustpilot"
  | "twitter"
  | "linkedin"
  | "blog"
  | "news"
  | "reddit"
  | "producthunt"
  | "crunchbase"
  | "linkedin_company"
  | "features"
  | "customers"
  | "integrations";

// ── User / Auth ───────────────────────────────────────────────

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

// ── Organization ──────────────────────────────────────────────

export interface Organization {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

export interface OrgMember {
  id: string;
  org_id: string;
  user_id: string;
  role: "owner" | "admin" | "member";
}

// ── Self Analysis ─────────────────────────────────────────────
// Populated when the user runs "Analyze My Company".
// Injected as context into every future competitor synthesis call.

export interface SelfAnalysis {
  key_differentiators: string[];       // what you're genuinely better at (confirmed by external data)
  market_vulnerabilities: string[];    // where you're exposed — competitors are circling or customers unhappy
  competitive_moats: string[];         // structurally hard-to-copy advantages
  customer_perception_summary: string; // 1-2 sentences: the honest outside view
  generated_at: string;
}

// ── User's Own Company ────────────────────────────────────────

export interface UserCompany {
  id: string;
  org_id: string;
  name: string;
  url: string;
  description: string;
  target_market: string;
  key_strengths: string[];
  self_analysis?: SelfAnalysis;
  // Email digest preferences
  email_digest_enabled?: boolean;
  email_digest_frequency?: "daily" | "weekly";
  email_digest_last_sent_at?: string;
  // Slack integration
  slack_webhook_url?: string;
  slack_alerts_enabled?: boolean;
  // Geography
  geography?: string;
  geography_location?: string;
}

// ── Company Classification ────────────────────────────────────

export type CompanyType =
  | "b2b_saas"
  | "b2c"
  | "dev_tool"
  | "marketplace"
  | "agency"
  | "unknown";

// Discovered URL map per competitor (cached 30 days)
export interface UrlMap {
  pricing_url: string | null;
  careers_url: string | null;
  blog_url: string | null;
  changelog_url: string | null;
  g2_url: string | null;
  trustpilot_url: string | null;
  producthunt_url: string | null;
  crunchbase_url: string | null;
  linkedin_url: string | null;
  twitter_url: string | null;
  features_url: string | null;
  customers_url: string | null;
  integrations_url: string | null;
  discovered_at: string;
}

// ── Data Quality ──────────────────────────────────────────────

export type DataBlockStatus = "complete" | "partial" | "failed" | "skipped";
export type DataBlockConfidence = "high" | "medium" | "low";
export type CompletenessTier = "sufficient" | "partial" | "insufficient";

export interface DataBlock {
  source: DataSource | string;
  status: DataBlockStatus;
  confidence: DataBlockConfidence;
  items_found: number;
  url_used: string;
  fetched_at: string;
  error?: string;
}

// ── Competitor ────────────────────────────────────────────────

export interface Competitor {
  id: string;
  org_id: string;
  company_name: string;
  base_url: string;
  sources: DataSource[];
  is_active: boolean;
  is_own_company: boolean;
  created_at: string;
  url_map?: UrlMap;
  company_type?: CompanyType;
}

// ── TinyFish API ──────────────────────────────────────────────

export type TinyFishEventType =
  | "STARTED"
  | "STREAMING_URL"
  | "PROGRESS"
  | "HEARTBEAT"
  | "COMPLETE"
  | "THINKING"
  | "ACTION"
  | "ERROR";

export interface TinyFishEvent {
  type: TinyFishEventType;
  runId?: string;
  streamingUrl?: string;
  purpose?: string;
  status?: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  message?: string;
  resultJson?: Record<string, unknown>;
  error?: string | { message?: string };
}

export interface RunAgentOptions {
  url: string;
  goal: string;
  browserProfile?: "lite" | "stealth";
  onEvent?: (event: TinyFishEvent) => void;
  timeoutMs?: number;
}

export interface RunAgentResult {
  success: boolean;
  data: Record<string, unknown> | null;
  events: TinyFishEvent[];
  error?: string;
}

// ── Extracted Intelligence ─────────────────────────────────────

export interface PricingTier {
  name: string;
  price_monthly: number | null;
  price_annual: number | null;
  currency: string;
  is_custom: boolean;
  features: string[];
}

export interface PricingData {
  tiers: PricingTier[];
  has_free_tier: boolean;
  trial_days: number | null;
  pricing_model: "per_seat" | "usage" | "flat" | "tiered" | "unknown";
}

export interface JobsData {
  total_open_roles: number;
  department_breakdown: Record<string, number>;
  notable_roles: string[];
  is_actively_hiring: boolean;
}

export interface ChangelogEntry {
  title: string;
  date: string;
  type: "feature" | "fix" | "improvement" | "unknown";
  summary: string;
}

export interface ChangelogData {
  recent_releases: ChangelogEntry[];
  release_velocity: number;
  recent_focus_areas: string[];
}

export interface ReviewsData {
  platform: string;
  overall_score: number | null;
  total_reviews: number | null;
  top_praises: string[];
  top_complaints: string[];
  sentiment: "positive" | "mixed" | "negative";
}

export interface BlogPost {
  title: string;
  date: string;
  url: string;
  summary: string;
}

export interface BlogData {
  recent_posts: BlogPost[];
  posting_frequency: "daily" | "weekly" | "monthly" | "irregular";
  focus_areas: string[];
}

export interface NewsItem {
  headline: string;
  source: string;
  date: string;
  summary: string;
  sentiment: "positive" | "neutral" | "negative";
}

export interface NewsData {
  recent_news: NewsItem[];
  total_found: number;
  overall_sentiment: "positive" | "mixed" | "negative";
  key_themes: string[];
}

export interface RedditData {
  subreddits_found: string[];
  total_mentions: number;
  top_praises: string[];
  top_complaints: string[];
  sentiment: "positive" | "mixed" | "negative";
  notable_threads: string[];
}

export interface ProductHuntData {
  product_name: string;
  tagline: string;
  upvotes: number | null;
  reviews_count: number | null;
  rating: number | null;
  top_praises: string[];
  top_complaints: string[];
  featured_in: string[];
  launch_date: string | null;
}

export interface CrunchbaseData {
  funding_total: string | null;
  funding_rounds: Array<{
    round: string;
    amount: string | null;
    date: string | null;
    investors: string[];
  }>;
  employee_count: string | null;
  founded_year: number | null;
  headquarters: string | null;
  key_investors: string[];
  revenue_range: string | null;
}

export interface LinkedInCompanyData {
  followers: number | null;
  employee_count: string | null;
  recent_posts: Array<{ text: string; engagement: string }>;
  specialties: string[];
  recent_activity_themes: string[];
}

export interface FeaturesData {
  key_features: string[];
  positioning_angles: string[];
  target_segments: string[];
  differentiators: string[];
  missing_features: string[];
}

export interface CustomersData {
  industries: string[];
  company_sizes: string[];
  notable_customers: string[];
  use_cases: string[];
  quoted_outcomes: string[];
}

export interface IntegrationsData {
  total_integrations: number | null;
  categories: string[];
  key_integrations: string[];
  has_native_integrations: boolean;
}

export interface ExtractedIntelligence {
  competitor_id: string;
  competitor_name: string;
  base_url: string;
  pricing?: PricingData;
  jobs?: JobsData;
  changelog?: ChangelogData;
  reviews?: ReviewsData;
  blog?: BlogData;
  news?: NewsData;
  reddit?: RedditData;
  producthunt?: ProductHuntData;
  crunchbase?: CrunchbaseData;
  linkedin_company?: LinkedInCompanyData;
  features?: FeaturesData;
  customers_data?: CustomersData;
  integrations?: IntegrationsData;
  // Raw page text fallback — populated when TinyFish fails and static fetch is used
  raw_pages?: Array<{ source: string; url: string; text: string }>;
  extracted_at: string;
}

// ── Strategic Signals ─────────────────────────────────────────

export type SignalType =
  | "pricing_change"
  | "aggressive_hiring"
  | "product_acceleration"
  | "customer_dissatisfaction"
  | "market_expansion"
  | "enterprise_push"
  | "funding_signal"
  | "competitor_weakness"
  | "your_opportunity"
  | "technology_bet"
  | "channel_shift"
  | "partnership_signal"
  | "brand_repositioning";

export type SignalSeverity = "critical" | "high" | "medium" | "low";

export interface StrategicSignal {
  type: SignalType;
  severity: SignalSeverity;
  title: string;
  description: string;
  evidence: string[];
  recommended_action: string;
  relevant_to_you: boolean;
}

export interface BattleCard {
  their_strengths: string[];
  their_weaknesses: string[];
  how_you_win: string[];
  proof_points: string[];
  watch_out_for: string[];
  deal_killers?: string[];
  ideal_target_accounts?: string[];
}

// ── Change Detection ──────────────────────────────────────────

export interface PricingChange {
  type:
    | "tier_added"
    | "tier_removed"
    | "price_changed"
    | "model_changed"
    | "free_tier_changed"
    | "trial_changed";
  tier_name?: string;
  old_value?: string;
  new_value?: string;
  description: string;
  significance: "high" | "medium" | "low";
}

export interface ChangeReport {
  scan_id: string;
  compared_to_scan_id: string;
  compared_to_date: string;       // extracted_at of the previous scan
  days_since_last_scan: number;

  pricing_changes: PricingChange[];
  hiring_delta: number | null;        // absolute change e.g. +42
  hiring_delta_pct: number | null;    // percentage e.g. +22
  new_releases: ChangelogEntry[];     // entries not present in previous scan
  review_score_delta: number | null;  // e.g. -0.3

  change_score: number;               // 0-100, how much changed
  headline: string;                   // "2 pricing changes · Hiring up 22%"
  has_significant_changes: boolean;   // change_score >= 20
}

// ── Knowledge Entry ───────────────────────────────────────────
// Durable intelligence document extracted after each competitor scan.
// Accumulates over time to form a knowledge trail per competitor.

export interface KnowledgeEntry {
  id: string;
  org_id: string;
  competitor_id: string;
  scan_id: string | null;
  title: string;
  body: string;
  entry_type: "insight" | "pattern" | "opportunity" | "risk" | "deal_note";
  tags: string[];
  created_at: string;
}

// ── Competitor Analysis ────────────────────────────────────────

export interface CompetitorAnalysis {
  competitor_id: string;
  competitor_name: string;
  base_url: string;
  scan_id: string;
  intelligence: ExtractedIntelligence;
  signals: StrategicSignal[];
  summary: string;
  battle_card: BattleCard;
  // Data quality
  data_blocks: DataBlock[];
  completeness_score: number;   // 0-100
  completeness_tier: CompletenessTier;
  // Change detection
  change_report?: ChangeReport;
  // Department briefs
  department_briefs?: DepartmentBriefs;
  // Self-analysis — only set when isSelfScan=true; extracted by worker after scan
  self_analysis?: SelfAnalysis;
  // Synthesis metadata
  synthesis_failed?: boolean;
  synthesis_error?: string;
  synthesis_attempts?: number;
  // Trend signals — patterns detected across multiple scans
  trend_signals?: import("../agent/trendAnalyzer.js").TrendSignal[];
  positioning_matrix?: import("../agent/icpPositioning.js").PositioningMatrix;
}

// ── Department Briefs ─────────────────────────────────────────

export type DepartmentRole =
  | "sales"
  | "product"
  | "marketing"
  | "leadership"
  | "customer_success";

export interface DepartmentBrief {
  role: DepartmentRole;
  headline: string;
  key_points: string[];
  talking_points: string[];
  watch_out_for: string[];
}

export interface DepartmentBriefs {
  sales: DepartmentBrief;
  product: DepartmentBrief;
  marketing: DepartmentBrief;
  leadership: DepartmentBrief;
  customer_success: DepartmentBrief;
  generated_at: string;
}

// ── War Room ──────────────────────────────────────────────────

export type MarketPosition = "leading" | "competitive" | "at_risk" | "unknown";

// ── Market (Cross-Competitor) Analysis ────────────────────────

export type MarketSignalType =
  | "pricing_trend"
  | "product_convergence"
  | "shared_weakness"
  | "hiring_surge"
  | "market_shift";

export interface MarketSignal {
  type: MarketSignalType;
  severity: SignalSeverity;
  title: string;
  description: string;
  competitors_involved: string[];
}

export interface MarketThreat {
  competitor_id: string;
  competitor_name: string;
  threat_level: "critical" | "high" | "medium" | "low";
  reason: string;
}

export interface MarketAnalysis {
  market_signals: MarketSignal[];
  consensus_weaknesses: string[];
  product_convergence: string[];
  threat_ranking: MarketThreat[];
  your_best_opportunity: string;
  overall_narrative: string;
  market_position: MarketPosition;
  generated_at: string;
  competitor_count: number;
}

export interface WarRoom {
  your_company: UserCompany;
  analyses: CompetitorAnalysis[];
  overall_recommendation: string;
  last_updated: string;
  market_position: MarketPosition;
  market_analysis?: MarketAnalysis;
}

// ── Scan Job ──────────────────────────────────────────────────

export type ScanStatus = "queued" | "running" | "complete" | "error";

export type AgentLogType = "navigate" | "extract" | "think" | "complete" | "error";

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  elapsed_ms: number;
  source: DataSource | "synthesis" | "system";
  message: string;
  type: AgentLogType;
}

export interface ScanJob {
  id: string;
  competitor_id: string;
  org_id: string;
  status: ScanStatus;
  progress: number;
  log: AgentLogEntry[];
  result?: CompetitorAnalysis;
  error?: string;
  created_at: string;
  updated_at: string;
  // Denormalized quality metrics (populated once scan completes)
  completeness_score?: number;
  completeness_tier?: CompletenessTier;
  // Change detection
  prev_scan_id?: string;
  change_score?: number;
  has_significant_changes?: boolean;
}

// ── SSE Events ────────────────────────────────────────────────

export type SSEEventType = "log" | "progress" | "status" | "result" | "error" | "done";

export interface SSEEvent {
  type: SSEEventType;
  scan_id: string;
  payload: unknown;
}

// ── Progress Callback ─────────────────────────────────────────

export type ProgressCallback = (type: SSEEventType, payload: unknown) => void;

// ── API Contracts ─────────────────────────────────────────────

export interface CreateScanRequest {
  competitor_id: string;
}

export interface CreateScanResponse {
  scan_id: string;
  competitor_id: string;
  status: ScanStatus;
}

export interface SetupRequest {
  org_name: string;
  company_name: string;
  company_url: string;
  description: string;
  target_market: string;
  key_strengths: string[];
}

export interface AddCompetitorRequest {
  company_name: string;
  base_url: string;
  sources: DataSource[];
}

export interface UpdateCompetitorRequest {
  company_name?: string;
  base_url?: string;
  sources?: DataSource[];
  is_active?: boolean;
}

export interface SetScheduleRequest {
  frequency: "daily" | "weekly" | "manual";
  trigger_now?: boolean;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  db: "ok" | "error";
  redis: "ok" | "error";
  timestamp: string;
}

export interface ScanSchedule {
  id: string;
  competitor_id: string;
  frequency: "daily" | "weekly" | "manual";
  next_run_at: string;
  last_run_at: string | null;
  is_active: boolean;
}

// ── Competitor Discovery ──────────────────────────────────────

export interface CompetitorCandidate {
  company_name: string;
  url: string;
  description: string;
  similarity: "direct" | "adjacent" | "indirect";
  reason: string;
}

export interface DomainRankEntry {
  company_name: string;
  url: string;
  rank: number;
  relative_strength: number;
  strength_label: "Dominant" | "Strong" | "Growing" | "Emerging" | "Adjacent";
  is_user_company: boolean;
}

export interface LandscapeAssessment {
  crowding_score: number;
  market_label: string;
  position: "pioneering" | "emerging" | "competitive" | "crowded";
  position_description: string;
  recommended_plan: "starter" | "growth" | "enterprise";
  recommendation_reason: string;
  upgrade_trigger: string;
  domain_ranking: DomainRankEntry[];
}

export interface DiscoverySession {
  id: string;
  org_id: string;
  company_description: string;
  geography: "local" | "regional" | "national" | "global";
  context_text: string | null;
  candidates: CompetitorCandidate[];
  selected_competitor_ids: string[];
  assessment: LandscapeAssessment | null;
  completed: boolean;
  created_at: string;
}
