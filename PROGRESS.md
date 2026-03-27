# RivalHQ — Development Progress & Architecture

---

## Part 1: What Existed Before (v3.0–3.2)

The product was a fully working competitive intelligence war room. Here's what was built and working:

**Core scan pipeline (the old way):**
```
Competitor URL
  ↓
[GUESS URL] /pricing, /careers, /changelog (always the same pattern)
  ↓
[FETCH] TinyFish scrapes each source
  ↓
[SYNTHESIZE] Claude gets everything → returns signals + battle card
```

**What worked well:**
- Auth (email + Google OAuth), multi-org, onboarding
- 13 data sources: pricing, jobs, changelog, G2, Trustpilot, blog, news, Reddit, ProductHunt, Crunchbase, LinkedIn
- BullMQ background jobs, SSE real-time streaming to frontend
- War room UI: competitor sidebar, intelligence tab, battle card, raw data, live log, print report
- Demo mode with NimbleHR seed data
- Admin dashboard
- Mobile responsive with bottom nav

**The core problem that v3.0–3.2 had:**

The URL guessing (`/pricing`, `/careers`, `/changelog`) was wrong for most companies. Pricing might be at `/plans` or `/pricing/enterprise` or not exist at all. When TinyFish landed on a 404 it still scraped *something* — the 404 page — and Claude synthesized from garbage data without knowing it was garbage.

No one knew when a scan result was trustworthy vs made up.

---

## Part 2: The Architecture Discussion — Key Insights

**"Be in the workflow, not the website."**
Don't be the tool people visit when they're curious. Be the tool that sits in their routine. The value is not the war room page — it's the intelligence that reaches people where they work.

**Data blocks as atomic units.**
Intelligence should be structured as composable blocks, not a monolithic report. Each data block (pricing, hiring, funding, reviews) is an independent unit that can be routed to specific teams. Sales gets pricing + battle card. Product gets changelog + competitive features. Finance gets funding signals.

**Department-specific delivery.**
Pre-built knowledge bases per department (Sales, Product, Marketing, Leadership, CS) with specific intelligence recipes. User selects which blocks go to which destination (Slack channel, email, Salesforce note, Confluence page).

**Quality before quantity.**
Until the data pipeline is solid, more features just amplify the problem. Bad data through a beautiful UI is still bad data.

**The priority order agreed on:**
1. **Dynamic URL discovery + completeness validation** ← what we built in v3.3
2. **Change detection / diff engine** ← what we build next
3. **Cross-competitor synthesis** (market overview, not just per-competitor)
4. **Department knowledge base + intelligence framing**
5. **Email digest** (daily/weekly scheduled delivery)
6. **Routes builder** (Slack, Salesforce, Confluence)

---

## Part 3: What We Built — v3.3 Data Quality Pipeline

### The New Pipeline

```
Competitor URL
  ↓
[RECON] Crawl homepage → find real URLs + company type
  ↓  (cached 30 days on competitor record)
[PLAN] Build source list using discovered URLs
  ↓  (skip supplemental if not found; fallback for critical/important)
[FETCH] TinyFish scrapes each planned source
  ↓  (each source independent, failures don't cascade)
[VALIDATE] Build DataBlock per source (status + confidence + items_found)
  ↓
[GATE] If completeness_score < 30 → skip synthesis, return INSUFFICIENT
  ↓
[SYNTHESIZE] Claude with quality context → signals + battle card + summary
  ↓
[STORE] CompetitorAnalysis + completeness_score + completeness_tier to DB
```

### Step 0: Recon (`src/agent/recon.ts`)

TinyFish visits the competitor homepage and extracts:
- Real internal URLs: pricing, careers, blog, changelog
- Third-party profile links: G2, Trustpilot, ProductHunt, Crunchbase, LinkedIn, Twitter
- Company type: `b2b_saas | b2c | dev_tool | marketplace | agency | unknown`

Result is stored on the `competitors` table (`url_map jsonb`, `company_type text`) and reused for 30 days. This means the second scan of any competitor is significantly faster and more accurate — no guessing at all.

**Why this matters:** A company like Linear has `/pricing`, `/changelog`, `/careers` — easy to guess. But Notion puts pricing at `/pricing`, their job board is on Lever at `lever.co/notion`, and their changelog is at `notion.so/releases`. Without recon, you'd miss all three.

### Step 1: Source Planning (`src/agent/sourcePlanner.ts`)

```
planSources(requestedSources, urlMap, companyType, baseUrl, companyName)
  → PlannedSource[]  { source, url, priority }
```

Priority system:
- **Critical** (pricing, jobs): always scraped, fall back to guessed URL if not found
- **Important** (changelog, reviews): always scraped, fall back to guessed URL
- **Supplemental** (blog, news, reddit, producthunt, crunchbase, linkedin): only use discovered URL; skip if not found

Company type filtering: G2 is skipped for `b2c` companies (G2 is B2B focused). Changelog + ProductHunt skipped for `agency` type.

External platforms (G2, Trustpilot, News, Reddit, ProductHunt, Crunchbase) always use their search URLs regardless of what recon found — they don't need a discovered URL.

### Steps 2–3: Fetch + Validate (`src/agent/validator.ts`)

Each source runs independently. Results collected as `RawResult[]`. Then:

```
buildDataBlocks(rawResults) → DataBlock[]
```

Each `DataBlock` has:
- `status`: complete | partial | failed | skipped
- `confidence`: high | medium | low (based on how much meaningful data was extracted)
- `items_found`: count of actual items (tiers, roles, releases, reviews, etc.)
- `url_used`: the actual URL scraped
- `fetched_at`: timestamp

### Completeness Scoring

```
score = Σ (weight × confidence_multiplier)

Weights:
  Critical (pricing, jobs)     25 pts each  → 50 max
  Important (changelog, reviews) 15 pts each  → 30 max
  Supplemental (blog, news, etc.) 5 pts each  → 20 max

Confidence multipliers:
  high   = 1.0
  medium = 0.6
  low    = 0.3

Tiers:
  sufficient   ≥ 60
  partial      30–59
  insufficient < 30
```

**Example:** Pricing complete (25) + Jobs complete (25) + Changelog partial/medium (9) + Reviews complete (15) = **74 → sufficient**

**Example:** Only jobs complete (25) + pricing failed (0) = **25 → insufficient** → synthesis skipped

### Step 4: Gate

If `completeness_tier === "insufficient"`, Claude synthesis is entirely skipped. The scan still completes with raw data blocks preserved, but signals and battle card are replaced with a clear "Insufficient data" placeholder. No wasted API calls on garbage data.

### Frontend

- **Completeness badge** in competitor detail topbar: `74/100 SUFFICIENT` (green), `42/100 PARTIAL` (amber), `18/100 INSUFFICIENT` (red)
- **Data Coverage grid** at top of Raw Data tab: shows all DataBlocks as cards with status, confidence, item count

---

## Part 4: Critical Review — Wearing Different Caps

### DB Designer Cap 🗄️

**What's good:**
- `url_map` and `company_type` on competitors: correct placement. These belong to the competitor, not the scan. They describe the company, not an individual scrape session.
- JSONB for `url_map`: right call. Schema-less storage for a known-shape object. No need for a separate table.

**What was wrong (now fixed):**
- `completeness_score` and `completeness_tier` were buried inside `result jsonb` on scans. If you want to query "all scans with score < 30 that need a retry" you'd have to do `WHERE (result->>'completeness_score')::int < 30` — ugly and unindexed.
- **Fixed:** `completeness_score integer` and `completeness_tier text` are now top-level columns on the `scans` table. This enables clean scheduler queries like `WHERE completeness_tier = 'insufficient' AND updated_at > now() - interval '7 days'`.

**Remaining schema note:**
- `discovery_sessions` table is missing `selected_competitor_ids` that exists in the `DiscoverySession` TypeScript type. This is a pre-existing inconsistency — not critical for current functionality (the frontend tracks selection in-memory), but should be added before implementing the "save discovery session" feature properly.

### Senior Engineer Cap 🔧

**What's solid:**
- Pipeline steps are fully independent — a failed recon doesn't abort the scan, just falls back to URL guessing. A failed source doesn't affect other sources. Synthesis failure returns a graceful fallback.
- `saveCompetitorRecon` uses `.catch()` so a DB write failure doesn't break the scan.
- 30-day TTL is checked by `isReconStale(url_map.discovered_at)` — simple and correct.
- `planSources` sorts critical → important → supplemental so TinyFish hits the most valuable sources first. If a timeout occurs, we lose supplemental, not pricing.

**What could be improved later (not urgent):**
- **Recon concurrency:** If two scans start simultaneously for the same competitor, both run recon and both call `saveCompetitorRecon`. Last write wins — functionally fine, but wastes a TinyFish call.
- **Synthesis data quality context:** Claude receives raw intelligence but doesn't know which sources were `failed` vs `partial`. A partial changelog with 1 entry looks the same as a full changelog to Claude. Passing `data_blocks` summary to the synthesis prompt would improve signal quality.
- **Recon URL validation:** TinyFish might return a relative URL like `/pricing` instead of `https://example.com/pricing`. The planner uses whatever was returned. Should validate that URLs are absolute before using them.

**One real bug found:**
- In `planSources`, if `urlMap` exists but `urlMap.pricing_url` is `null` (company has no pricing page — e.g., pure enterprise), the planner still falls back to `getSourceUrl(baseUrl, "pricing", companyName)` = `baseUrl/pricing`. This will hit a 404. **Fix:** For critical sources, null from recon should also trigger fallback — which it does. This is actually correct behavior. If the company doesn't have a pricing page, the fallback will fail and score stays low. That's the right signal.

### Product Cap 🎯

**What this actually delivers to users:**

1. **Reliability** — Scans now use real URLs instead of guesses. Success rate for pricing/careers pages should increase significantly.
2. **Transparency** — Users can see exactly what was found, what failed, and why. No more "synthesis made something up" trust issues.
3. **Intelligent skipping** — A B2C company won't waste time on G2 reviews. An agency won't try to find a changelog.
4. **Confidence signal** — The completeness score tells users "this analysis is based on solid data" vs "this is best-effort." They can decide whether to trust the battle card.

**What this doesn't solve yet:**
- If the competitor's pricing page blocks scrapers, we still get a failed block — nothing the planner can do. This is the fundamental scraping reliability problem.
- We still don't know what *changed* since the last scan. The battle card might look identical to the one from 3 weeks ago, or it might be completely different — user has no way to tell. This is Priority #2.

---

## Part 5: Is the Pipeline Ready to Move On?

**Yes, with two caveats:**

1. **Run `npm run db:push`** before testing. The schema now has 4 new columns that need to exist in Postgres:
   - `competitors.url_map` (jsonb)
   - `competitors.company_type` (text)
   - `scans.completeness_score` (integer)
   - `scans.completeness_tier` (text)

2. **The recon step adds ~30–60 seconds to the first scan** of any competitor. Subsequent scans are fast (uses cached url_map). This is acceptable but users should see a clear "Discovering URLs..." log entry — which they do.

Everything else is solid. The types are correct, the fallbacks are in place, the scoring logic is defensible, the gate threshold (30) is conservative enough that we only skip synthesis when data is genuinely too sparse.

---

## Part 6: What to Build Next — Priority #2: Change Detection

### The Problem

Right now, every scan produces a full analysis from scratch. The user sees:
- "Rippling has 187 open roles" — but was it 150 last week? That delta is the signal, not the number.
- "Pricing: $8/user/mo Essentials tier" — but was this always there? Or did they just launch it?

The war room shows a point-in-time snapshot. It should show a **diff**.

### What Change Detection Looks Like

```
Previous scan result (CompetitorAnalysis)
  +
Current scan result (CompetitorAnalysis)
  ↓
[DIFF ENGINE]
  ↓
ChangeReport {
  pricing_changes: [{field, old_value, new_value, significance}]
  hiring_changes:  [{old_count, new_count, delta, new_departments}]
  product_changes: [{new_releases_since_last_scan, velocity_change}]
  signal_changes:  [{new_signals, resolved_signals, escalated_signals}]
  overall_change_score: 0-100  // how much changed?
  scan_id: current
  compared_to_scan_id: previous
}
```

### Implementation Plan

**New things needed:**

1. **`src/agent/differ.ts`** — Pure function: takes two `CompetitorAnalysis` objects, returns `ChangeReport`. No AI needed for most comparisons — just structured diffing.

2. **`scans` table** — Add `prev_scan_id uuid` column (references previous scan). When a new scan completes, look up the most recent completed scan for the same competitor and link them.

3. **`CompetitorAnalysis`** — Add `change_report?: ChangeReport` field.

4. **Frontend** — "What changed" section on the Intelligence tab. Delta badges: `+42 roles (+22%)`, `New pricing tier`, `3 new releases since last scan`. Color-coded: red for threats, green for opportunities.

5. **War room overview cards** — Show "changed X days ago" and a change severity badge. Only highlight competitors that actually changed.

### Why This is the Right Next Step

- Zero new API costs (pure logic, no AI for the diff itself)
- Changes can be summarized to Claude in the synthesis prompt for better signal detection
- This is the feature that makes "run it daily" make sense — you come back to see what changed, not to re-read the same analysis
- It's the foundation for the email digest feature (Priority #5) — "Here's what changed for your 3 competitors this week"

---

## File Map (v3.3)

```
src/
  agent/
    recon.ts          ← NEW: homepage crawl → url_map + company_type
    sourcePlanner.ts  ← NEW: adaptive source list from url_map
    validator.ts      ← NEW: DataBlock quality + completeness scoring
    orchestrator.ts   ← REWRITTEN: full 5-step quality pipeline
    extractor.ts      — goals + URL builders (unchanged)
    synthesis.ts      — Claude synthesis (unchanged)
    tinyfish.ts       — TinyFish SSE client (unchanged)
    discovery.ts      — competitor discovery (unchanged)

  db/
    schema.ts         ← UPDATED: competitors.url_map, competitors.company_type,
                                  scans.completeness_score, scans.completeness_tier

  storage/
    index.ts          ← UPDATED: saveCompetitorRecon(), rowToScan maps new fields,
                                  setScanResult saves completeness columns

  types/
    index.ts          ← UPDATED: CompanyType, UrlMap, DataBlock, CompletenessTier,
                                  Competitor.url_map, Competitor.company_type,
                                  CompetitorAnalysis.data_blocks/score/tier,
                                  ScanJob.completeness_score/tier

public/
  index.html          ← UPDATED: completeness badge in topbar, Data Coverage grid in Raw Data tab

demo/
  seed.ts             ← UPDATED: demo analyses include data_blocks, completeness_score, tier
```

---

## DB Migration Checklist (v3.3)

```bash
# Run after pulling latest code
npm run db:push

# Verify columns exist (if using psql):
# \d competitors  → should show url_map, company_type
# \d scans        → should show completeness_score, completeness_tier
```

---

## Part 7: Change Detection — v3.4

### The Problem (Recap)

Every scan produced a full snapshot. "187 open roles" is not a signal. "+42 roles since last scan" is. The war room showed a photograph when it should have shown a movie.

### What Was Built

**`src/agent/differ.ts`** — Pure deterministic diff engine. No AI involved. Takes two `CompetitorAnalysis` objects, returns a `ChangeReport`.

```
diffAnalyses(current: CompetitorAnalysis, previous: CompetitorAnalysis) → ChangeReport
```

Four dimensions of diff:

| Dimension | What it detects |
|---|---|
| `diffPricing()` | tier_added, tier_removed, price_changed, model_changed, free_tier_changed, trial_changed |
| `diffHiring()` | absolute delta (e.g. +42 roles), percentage delta (+22%) |
| `diffChangelog()` | new releases not present in previous scan (deduplicated by title+date key) |
| `diffReviews()` | overall_score delta (e.g. -0.4 on G2) |

**Scoring:**
- Each pricing change: 20 pts
- Hiring delta: up to 25 pts (scaled by % change)
- Each new release: 5 pts (max 20)
- Review score drop: up to 20 pts
- Total capped at 100
- `has_significant_changes = score >= 20`

**`ChangeReport` structure:**
```typescript
{
  scan_id, compared_to_scan_id, compared_to_date, days_since_last_scan,
  pricing_changes: PricingChange[],
  hiring_delta: number | null,  // absolute e.g. +42
  hiring_delta_pct: number | null,  // percentage e.g. +22
  new_releases: ChangelogEntry[],
  review_score_delta: number | null,  // e.g. -0.4
  change_score: number,   // 0-100
  headline: string,       // "2 pricing changes · Hiring up 29% · 2 new releases"
  has_significant_changes: boolean,
}
```

**Schema additions (scans table):**
- `prev_scan_id uuid` — links current scan to the one it was diffed against
- `completeness_score integer` — denormalized from result jsonb for queryability
- `completeness_tier text` — same

**Stored inside:** `CompetitorAnalysis.change_report?: ChangeReport` (in the `result jsonb` column). No new table.

**Worker integration:** After `setScanResult()`, worker calls `getPreviousCompletedScan()` → if found, runs diff → attaches `change_report` to result, passes `prevScanId` to `setScanResult`.

**Frontend:** Change report section on Intelligence tab above signals. Color-coded by significance: high=red border, medium=amber, low=dimmed. Tags per change type (PRICING, HIRING, PRODUCT, REVIEWS). Overview cards show change headline when `has_significant_changes`.

**Known edge case:** If previous scan had `changelog: undefined`, `diffChangelog()` returns all current releases as "new" — inflates change_score on first meaningful diff. Acceptable MVP behavior.

### File Map (v3.4)

```
src/
  agent/
    differ.ts         ← NEW: pure diff engine, no AI
  db/
    schema.ts         ← UPDATED: scans.prev_scan_id
  storage/
    index.ts          ← UPDATED: getPreviousCompletedScan(), setScanResult takes prevScanId
  types/
    index.ts          ← UPDATED: PricingChange, ChangeReport, CompetitorAnalysis.change_report,
                                  ScanJob.prev_scan_id
  queue/
    worker.ts         ← UPDATED: diff computation + prevScanId storage
public/
  index.html          ← UPDATED: renderChangeReport(), change badges on overview cards
demo/
  seed.ts             ← UPDATED: RIPPLING_RESULT has synthetic change_report (score: 72)
```

---

## Part 8: Cross-Competitor Market Synthesis — v3.5

### The Problem (Recap)

Per-competitor analysis is valuable. But you can't see market-wide patterns from individual reports. If all 3 competitors are raising prices simultaneously, that's a market signal that doesn't appear in any single competitor's analysis.

### What Was Built

**`src/agent/marketSynthesis.ts`** — Single Claude call that looks across ALL competitor analyses simultaneously and returns market-level patterns.

```
synthesizeMarket(analyses: CompetitorAnalysis[], userCompany: UserCompany) → MarketAnalysis | null
```

**Input:** Compact synthesized view of each competitor — top 5 signals, summary, change headline. NOT raw intelligence. Keeps prompt ~2000 tokens regardless of competitor count.

**Output (Zod-validated):**
```typescript
MarketAnalysis {
  market_signals: MarketSignal[],       // 2-5 cross-competitor patterns
  consensus_weaknesses: string[],        // shared weaknesses = openings for you
  product_convergence: string[],         // features becoming table stakes
  threat_ranking: MarketThreat[],        // ALL competitors ranked by threat level
  your_best_opportunity: string,         // single most actionable gap
  overall_narrative: string,             // 2-3 sentence market overview
  market_position: "leading"|"competitive"|"at_risk"|"unknown",
  generated_at: string,
  competitor_count: number,
}
```

**`MarketSignalType`**: `pricing_trend | product_convergence | shared_weakness | hiring_surge | market_shift`

**Rule enforced in prompt:** A market signal is only valid if it involves 2+ competitors. Single-competitor observations must not appear here.

**Trigger:** Fire-and-forget from worker after every scan completes. Debounced: if ran within last 2 minutes, skip (handles bulk scan batches — 3 scans completing in sequence only generate one synthesis). Gate: skip if < 2 competitors have `completeness_tier !== 'insufficient'`.

**Manual trigger:** `POST /api/market-synthesis` (returns `{ ok, generated_at }` or `{ reason: "insufficient_data" }`).

**Storage:** `user_companies.market_analysis jsonb` + `market_analysis_at timestamp`. One record per org, always the latest synthesis.

**Frontend:** Overview tab replaces the old static market position box with a live-rendered `renderMarketAnalysis()` panel: market position badge, market signals grid (color by severity), threat ranking table, consensus weaknesses, product convergence, opportunity callout box. If not yet generated, shows placeholder with manual trigger button.

### File Map (v3.5)

```
src/
  agent/
    marketSynthesis.ts  ← NEW: cross-competitor Claude call + Zod validation
  db/
    schema.ts           ← UPDATED: userCompanies.marketAnalysis, marketAnalysisAt
  storage/
    index.ts            ← UPDATED: getMarketAnalysis(), saveMarketAnalysis()
  types/
    index.ts            ← UPDATED: MarketSignalType, MarketSignal, MarketThreat,
                                    MarketAnalysis, WarRoom.market_analysis
  queue/
    worker.ts           ← UPDATED: refreshMarketSynthesis() + fire-and-forget
  api/
    org.ts              ← UPDATED: GET /warroom returns market_analysis,
                                    POST /market-synthesis manual trigger
public/
  index.html            ← UPDATED: renderMarketAnalysis(), overview update, state management
demo/
  seed.ts               ← UPDATED: DEMO_MARKET_ANALYSIS added, DEMO_WARROOM includes it
```

---

## Part 9: Department Knowledge Base + Intelligence Framing — v3.6

### The Problem (Recap)

The war room shows the same intelligence to everyone. A Sales rep needs deal ammunition. A Product Manager needs feature gap analysis. A CEO needs threat level and strategic moves. Same data, completely different needs.

### What Was Built

**`src/agent/departmentBriefs.ts`** — Single Claude call that takes a synthesized competitor analysis and returns 5 department-specific intelligence packages simultaneously. One API call, all 5 audiences.

```
generateDepartmentBriefs(analysis: CompetitorAnalysis, userCompany: UserCompany) → DepartmentBriefs | null
```

**Input:** Compact synthesized layer only — top 6 signals, battle card (strengths/weaknesses/how_you_win), summary, change headline. ~1500 tokens.

**5 departments with explicit per-role framing rules in the prompt:**

| Department | Key Points | Talking Points | Watch Out For |
|---|---|---|---|
| **Sales** | Deal-level tactics, objection handlers, pricing comparison | Verbatim-usable in prospect conversation | Risks in competitive deals |
| **Product** | Feature gaps, velocity signals, what their customers want | Usable in sprint planning/roadmap | Risk of falling behind or building wrong thing |
| **Marketing** | Positioning counter-plays, messaging gaps, content ops | Usable in campaign briefs/positioning docs | Messaging traps |
| **Leadership** | Threat level, financial signals, strategic moves | Usable in board/investor/all-hands | Executive-level strategic risks |
| **Customer Success** | Their customer pain points = your retention opportunities | Verbatim-usable in retention/win-back call | Risk of losing customers to this competitor |

**`DepartmentBriefs` structure:**
```typescript
{
  sales: DepartmentBrief,
  product: DepartmentBrief,
  marketing: DepartmentBrief,
  leadership: DepartmentBrief,
  customer_success: DepartmentBrief,
  generated_at: string,
}

DepartmentBrief {
  role: DepartmentRole,
  headline: string,
  key_points: string[],     // 3-5 bullets
  talking_points: string[], // 2-3 verbatim-usable sentences
  watch_out_for: string[],  // 1-2 risks
}
```

**Storage:** Inside `CompetitorAnalysis.department_briefs?: DepartmentBriefs` → the `result jsonb` column. No schema change needed.

**Auto-trigger:** `refreshDepartmentBriefs(scanId, result, userCompany)` fire-and-forget from worker after scan. Uses `updateScanResult()` to patch briefs into already-saved result. Isolated — does not conflict with market synthesis (different table).

**Manual trigger:** `POST /api/scans/:id/briefs` (returns `{ ok: true, department_briefs }` or `{ ok: false, reason }`).

**Frontend:** "Briefs" tab (purple accent) in competitor detail. 5 role cards in 2-column responsive grid. Each card has a color-coded top border: blue=Sales, green=Product, purple=Marketing, amber=Leadership, cyan=CS. If not generated: "Generate Briefs" button. All content is HTML-escaped (XSS-safe).

**Security fix:** All brief content rendered via `esc()` — LLM output is never injected as raw HTML.

### File Map (v3.6)

```
src/
  agent/
    departmentBriefs.ts ← NEW: 5-department Claude prompt + Zod validation
  types/
    index.ts            ← UPDATED: DepartmentRole, DepartmentBrief, DepartmentBriefs,
                                    CompetitorAnalysis.department_briefs
  queue/
    worker.ts           ← UPDATED: refreshDepartmentBriefs() + fire-and-forget
  api/
    routes.ts           ← UPDATED: POST /scans/:id/briefs
public/
  index.html            ← UPDATED: .briefs-grid CSS, renderDepartmentBriefs(),
                                    window.generateBriefs(), Briefs tab, SSE handler
demo/
  seed.ts               ← UPDATED: department_briefs in RIPPLING_RESULT (all 5 roles)
```

---

## DB Migration Checklist (cumulative — all new columns)

```bash
npm run db:push

# Columns added since v3.3:
# competitors:     url_map (jsonb), company_type (text)
# scans:           completeness_score (integer), completeness_tier (text), prev_scan_id (uuid)
# user_companies:  market_analysis (jsonb), market_analysis_at (timestamp)

# Deferred (add before Priority #5 — Email Digest):
# scans: change_score (integer), has_significant_changes (boolean)
# Reason: WHERE has_significant_changes = true is impossible to query cleanly from JSONB
```

---

## Part 10: Mirror Intelligence + Knowledge Base — v3.7

### The Problem (Recap)

Two interrelated architectural gaps:

**1. Self-analysis was broken.** `POST /api/company/analyze` ran the user's own product through the same orchestrator and Claude synthesis prompt designed for competitors. Claude framed it as outside-in ("this company has 45 open roles, pricing is competitive") when it should be inside-out ("your customers complain about X, you're vulnerable to Y"). The output was wrong and it never became *context* that made competitor analyses smarter.

**2. Every scan started from zero.** Claude synthesized each scan with no memory of previous scans. "Rippling raised prices again" was analyzed independently from the last time they raised prices 3 months ago. A system that accumulates intelligence over time would spot that this is a pattern.

### Feature 1: Mirror Intelligence (Self-Analysis)

**`src/agent/selfAnalysis.ts`** — A completely different synthesis prompt: "You are a market mirror analyst. Use external signals only: reviews, community posts, pricing perception, hiring patterns. Be honest, specific, direct."

The framing is explicitly outside-in: *"What does the market actually see when it looks at this company?"* — not what the company claims about itself.

**`SelfAnalysis` type:**
```typescript
interface SelfAnalysis {
  key_differentiators: string[];       // what you're genuinely better at (confirmed externally)
  market_vulnerabilities: string[];    // where you're exposed vs the market
  competitive_moats: string[];         // hard-to-copy advantages
  customer_perception_summary: string; // 1-2 sentences: how customers actually see you
  generated_at: string;
}
```

**Dual output from a single Claude call:** The self-analysis synthesis prompt asks Claude to return the standard synthesis JSON (signals, battle_card, summary) *plus* an embedded `self_analysis` object. One API call, two purposes. The worker extracts `self_analysis` and persists it to `user_companies` as a sync DB write — no extra API call, no extra latency.

**Context injection in all future competitor analyses:** In `buildUserPrompt()` inside `synthesis.ts`, if `userCompany.self_analysis` exists, a block is prepended before competitor data:

```
[KNOWN SELF-INTELLIGENCE — use this to make every signal specific to our actual gaps]
Our genuine differentiators: fast onboarding, startup-friendly pricing
Where we're vulnerable: no SSO, US-only payroll, no Slack integration
Hard to copy: SMB pricing, onboarding CS process
How customers actually see us: "Simple and effective for small teams, but limited as you grow"
```

**Before vs After this feature:**

> Before: "Suggested: Consider building enterprise SSO to compete with Rippling."

> After: "Rippling just shipped Slack + Teams SSO. Your own customer reviews flag missing SSO as your #1 complaint. This is a critical gap closing fast — fast-follow or lose enterprise expansion deals."

**Settings UI:** `renderSelfAnalysis()` shows a structured panel with three color-coded sections (green=differentiators, amber=vulnerabilities, blue=moats) and an italic customer perception quote. If no self-analysis yet: CTA to run "Analyze My Company." The panel re-renders live after a self-scan SSE stream completes.

### Feature 2: Intelligence Knowledge Base

**`src/agent/knowledgeExtractor.ts`** — After every competitor scan completes, a second Claude call extracts 1–5 key learnings as durable narrative prose documents. The system prompt enforces a specific writing style:

> *"Write in past tense, declarative narrative prose. NOT bullet points. NOT JSON key-value pairs. Be specific: include numbers, product names, pricing figures. Make each entry standalone — someone reading it 6 months later should fully understand it without the raw scan."*

**Why narrative prose, not JSON?**

A JSON entry might be: `{ type: "pricing", detail: "new tier" }` — useless without context.

A narrative entry: *"Rippling launched a Flex tier at $16/user/mo and simultaneously increased their Platform tier from $8 to $10. This is their second pricing restructure in 6 months, suggesting a deliberate dual-market strategy targeting both SMB wallet share and enterprise margin."* — This reads 6 months later and tells a complete story.

**Schema (`knowledge_entries` table):**
```
id uuid (PK)
org_id uuid → organizations (cascade)
competitor_id uuid → competitors (cascade)
scan_id uuid → scans (set null)   ← entries outlive their source scan
title text
body text
entry_type: "insight" | "pattern" | "opportunity" | "risk"
tags jsonb (string[])
created_at timestamp
```

`onDelete: "set null"` on `scan_id` is an explicit design choice: knowledge entries are the durable long-term record. If a scan is deleted (cleanup, privacy), the intelligence accumulation should survive.

**Context injection into future synthesis calls:** The orchestrator loads the latest 3 KB entries for the competitor before synthesis and passes them to `synthesizeWithClaude()`. They're injected as compact bullets (titles only — bodies are for the UI, not the prompt — token-efficient):

```
[KNOWLEDGE BASE — what we already know about Rippling from previous scans]
• [RISK] Downmarket push: Flex tier at $16/mo directly targets our SMB segment
• [PATTERN] Price increases are quarterly — Platform went $6→$8→$10 over 18 months
• [OPPORTUNITY] G2 complexity complaints rising every scan for 6 months
(Use historical context to identify patterns — don't repeat these unless materially changed)
```

**Knowledge Trail UI:** "Knowledge Trail" section in the Intelligence tab (loaded lazily when tab is opened). Each entry is a card with a type badge (INSIGHT/PATTERN/OPPORTUNITY/RISK), color-coded; title; narrative body; date. The history builds up automatically over time — by the 5th scan of a competitor, you have a readable intelligence trail showing how they evolved.

**Fire-and-forget extraction:** `updateKnowledgeBase()` is called after `setScanResult()` but before market synthesis. If extraction fails, the scan result is not affected — this is explicitly non-fatal.

### Worker Execution Sequence (updated)

```typescript
await setScanResult(scanId, result, prevScanId);

// 1. Sync: save self-analysis to company profile (no AI, DB write only, fast)
if (isSelfScan && result.self_analysis) {
  await saveSelfAnalysis(orgId, result.self_analysis).catch(warn);
}

// 2. Fire-and-forget: department briefs
refreshDepartmentBriefs(scanId, result, userCompany).catch(warn);

// 3. Fire-and-forget: knowledge base (competitor scans only)
if (!isSelfScan) {
  updateKnowledgeBase(scanId, result, competitor, userCompany, orgId).catch(warn);
}

// 4. Fire-and-forget: market synthesis
refreshMarketSynthesis(orgId).catch(warn);
```

### Schema Changes (v3.7)

**`user_companies` table — 2 new columns:**
- `self_analysis jsonb` — stores `SelfAnalysis` object
- `self_analysis_at timestamp` — when last analyzed

**New `knowledge_entries` table:**
- 8 columns; `scan_id` uses `onDelete: "set null"` (FK to scans)

### File Map (v3.7)

```
src/
  agent/
    selfAnalysis.ts       ← NEW: market mirror prompt + SelfSynthesisOutputSchema
    knowledgeExtractor.ts ← NEW: KB extraction prompt + KBOutputSchema
    orchestrator.ts       ← UPDATED: isSelfScan branch + KB context loading
    synthesis.ts          ← UPDATED: self-intelligence + knowledge context injection
  db/
    schema.ts             ← UPDATED: user_companies.selfAnalysis/At; knowledgeEntries table
  types/
    index.ts              ← UPDATED: SelfAnalysis, KnowledgeEntry; UserCompany/CompetitorAnalysis
  storage/
    index.ts              ← UPDATED: saveSelfAnalysis(), saveKnowledgeEntries(),
                                      getCompetitorKnowledgeEntries(), rowToUserCompany() update
  queue/
    index.ts              ← UPDATED: ScanJobData.isSelfScan?, addScanJob() 5th param
    worker.ts             ← UPDATED: isSelfScan routing + updateKnowledgeBase() fire-and-forget
  api/
    org.ts                ← UPDATED: isSelfScan:true on analyze; GET /competitors/:id/knowledge
  server.ts               ← UPDATED: demo knowledge endpoint + demo warroom knowledge field
public/
  index.html              ← UPDATED: CSS for self-analysis + knowledge trail; renderSelfAnalysis();
                                      renderKnowledgeTrail(); lazy-load; state.knowledge cache;
                                      SSE result handler updates self_analysis + invalidates cache
demo/
  seed.ts                 ← UPDATED: DEMO_SELF_ANALYSIS + DEMO_RIPPLING_KNOWLEDGE (3 entries)
```

---

## DB Migration Checklist (cumulative — all versions)

```bash
npm run db:push

# Columns added since v3.3:
# competitors:     url_map (jsonb), company_type (text)
# scans:           completeness_score (integer), completeness_tier (text), prev_scan_id (uuid)
# user_companies:  market_analysis (jsonb), market_analysis_at (timestamp)

# Columns added in v3.7:
# user_companies:  self_analysis (jsonb), self_analysis_at (timestamp)
# NEW TABLE:       knowledge_entries (id, org_id, competitor_id, scan_id, title, body,
#                  entry_type, tags, created_at)

# Columns added in v3.8:
# scans:           change_score (integer), has_significant_changes (boolean)
# user_companies:  email_digest_enabled (boolean), email_digest_frequency (text),
#                  email_digest_last_sent_at (timestamp)
```

---

## Part 11: Email Digest (v3.8)

### The Problem

All the intelligence RivalHQ builds — scored diffs, ranked signals, market synthesis, knowledge trail — lives in a dashboard that requires users to actively visit it. Competitive intelligence is most valuable when it's ambient: delivered to you, not waiting for you to remember to check.

The knowledge base (v3.7) made this especially visible. "Rippling has raised prices 3 times in 18 months" is a powerful signal — but only if you see it. Sitting in the war room it's invisible. In a weekly email digest, it's actionable.

Email digest solves the "active vs. passive" gap: RivalHQ becomes part of the user's routine rather than a dashboard they visit when they remember.

### Design Decisions

**No new AI calls.** The data is already there. `change_report.headline`, `signals` (ranked by severity), `summary`, `market_analysis` — all exist from the scan pipeline. The digest builder is a pure formatting function. Zero extra AI cost.

**Denormalized query columns on `scans`.** `change_score` and `has_significant_changes` are copied from `result.change_report` at scan-complete time. This makes the digest query clean: `WHERE has_significant_changes = true AND updated_at > $lastSent`. Without denormalization, this requires JSONB extraction inside a WHERE clause — messy and unindexable.

**No empty digests.** If there are no significant changes since the last send, the cycle skips silently. Users only get email when there's something worth saying.

**Resend via plain fetch, feature is fully optional.** Consistent with the codebase pattern (TinyFish + OpenRouter both use plain fetch, no SDK). If `RESEND_API_KEY` is not configured, `sendEmail()` returns `false` and logs a warning — the app runs fully without email.

**Email prefs on `user_companies`.** Three new columns: `email_digest_enabled`, `email_digest_frequency`, `email_digest_last_sent_at`. Same pattern as `market_analysis`, `self_analysis` — no new table, preferences live with the org profile.

**Scheduling: hourly tick with per-org threshold check.** The node-cron scheduler gets a second job at `"0 * * * *"` (every hour on the hour). Each org's timing is evaluated independently: daily = >23h since last send, weekly = >6 days since last send. Sends at the next hourly tick after the threshold is crossed.

### New `src/email/` Directory

Three new files implement the full email pipeline:

**`src/email/sender.ts`** — Thin fetch wrapper over the Resend REST API (`POST https://api.resend.com/emails`). Takes `to`, `subject`, `html` and returns `boolean`. If `RESEND_API_KEY` is missing, logs a warning and returns `false`. No error propagation — the scheduler handles the boolean.

**`src/email/digest.ts`** — Pure formatting function. No I/O, no AI, no side effects. Takes a `DigestPayload` and returns `{ subject, html }`. The HTML is table-based for email client compatibility (Gmail, Outlook, Apple Mail all handle tables reliably). Layout: header → per-competitor cards (one per changed competitor) → optional market synthesis snippet → footer with settings link. Severity color coding matches the war room: critical=#dc2626, high=#d97706, medium=#2563eb, low=#6b7280.

**`src/email/digestScheduler.ts`** — Orchestration layer. `runDigestCycle()` (exported, called by scheduler) fetches all orgs with digest enabled, checks timing for each, calls `sendDigestForOrg()` for any that are due. `sendDigestForOrg()` is internal — it fetches scans, market analysis, owner email; builds the payload; calls `buildDigest()` → `sendEmail()` → `markDigestSent()` if sent.

### Storage Extensions

Four new storage functions added to `src/storage/index.ts`:

```
getOrgsForDigest()           → all orgs where email_digest_enabled = true
getRecentSignificantScans()  → scans where has_significant_changes = true AND updated_at > since
                               deduped to one (latest) per competitor
markDigestSent()             → UPDATE email_digest_last_sent_at = NOW()
getOrgOwnerEmail()           → JOIN organizations.owner_id → users.email
```

`setScanResult()` extended to write `changeScore` + `hasSignificantChanges` from `result.change_report` at scan-complete time. `rowToScan()` reads them back. `rowToUserCompany()` maps all three new email prefs columns with conditional assignment (exactOptionalPropertyTypes pattern).

### API + Frontend

`PUT /api/company` (in `src/api/org.ts`) extended to accept `email_digest_enabled: boolean` and `email_digest_frequency: "daily" | "weekly"`. The Zod schema validates, the handler maps camelCase before calling `updateUserCompany()`.

Settings tab in `public/index.html` gets a new "Email Digest" section below the self-analysis panel:
- Toggle checkbox: "Weekly Intelligence Digest" (label updates based on frequency)
- Frequency selector: weekly/daily (hidden when digest is disabled)
- Last sent timestamp (mono, dimmed)
- Status message area

`window.saveDigestPrefs()` handles `onchange` from both the checkbox and the select — updates `state.company`, toggles frequency row visibility, shows 3-second success confirmation.

### TypeScript Strictness Note

`exactOptionalPropertyTypes` required one specific fix in `digestScheduler.ts`. The `buildDigest()` payload has `marketAnalysis?: MarketAnalysis`. The naïve approach `{ ..., marketAnalysis: marketAnalysis ?? undefined }` fails because `undefined` cannot be assigned to `MarketAnalysis` in strict mode. Fix: build the base payload object first, then conditionally assign the optional field:

```typescript
const digestPayload: Parameters<typeof buildDigest>[0] = { orgName, period, competitors, appUrl };
if (marketAnalysis) digestPayload.marketAnalysis = marketAnalysis;
```

This is the standard pattern throughout the codebase for all optional fields.

### File Map

```
src/
  db/
    schema.ts       ← UPDATED: scans.changeScore + hasSignificantChanges;
                               userCompanies.emailDigestEnabled/Frequency/LastSentAt
  types/
    index.ts        ← UPDATED: ScanJob.change_score?, has_significant_changes?;
                               UserCompany.email_digest_enabled?, frequency?, last_sent_at?
  config/
    index.ts        ← UPDATED: RESEND_API_KEY (optional), RESEND_FROM_EMAIL (optional)
  storage/
    index.ts        ← UPDATED: setScanResult, rowToScan, rowToUserCompany, updateUserCompany;
                               NEW: getOrgsForDigest, getRecentSignificantScans,
                                    markDigestSent, getOrgOwnerEmail
  email/            ← NEW DIRECTORY
    sender.ts       ← NEW: Resend fetch wrapper (graceful no-op without API key)
    digest.ts       ← NEW: Pure HTML email builder (DigestPayload → subject + html)
    digestScheduler.ts ← NEW: runDigestCycle() + sendDigestForOrg() orchestration
  queue/
    scheduler.ts    ← UPDATED: hourly cron "0 * * * *" → runDigestCycle()
  api/
    org.ts          ← UPDATED: UpdateCompanySchema + handler for email prefs
public/
  index.html        ← UPDATED: .digest-section/.digest-status CSS; Email Digest section
                               in renderSettings(); window.saveDigestPrefs()
```

---

## Current State: v3.8

**Completed priorities:**
1. ✅ Dynamic URL discovery + completeness validation (v3.3)
2. ✅ Change detection / diff engine (v3.4)
3. ✅ Cross-competitor synthesis (v3.5)
4. ✅ Department knowledge base + intelligence framing (v3.6)
5. ✅ Mirror Intelligence + persistent knowledge base (v3.7)
6. ✅ Email digest — daily/weekly delivery of change reports (v3.8)

**Next priorities:**
7. Routes builder — Slack, Salesforce, Confluence delivery connectors.
8. Scheduled scans improvement — smarter scheduling based on change velocity (scan fast-moving competitors more often).

---

## Part 12: Intelligence-First Architecture (v4.0)

### Phase 1a — Job Posting Intelligence ✅

Hiring data was being collected but never analyzed for *what it means*. Added an inference block in `src/agent/synthesis.ts` that reads role patterns and translates them into product strategy signals before calling Claude.

Pattern detection:
- `/ml|machine learning|ai engineer|llm|nlp/` → "AI/ML product investment"  
- `/enterprise|solutions engineer|account executive|enterprise sales/` → "Enterprise GTM expansion"
- `/compliance|security|soc2|iso|gdpr/` → "Compliance/security product push"
- `/mobile|ios|android|react native/` → "Mobile product investment"
- `/devrel|developer advocate|api/` → "Developer/API ecosystem build-out"
- Engineering-heavy vs sales-heavy ratio → GTM motion inference

These signals are injected into the Claude prompt as a `HIRING INTELLIGENCE (inferred product bets)` block, grounding synthesis in actual role data.

### Phase 1b — Trend Detection ✅

Single-scan intelligence is noise. A pricing change means nothing. Three pricing changes in a row means a GTM experiment. Built cross-scan pattern detection.

**New file: `src/agent/trendAnalyzer.ts`**

`analyzeTrends(current, previousScans[]) → TrendSignal[]`

Five pattern types detected:

| Pattern | Trigger | Severity |
|---|---|---|
| `pricing_pattern` | ≥2 previous scans with pricing changes | critical/high |
| `hiring_acceleration` | ≥2 scans with positive hiring delta | high/medium |
| `sentiment_decline` | ≥2 scans with negative review delta | high/medium |
| `signal_escalation` | Same signal type across ≥2 previous scans | critical/high |
| `product_velocity_change` | Product acceleration signal appears for first time after stable scans | high |

**Wire-in: `src/queue/worker.ts`**

After diff computation, before `setScanResult()`:
1. Load previous 3 completed scans for this competitor via `getPreviousNCompletedScans()`
2. Extract `result` from each, filter nulls
3. Call `analyzeTrends(result, prevAnalyses)`
4. Store `result.trend_signals` — persisted with scan result in DB

**New storage function: `getPreviousNCompletedScans(competitorId, orgId, excludeId, n)`**

**Type: `trend_signals?: TrendSignal[]` on `CompetitorAnalysis`**

**Frontend:**
- `renderTrendSignals()` — "Pattern Intelligence" box shown above knowledge trail in Intelligence tab
- Severity color-coding: critical=red, high=amber, medium=indigo
- Each signal shows: title, description, type tag, confidence, scan count
- Demo data: 3 trend signals on Rippling (pricing_pattern critical, hiring_acceleration high, signal_escalation critical)

### Phase 1d — Ask Your CI (RAG Chat) ✅

Built a floating chat interface that answers competitive intelligence questions using *only* the org's own scan data.

**New file: `src/agent/ciChat.ts`**

`answerCIQuestion(question, ChatContext) → CIChatResponse`

Context built from: all competitors' latest analyses + knowledge entries + self-analysis. Claude is instructed to answer exclusively from provided data (no hallucination). Temperature 0.1 for grounded factual answers.

**New storage function:** `getCIChatContext(orgId)` — loads all competitors with latest scans + knowledge entries in one call.

**API:** `POST /api/ci-chat` + `POST /api/demo/ci-chat`

**Frontend:** Floating "Ask CI" button (bottom-right, acid green), expandable chat panel with suggestion chips, message history, animated loading indicator.

---

## Current State: v4.0 (Intelligence-First Phase 1 — in progress)

**Completed:**
1. ✅ Dynamic URL discovery + completeness validation (v3.3)
2. ✅ Change detection / diff engine (v3.4)
3. ✅ Cross-competitor synthesis (v3.5)
4. ✅ Department knowledge base + intelligence framing (v3.6)
5. ✅ Mirror Intelligence + persistent knowledge base (v3.7)
6. ✅ Email digest — daily/weekly delivery of change reports (v3.8)
7. ✅ Job posting intelligence — hiring → product bet inference
8. ✅ Trend detection — cross-scan pattern engine
9. ✅ Ask Your CI — RAG chat over org's intelligence

**In progress:**
- Phase 1c: Signal ranking engine — score + surface top 3, kill noise
- Phase 1e: Synthesis prompt overhaul — deal-specific, org-context-aware

---

## Part 13: Intelligence Delivery + Field Loop (v4.0 continued)

### Phase 1c — Signal Ranking Engine ✅

Signals were displayed in the order Claude returned them — no prioritization. Built a pure scoring function that ranks signals by business impact.

**New file: `src/agent/signalRanker.ts`**

`rankSignals(signals[], topN?) → RankedSignal[]`

Scoring model:
- `SEVERITY_BASE`: critical=100, high=70, medium=40, low=15
- × relevance multiplier: `relevant_to_you` = 1.5×
- + `TYPE_URGENCY` bonus per signal type (pricing_change=+20, enterprise_push=+18, funding_signal=+16, etc.)
- + evidence quality bonus (up to +12 for 4+ evidence items)
- + action quality bonus (+5 if recommended_action > 20 chars)

Signals sorted descending by score. Top 3 marked `is_top_signal: true`.

**Frontend:**
- `rankSignals()` client-side pure function mirrors server scoring
- Signals render in ranked order
- `#1` signal gets `TOP PRIORITY` green badge
- `#2-3` get `#N` position badge
- Top signal cards get subtle acid-green outline
- Overview card shows ranked #1 signal with `TOP` badge

### Phase 1e — Synthesis Prompt Overhaul ✅

Rebuilt the synthesis system prompt from "generic analyst" to "embedded GTM strategist with direct org context."

Key changes:
- Output quality bar with explicit good/bad examples baked in
- Severity definitions anchored to business time horizon (critical = respond this week)
- Battle card entries must be "verbatim-usable in a live sales call"
- recommended_action must reference MY company's specific product or gap
- Signals threatening active pipeline get severity bumped one level
- summary: opens with market posture → #1 pipeline threat → single best counter-move

### Phase 2a — Slack Integration ✅

**New file: `src/integrations/slack.ts`**

`sendCriticalSignalAlert(analysis, signals[], webhookOverride?)` — sends Block Kit formatted alert with:
- Color-coded attachment (red=critical, amber=high)
- Signal title + description
- 2 evidence bullets
- Recommended action
- Context footer (competitor + date + signal count)

`sendSlackDigestSummary(orgName, entries[])` — weekly/daily digest summary.

**Config:** `SLACK_WEBHOOK_URL` in `.env` (global). Per-org webhook URL stored on `user_companies.slack_webhook_url` — takes precedence over global env.

**Settings UI:** New "Slack Integration" section in Settings tab with:
- Webhook URL input
- "Alert on Critical/High Signals" toggle
- Save button

**Worker integration:** After scan completes, if org has Slack alerts enabled AND critical/high signals exist → fire alert immediately.

### Phase 2c — ICP Positioning Matrix ✅

**New file: `src/agent/icpPositioning.ts`**

`generatePositioningMatrix(analysis, company) → PositioningMatrix`

Produces per-competitor win/loss map:
- `win_conditions[]`: segment + reason + verbatim proof point + confidence
- `loss_conditions[]`: segment + reason + risk level + rep mitigation action
- `positioning_summary`: 2-sentence executive framing

**Worker:** `refreshPositioningMatrix()` fire-and-forget after scan. `POST /scans/:id/positioning` for manual generation.

**Frontend:** "ICP" tab (acid green) on competitor detail. Two-column grid: Win vs Avoid. Each card shows segment (bold), reason, proof quote (acid styled), confidence/risk badge. Empty state with "Generate ICP Matrix" button.

**Demo data:** Detailed Rippling positioning matrix with 3 win conditions + 3 loss conditions (SSO gap, international payroll, Slack integration).

### Phase 3b — Win/Loss Synthesis ✅

Closes the field intelligence loop: reps paste deal notes → Claude extracts CI → knowledge base updated.

**New file: `src/agent/winLoss.ts`**

`analyzeWinLoss(notes, companyName, competitorNames[]) → WinLossAnalysis`

Extracts:
- `WinLossSignal[]`: competitor, outcome, reason, quotes, strengths/weaknesses cited, intelligence tags
- `summary`: what happened + one change that could flip similar deals
- `knowledge_entries[]`: durable KB entries written back to database as `deal_note` type

**Schema:** Added `"deal_note"` to `knowledgeEntries.entryType` enum + `KBEntry.entry_type` + `KnowledgeEntry.entry_type` in types.

**API:** `POST /api/win-loss` — validates notes, calls Claude, persists KB entries to matched competitors.

**Frontend:** "Win/Loss" FAB button (purple gradient, right of CI chat button). Expandable panel with text area + submit. Results show outcome-colored signal cards with key quotes + gap callouts + green "N ENTRIES ADDED TO KNOWLEDGE BASE" confirmation.

### File Map (v4.0 additions)

```
src/
  agent/
    signalRanker.ts     ← NEW: Pure scoring + ranking of StrategicSignal[]
    icpPositioning.ts   ← NEW: Claude → PositioningMatrix (win/loss per competitor)
    winLoss.ts          ← NEW: Claude → CI extraction from deal notes
    trendAnalyzer.ts    ← NEW: Cross-scan pattern detection (5 pattern types)
    synthesis.ts        ← UPDATED: Overhauled system prompt + rules block
    knowledgeExtractor.ts ← UPDATED: Added "deal_note" entry_type
  integrations/
    slack.ts            ← NEW: Slack webhook alerts (Block Kit)
  queue/
    worker.ts           ← UPDATED: trend analysis + ICP matrix + Slack alert wiring
  api/
    routes.ts           ← UPDATED: POST /scans/:id/positioning
    org.ts              ← UPDATED: POST /win-loss; Slack fields in UpdateCompanySchema
  db/
    schema.ts           ← UPDATED: slack_webhook_url, slack_alerts_enabled on userCompanies
                                   "deal_note" added to knowledgeEntries.entryType enum
  types/
    index.ts            ← UPDATED: UserCompany.slack_*; KnowledgeEntry.deal_note;
                                   CompetitorAnalysis.trend_signals + positioning_matrix
  storage/
    index.ts            ← UPDATED: rowToUserCompany + updateUserCompany for Slack fields;
                                   getPreviousNCompletedScans() new function
  demo/
    seed.ts             ← UPDATED: trend_signals + positioning_matrix on RIPPLING_RESULT
public/
  index.html            ← UPDATED: signal ranking CSS + JS; trend signals panel;
                                   ICP tab + renderPositioningMatrix; Win/Loss FAB + panel
```

---

## Current State: v4.0 Phase 1+2+3 Complete

**All features implemented:**
1. ✅ Job posting intelligence — hiring → product strategy inference
2. ✅ Trend detection — 5 cross-scan pattern types, UI in Intelligence tab
3. ✅ Ask Your CI — RAG chat, grounded in org's own scan data
4. ✅ Signal ranking — business impact score, top 3 surfaced with priority badges
5. ✅ Synthesis overhaul — deal-specific, org-context-aware, quality bar examples
6. ✅ Slack integration — per-org webhook, critical/high signal alerts
7. ✅ ICP Positioning Matrix — where we win/lose per competitor, Claude-powered
8. ✅ Win/Loss synthesis — field intelligence loop from deal notes to knowledge base
