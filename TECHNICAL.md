# RivalHQ — Technical Architecture Reference

This document covers every major feature: what it does, how it works conceptually, and how it is implemented in code.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Scan Pipeline — Data Quality (v3.3)](#2-scan-pipeline--data-quality-v33)
3. [Change Detection / Diff Engine (v3.4)](#3-change-detection--diff-engine-v34)
4. [Cross-Competitor Market Synthesis (v3.5)](#4-cross-competitor-market-synthesis-v35)
5. [Department Intelligence Briefs (v3.6)](#5-department-intelligence-briefs-v36)
6. [Mirror Intelligence + Knowledge Base (v3.7)](#6-mirror-intelligence--knowledge-base-v37)
7. [Email Digest (v3.8)](#7-email-digest-v38)
8. [Auth, Multi-Tenancy + Security](#8-auth-multi-tenancy--security)
9. [Competitor Discovery (AI-Assisted)](#9-competitor-discovery-ai-assisted)
10. [Real-Time Streaming (SSE)](#10-real-time-streaming-sse)
11. [Background Job System (BullMQ)](#11-background-job-system-bullmq)
12. [Storage Layer](#12-storage-layer)
13. [Frontend Architecture](#13-frontend-architecture)
14. [Demo Mode](#14-demo-mode)

---

## 1. System Overview

**RivalHQ** is a competitive intelligence platform. Users add competitor companies, the system automatically scrapes public data (pricing pages, job boards, changelogs, reviews, news, Reddit, etc.), passes it to an AI synthesis engine, and delivers structured intelligence: strategic signals, battle cards, market synthesis, and department-specific briefs.

### Runtime Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 22, TypeScript 5.7 (strict + exactOptionalPropertyTypes) |
| HTTP Framework | Hono 4.6 + @hono/node-server |
| Database | PostgreSQL via Drizzle ORM |
| Auth | better-auth (email/password + Google OAuth) |
| Job Queue | BullMQ + ioredis |
| Browser Agent | TinyFish (external SSE-based automation API) |
| AI Synthesis | Anthropic Claude 3.5 Sonnet |
| Frontend | Vanilla JS ES modules (no build step, no framework) |

### Request Flow (simplified)

```
User adds competitor
  → POST /api/competitors → DB insert
  → POST /api/scans → addScanJob() → BullMQ queue
  → GET /api/scans/:id/stream → SSE stream opens
  → Worker picks up job → runScan() → TinyFish + Claude
  → SSE events pushed (log, progress, result, done)
  → Frontend updates in real-time
```

### Entry Point

`src/server.ts` — registers middleware (security headers, CORS, rate limiting), mounts route groups (`/auth/*`, `/api/*`, static files), and calls `startWorker()` + `startScheduler()`.

---

## 2. Scan Pipeline — Data Quality (v3.3)

### Concept

The old pipeline guessed URLs (`/pricing`, `/careers`). Wrong guesses meant scraping 404 pages. Claude synthesized from garbage data without knowing it was garbage.

The new pipeline has 5 explicit steps with quality gates at each stage.

### Pipeline Steps

```
[0] RECON   → Discover real URLs + classify company type (cached 30 days)
[1] PLAN    → Build adaptive source list from discovered URLs
[2] FETCH   → TinyFish scrapes each source independently
[3] VALIDATE → Build DataBlocks, compute completeness score 0–100
[4] GATE    → Skip synthesis if score < 30 (insufficient data)
[5] SYNTHESIZE → Claude analysis
```

### Step 0: Recon (`src/agent/recon.ts`)

TinyFish visits the competitor homepage and returns:
- Internal URLs: pricing, careers, blog, changelog pages
- Third-party profiles: G2, Trustpilot, ProductHunt, Crunchbase, LinkedIn, Twitter
- `company_type`: `b2b_saas | b2c | dev_tool | marketplace | agency | unknown`

Result stored on `competitors.url_map` (jsonb) + `competitors.company_type`. TTL: 30 days (checked by `isReconStale(url_map.discovered_at)`). Second scan of the same competitor skips recon entirely.

### Step 1: Source Planning (`src/agent/sourcePlanner.ts`)

```typescript
planSources(requestedSources, urlMap, companyType, baseUrl, companyName): PlannedSource[]
```

Priority tiers determine fallback behavior:
- **Critical** (pricing, jobs): always included, use guessed URL if not discovered
- **Important** (changelog, reviews_g2, reviews_trustpilot): always included, use guessed URL fallback
- **Supplemental** (blog, news, reddit, producthunt, crunchbase, linkedin_company): only included if discovered URL exists; skipped otherwise

Company-type filtering: G2 skipped for `b2c` (B2B reviews service). Changelog + ProductHunt skipped for `agency`.

External platforms (G2, Trustpilot, News, Reddit, ProductHunt, Crunchbase) use fixed search URL patterns — they don't need a discovered URL.

### Step 2: Fetch (`src/agent/orchestrator.ts`)

Each planned source runs `runAgent()` sequentially. `runAgent()` calls TinyFish with a source-specific `goal` (from `buildGoal()` in `extractor.ts`). Events are streamed back via SSE: `THINKING`, `ACTION`, `PROGRESS` events are forwarded to the scan log.

Results collected as `RawResult[]` — each has `{ source, url, success, data, error? }`.

### Step 3: Validate (`src/agent/validator.ts`)

```typescript
buildDataBlocks(rawResults: RawResult[]): DataBlock[]
scoreCompleteness(blocks: DataBlock[]): { score: number; tier: CompletenessTier }
```

Each `DataBlock`:
```typescript
{
  source: DataSource,
  status: "complete" | "partial" | "failed" | "skipped",
  confidence: "high" | "medium" | "low",
  items_found: number,
  url_used: string,
  fetched_at: string,
  error?: string,
}
```

Scoring formula:
```
score = Σ (weight[source] × confidence_multiplier)
Critical:     25 pts × (high=1.0 | medium=0.6 | low=0.3)
Important:    15 pts × multiplier
Supplemental:  5 pts × multiplier

Tiers: sufficient ≥ 60 | partial 30–59 | insufficient < 30
```

### Step 4: Gate

If `completeness_tier === "insufficient"`, synthesis is skipped. The `SYNTHESIS_SKIPPED` constant (in `orchestrator.ts`) is returned — a valid `CompetitorAnalysis` shape with a single explanatory signal, empty battle card, and a placeholder summary. No wasted AI API calls.

### Step 5: Synthesize (`src/agent/synthesis.ts`)

`synthesizeWithClaude(intelligence, userCompany, options)` — sends structured intelligence to Claude via Anthropic. Returns `{ signals, battle_card, summary, ok, attempts }`. Up to 3 attempts with 15s delay. All output is Zod-validated.

### Data Flow Through Storage

`setScanResult(scanId, result, prevScanId)` — writes `CompetitorAnalysis` to `scans.result` (jsonb) and denormalizes `completeness_score` + `completeness_tier` as top-level columns for queryability.

---

## 3. Change Detection / Diff Engine (v3.4)

### Concept

A point-in-time snapshot is less useful than a diff. "187 open roles" is noise. "+42 roles since last scan (+22%)" is a signal. The diff engine runs after every scan and computes what changed across 4 dimensions.

### Implementation (`src/agent/differ.ts`)

```typescript
diffAnalyses(current: CompetitorAnalysis, previous: CompetitorAnalysis): ChangeReport
```

Pure deterministic function — no AI involved. Four sub-diffing functions:

**`diffPricing()`** — Compares `intelligence.pricing` between scans:
- `tier_added` / `tier_removed` — new tiers appearing or disappearing
- `price_changed` — same tier name, different price
- `model_changed` — billing model switch (per-seat → flat-rate)
- `free_tier_changed`, `trial_changed`

**`diffHiring()`** — Compares `intelligence.jobs.total_count`:
- `hiring_delta`: absolute change (e.g., +42)
- `hiring_delta_pct`: percentage change (e.g., +22%)

**`diffChangelog()`** — Finds releases in current scan not present in previous scan. Deduplication key: `${entry.title}-${entry.date}`.

**`diffReviews()`** — Compares `intelligence.reviews.overall_score`. Returns delta (e.g., -0.4).

**Scoring:**
```
Each pricing change: 20 pts
Hiring delta:        scaled by % change, max 25 pts
Each new release:    5 pts, max 20 pts
Review drop:         scaled by delta magnitude, max 20 pts
Total capped at 100. has_significant_changes = score ≥ 20.
```

**`ChangeReport` output:**
```typescript
{
  scan_id, compared_to_scan_id, compared_to_date, days_since_last_scan,
  pricing_changes: PricingChange[],
  hiring_delta: number | null,
  hiring_delta_pct: number | null,
  new_releases: ChangelogEntry[],
  review_score_delta: number | null,
  change_score: number,          // 0–100
  headline: string,              // "2 pricing changes · Hiring up 29%"
  has_significant_changes: boolean,
}
```

### Integration

Worker (`src/queue/worker.ts`) calls `getPreviousCompletedScan(competitorId, orgId, scanId)` after each scan. If a previous scan exists with a non-null result, `diffAnalyses()` runs and `result.change_report` is attached before `setScanResult()`.

`setScanResult()` accepts an optional `prevScanId` and writes it to `scans.prev_scan_id` — creating a linked list of scan history.

### Frontend

`renderChangeReport(report)` in `index.html` renders a change section at the top of the Intelligence tab. Color-coded severity borders. Type badges (PRICING, HIRING, PRODUCT, REVIEWS). Overview cards show the change headline when `has_significant_changes`.

---

## 4. Cross-Competitor Market Synthesis (v3.5)

### Concept

Per-competitor analysis is limited. You can't see market-wide patterns from individual reports. If all 3 competitors are raising prices simultaneously, that's a market signal. This feature synthesizes across all competitors simultaneously.

### Implementation (`src/agent/marketSynthesis.ts`)

```typescript
synthesizeMarket(analyses: CompetitorAnalysis[], userCompany: UserCompany): Promise<MarketAnalysis | null>
```

**Input construction:** Each competitor is summarized to ~200 tokens (top 5 signals, summary, change headline) before the prompt is built. This keeps the full prompt under ~2000 tokens regardless of how many competitors exist.

**Output (Zod-validated):**
```typescript
MarketAnalysis {
  market_signals: MarketSignal[],    // 2–5 cross-competitor patterns
  consensus_weaknesses: string[],    // shared weaknesses = your openings
  product_convergence: string[],     // features becoming table stakes
  threat_ranking: MarketThreat[],    // ALL competitors ranked by threat level
  your_best_opportunity: string,     // single most actionable gap
  overall_narrative: string,         // 2–3 sentence market overview
  market_position: "leading" | "competitive" | "at_risk" | "unknown",
  generated_at: string,
  competitor_count: number,
}
```

`MarketSignalType`: `pricing_trend | product_convergence | shared_weakness | hiring_surge | market_shift`

**Prompt rule:** A market signal is ONLY valid if it involves 2+ competitors. Single-competitor observations are explicitly forbidden.

### Trigger Logic

Fire-and-forget from worker after every scan. Two gates:
1. **Debounce:** If `market_analysis_at` is less than 2 minutes old, skip (handles bulk batches)
2. **Data gate:** Skip if fewer than 2 competitors have `completeness_tier !== 'insufficient'`

Manual trigger: `POST /api/market-synthesis`

### Storage

`user_companies.market_analysis jsonb` + `market_analysis_at timestamp`. One record per org — always the latest synthesis. No history kept (current synthesis always reflects latest scan data for all competitors).

### Frontend

`renderMarketAnalysis()` in the Overview tab:
- Market position badge (leading=green, competitive=blue, at_risk=red, unknown=gray)
- Market signals grid with severity color coding
- Threat ranking table (competitor + threat level + reason)
- Consensus weaknesses (amber bullets)
- Product convergence / table stakes (blue bullets)
- "Your Best Opportunity" callout box (green border)
- Overall narrative paragraph

---

## 5. Department Intelligence Briefs (v3.6)

### Concept

A Sales rep needs deal ammunition (verbatim talking points). A Product Manager needs feature gap analysis. A CEO needs strategic threat assessment. Same raw intelligence, completely different framings. One Claude call produces all 5 department packages simultaneously.

### Implementation (`src/agent/departmentBriefs.ts`)

```typescript
generateDepartmentBriefs(analysis: CompetitorAnalysis, userCompany: UserCompany): Promise<DepartmentBriefs | null>
```

**Input:** Compact synthesized layer — top 6 signals, battle card (strengths/weaknesses/how_you_win), summary, change headline. ~1500 tokens. Does NOT resend raw intelligence.

**Prompt framing per department:**
- **Sales:** "Deal-level tactics. Talking points usable verbatim in a prospect conversation."
- **Product:** "Feature gaps and velocity signals. Usable in sprint planning."
- **Marketing:** "Positioning counter-plays and messaging gaps. Usable in campaign briefs."
- **Leadership:** "Threat level, financial signals, strategic moves. Usable in board meetings."
- **Customer Success:** "Their customer pain points = your retention opportunities. Verbatim-usable in win-back calls."

**Output structure:**
```typescript
DepartmentBriefs {
  sales: DepartmentBrief,
  product: DepartmentBrief,
  marketing: DepartmentBrief,
  leadership: DepartmentBrief,
  customer_success: DepartmentBrief,
  generated_at: string,
}

DepartmentBrief {
  role: DepartmentRole,
  headline: string,           // 1 sentence summary
  key_points: string[],       // 3–5 specific bullets
  talking_points: string[],   // 2–3 verbatim-usable sentences
  watch_out_for: string[],    // 1–2 specific risks
}
```

### Storage

Stored as `CompetitorAnalysis.department_briefs` inside the `result jsonb` column — no schema change needed. `updateScanResult(scanId, updatedResult)` patches the already-saved result in-place.

### Trigger

Fire-and-forget from worker after `setScanResult()`. If generation fails, the scan result is not affected. Manual trigger: `POST /api/scans/:id/briefs`.

### Frontend Security

All brief content rendered through `esc(str)` (HTML escape) before insertion. LLM output is never injected as raw HTML — XSS protection for AI-generated text.

### Frontend

"Briefs" tab (purple accent) in competitor detail view. 5 role cards in 2-column responsive grid. Color-coded top border: blue=Sales, green=Product, purple=Marketing, amber=Leadership, cyan=Customer Success. "Generate Briefs" button shown if not yet generated.

---

## 6. Mirror Intelligence + Knowledge Base (v3.7)

### Feature A: Mirror Intelligence (Self-Analysis)

#### Concept

When users scan their own company ("Analyze My Company"), the standard competitor synthesis prompt is wrong — it frames the output as observations about a competitor. The user needs the opposite: "What does the market see when it looks at us? Where are we genuinely vulnerable?"

The mirror prompt runs external signals only — reviews, community posts, hiring patterns, pricing perception — and returns an honest outside-in view.

#### Implementation (`src/agent/selfAnalysis.ts`)

Different system prompt:
> *"You are a market mirror analyst. You help B2B SaaS companies understand how the market perceives them — not how they see themselves. Use external signals only. Be honest, specific, and direct."*

`SelfSynthesisOutputSchema` extends the standard synthesis schema with an additional `self_analysis` object:

```typescript
SelfAnalysis {
  key_differentiators: string[];       // confirmed by external data
  market_vulnerabilities: string[];    // confirmed gaps/complaints
  competitive_moats: string[];         // hard-to-copy advantages
  customer_perception_summary: string; // 1–2 sentence honest assessment
  generated_at: string;
}
```

One Claude call returns the full synthesis output (signals, battle_card, summary) *plus* the embedded `self_analysis`. The worker extracts `self_analysis` from `result` and writes it to `user_companies` synchronously (DB write only — fast, no AI call).

#### Context Injection in All Future Competitor Scans

`buildUserPrompt()` in `synthesis.ts` checks `userCompany.self_analysis`. If it exists, prepends:

```
[KNOWN SELF-INTELLIGENCE — use this to make every signal specific to our actual gaps]
Our genuine differentiators: {key_differentiators joined by "; "}
Where we're vulnerable: {market_vulnerabilities joined by "; "}
Hard to copy (our moats): {competitive_moats joined by "; "}
How customers actually see us: "{customer_perception_summary}"
```

This transforms generic signals ("consider building SSO") into specific, contextualized ones ("Rippling shipped SSO, your #1 customer complaint is missing SSO — this gap is closing fast").

#### isSelfScan Routing

The `isSelfScan` boolean flows: `addScanJob(scanId, competitorId, orgId, 5, true)` → `ScanJobData.isSelfScan` → worker → `runScan(..., isSelfScan)` → orchestrator branches to `synthesizeSelf()` vs `synthesizeWithClaude()`.

### Feature B: Intelligence Knowledge Base

#### Concept

After every competitor scan, a Claude call extracts 1–5 key learnings as durable narrative prose documents. These accumulate in `knowledge_entries` per competitor. The latest 3 are injected into future synthesis calls — giving Claude historical context about this competitor's trajectory.

Key design constraint: **narrative prose, not JSON**. An entry should be readable standalone 6 months later without the original scan.

#### Implementation (`src/agent/knowledgeExtractor.ts`)

System prompt: "competitive intelligence archivist" — explicit writing rules:
- Past tense, declarative narrative
- No bullet points, no key-value pairs
- Include specific numbers, product names, pricing figures
- Each entry standalone — reads fully without the source scan

Entry types:
- **insight** — notable observation about strategy, product, or market position
- **pattern** — something recurring (second pricing change, continued hiring)
- **opportunity** — confirmed gap or weakness = concrete opening for you
- **risk** — move, capability, or trajectory that threatens your position

`KBEntry = { title: string; body: string; entry_type: string; tags: string[] }`

`KBOutputSchema` validates 1–5 entries, each with `body` 20–600 chars. 2 attempts, 10s delay.

#### Storage (`knowledge_entries` table)

```
id            uuid (PK)
org_id        uuid → organizations (cascade delete)
competitor_id uuid → competitors (cascade delete)
scan_id       uuid → scans (set null)    ← entries survive scan deletion
title         text
body          text
entry_type    text enum
tags          jsonb (string[])
created_at    timestamp
```

`onDelete: "set null"` on `scan_id` is intentional: entries are the durable intelligence record. Source scans are ephemeral and may be cleaned up; the accumulated knowledge trail should persist.

#### Context Injection

Orchestrator (`src/agent/orchestrator.ts`) loads `knowledgeContext` (3 entries) before synthesis:

```typescript
knowledgeContext = await getCompetitorKnowledgeEntries(competitor.id, competitor.org_id, 3);
const result = await synthesizeWithClaude(intelligence, userCompany, { knowledgeContext });
```

Injected in `buildUserPrompt()` as compact bullets (titles only — token-efficient; bodies rendered in UI):

```
[KNOWLEDGE BASE — what we already know about {competitor} from previous scans]
• [RISK] Downmarket push: Flex tier targets our SMB segment
• [PATTERN] Price increases are quarterly — went $6→$8→$10 over 18 months
(Use historical context to identify patterns — don't repeat unless materially changed)
```

#### Knowledge Trail UI

Shown in the Intelligence tab (after change report section, before signals). Lazily loaded: `switchTab('intelligence')` calls `loadCompetitorKnowledge(competitorId)` if not in `state.knowledge` cache. SSE `result` event handler deletes the cache entry (`delete state.knowledge[competitorId]`) so the next tab open re-fetches.

Each card: type badge (color-coded) + title + narrative body paragraph + date. No cards shown if no entries yet.

---

## 7. Email Digest (v3.8)

### What It Does

Delivers a formatted HTML email summarizing significant competitor changes since the last send. Users opt in per organization, choose daily or weekly frequency, and only receive email when there is something worth reading (no empty digests).

### Architecture

```
Hourly cron (node-cron "0 * * * *")
  → runDigestCycle()
    → getOrgsForDigest()           — all orgs with email_digest_enabled = true
    → for each org:
        isDue(frequency, lastSentAt)?
          daily  → ageMs > 23h
          weekly → ageMs > 6 days
        → getRecentSignificantScans(orgId, since)
            — WHERE has_significant_changes = true AND updated_at > since
            — deduped to latest scan per competitor
        → if no scans: skip (no empty digests)
        → getMarketAnalysis(orgId)  — optional section
        → getOrgOwnerEmail(orgId)   — JOIN orgs → users
        → buildDigest(payload)      — pure HTML formatting
        → sendEmail(to, subject, html)  — Resend REST API
        → markDigestSent(orgId)     — UPDATE email_digest_last_sent_at = NOW()
```

The key insight: this entire pipeline does zero AI work. All content already exists — `change_report.headline`, ranked `signals`, `summary`, `market_analysis`. The digest is a pure formatting pass over data from the scan pipeline.

### Denormalized Query Columns

`scans.change_score` and `scans.has_significant_changes` are written at scan-complete time (inside `setScanResult()`), copied from `result.change_report`. This is the critical design choice that makes digest queries fast and clean:

```sql
-- What we need:
WHERE has_significant_changes = true AND updated_at > $last_sent

-- Without denormalization, this would require:
WHERE (result->'change_report'->>'has_significant_changes')::boolean = true
-- That's unindexable and fragile.
```

### Email HTML (`src/email/digest.ts`)

`buildDigest()` is a pure function — no I/O, no AI, no side effects. Input: `DigestPayload`. Output: `{ subject, html }`.

HTML uses table-based layout (not CSS grid/flexbox) because Outlook and many corporate email clients do not render modern CSS. White background, dark text, standard web-safe fonts.

Structure:
1. **Header** — "RivalHQ Intelligence" + period label (Weekly / Daily)
2. **Per-competitor cards** — one per changed competitor, with headline, change score badge, top 3 signals (color-coded by severity), summary paragraph
3. **Market analysis snippet** (optional) — key insight from `market_analysis.key_insight` if available
4. **Footer** — "View full war room" link + "Manage digest settings" link (both point to `appUrl`)

Severity color map (matches war room UI):
```
critical  → #dc2626 (red)
high      → #d97706 (amber)
medium    → #2563eb (blue)
low       → #6b7280 (gray)
```

### Resend Integration (`src/email/sender.ts`)

Plain `fetch` to `https://api.resend.com/emails`:
```
POST /emails
Authorization: Bearer RESEND_API_KEY
Content-Type: application/json

{ from, to, subject, html }
```

Consistent with project pattern (TinyFish + Anthropic both use plain fetch, no SDK). Graceful optional: if `RESEND_API_KEY` is not set, `sendEmail()` returns `false` + logs a warning. The scheduler handles the `false` return without error. The app runs fully without email configured.

From address: `RESEND_FROM_EMAIL` env var if set, otherwise `digest@rivalhq.com`. Formatted as `RivalHQ <addr>`.

### Scheduling (`src/queue/scheduler.ts`)

`startScheduler()` registers two cron jobs:
1. `*/5 * * * *` — existing scan scheduler (every 5 minutes)
2. `0 * * * *` — digest cycle (every hour on the hour)

The hourly tick is intentionally coarse. Users with "daily" digest get it within 1 hour of the 23h threshold crossing. Weekly digest is within 1 hour of 6 days. This is acceptable — competitive intel is not millisecond-sensitive.

### User Preferences

Three columns on `user_companies`:
- `email_digest_enabled` (boolean, default false)
- `email_digest_frequency` (text, "daily" | "weekly", default "weekly")
- `email_digest_last_sent_at` (timestamp, null = never sent → always send on first due tick)

`PUT /api/company` handles both fields. Frontend `window.saveDigestPrefs()` calls on checkbox/select change — debounce not needed because the fields are independent.

### Key Types

```typescript
interface DigestCompetitor {
  name: string;
  base_url: string;
  change_headline: string;   // change_report.headline
  change_score: number;      // 0–100
  top_signals: StrategicSignal[];  // first 3, pre-sorted by severity
  summary: string;
}

interface DigestPayload {
  orgName: string;
  period: "daily" | "weekly";
  competitors: DigestCompetitor[];
  marketAnalysis?: MarketAnalysis;  // optional — included if available
  appUrl: string;                   // BETTER_AUTH_URL for links
}
```

### Files

| File | Role |
|---|---|
| `src/email/sender.ts` | Resend fetch wrapper |
| `src/email/digest.ts` | Pure HTML email builder |
| `src/email/digestScheduler.ts` | Orchestration: cycle + per-org send |
| `src/queue/scheduler.ts` | Hourly cron added |
| `src/api/org.ts` | Email prefs in UpdateCompanySchema + handler |
| `src/storage/index.ts` | 4 new functions + extensions to setScanResult/rowToScan/rowToUserCompany |
| `src/db/schema.ts` | 2 cols on scans, 3 cols on userCompanies |
| `public/index.html` | Email Digest section in Settings |

---

## 8. Auth, Multi-Tenancy + Security

### Auth (`src/auth/index.ts`)

better-auth handles auth state. Configured with:
- Email + password (bcrypt via better-auth internals)
- Google OAuth (via `socialProviders` when `GOOGLE_CLIENT_ID` is set)
- Session stored in `sessions` table (Drizzle adapter)

Session validation middleware (`src/auth/middleware.ts`):
```typescript
export async function requireAuth(c, next) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  c.set("userId", session.user.id);
  c.set("orgId", session.user.orgId);
  await next();
}
```

### Multi-Tenancy

Every resource is scoped to an `org_id`. Organizations are created at signup. All DB queries include `orgId` in the WHERE clause — users can only see their own data. `requireAuth` middleware injects `orgId` from the session.

### Security Middleware (`src/server.ts`)

- **Security headers:** CSP (scripts limited to self + specific CDNs), X-Frame-Options: DENY, HSTS, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin
- **Rate limiting:** 120 requests/minute per IP on all `/api/*` routes (in-memory sliding window — `src/utils/rateLimit.ts`)
- **SSRF protection:** `checkSSRF(url)` in `helpers.ts` blocks private IP ranges, localhost, and metadata service IPs before any URL is passed to TinyFish
- **Input sanitization:** `sanitizeString()` and `sanitizeUrl()` used at API boundaries
- **XSS in frontend:** `esc(str)` HTML-escapes all dynamic content before DOM insertion — particularly critical for AI-generated text

### Admin Route (`src/api/admin.ts`)

`requireAdmin` middleware checks `X-Admin-Token: ${ADMIN_SECRET}` header. Admin routes return stats (users, scans, revenue proxy), allow user deletion. Admin UI at `/admin` (separate HTML file with localStorage token auth).

---

## 9. Competitor Discovery (AI-Assisted)

### Concept

New users don't always know who their competitors are. The discovery flow takes a company description and uses AI + web search to find and classify relevant competitors.

### Implementation (`src/agent/discovery.ts`)

4 steps:

1. **`generateSearchQueries(description, market)`** — Claude generates 3 search queries optimized for finding B2B SaaS competitors (not news, not directories)

2. **`searchForCompetitors(queries)`** — DuckDuckGo search (not Google — less bot-blocking). Returns raw snippets.

3. **`classifyCandidates(snippets, userCompany)`** — Claude filters noise, extracts company name + URL + one-line description for each candidate. Returns `DiscoveryCandidate[]`.

4. **`assessLandscape(candidates, userCompany)`** — Claude ranks candidates by relevance, tags competitive tier, identifies market positioning.

### Storage

`discovery_sessions` table tracks session state (`pending | running | done | failed`), results, and selected competitor IDs. Sessions expire after use.

### API

- `POST /api/discovery/start` — queues a discovery job
- `GET /api/discovery/status/:id` — polls session status + results
- `POST /api/discovery/assess` — runs landscape assessment on selected candidates

### Frontend

War room has a "Find Competitors" path (Path B in onboarding). Empty state CTA on the overview tab. Domain ranking panel in the war room sidebar. `startDiscoverFromWarRoom()` pre-fills description from saved company profile.

---

## 10. Real-Time Streaming (SSE)

### How It Works

SSE (Server-Sent Events) pushes scan progress from the worker to the browser without polling.

**Event bus (`src/utils/sse.ts`):**
```typescript
// In-memory Map: scanId → Set<SSEWriter>
emit(scanId: string, type: SSEEventType, payload: unknown): void
subscribe(scanId: string, writer: SSEWriter): () => void
```

**Event types (`SSEEventType`):**
- `status` — "running" | "complete" | "failed"
- `progress` — number 0–100
- `log` — `AgentLogEntry { id, timestamp, elapsed_ms, source, message, type }`
- `result` — full `CompetitorAnalysis` object
- `error` — error message string
- `done` — null (signals stream end)

**Worker → SSE:** Every `onProgress(type, payload)` call routes to `emit(scanId, type, payload)`. The worker also persists log entries to `scans.log` (jsonb array) and updates `scans.progress` for reconnecting clients.

**SSE endpoint:** `GET /api/scans/:id/stream` — streams events, reconnects automatically (browser EventSource handles this). On disconnect, client is removed from the writer set.

**Frontend:** `openScanStream(scanId)` attaches handlers per event type. `result` event updates `state.competitors[id]` and re-renders the intelligence view.

---

## 11. Background Job System (BullMQ)

### Queue Setup (`src/queue/index.ts`)

```typescript
const scanQueue = new Queue<ScanJobData>("scans", {
  connection: { url: REDIS_URL },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 50 },
  },
});
```

3 retries with exponential backoff. Completed jobs pruned after 100; failed after 50.

### Worker (`src/queue/worker.ts`)

`startWorker()` creates a BullMQ `Worker` with `concurrency: 3`. The processor function:

1. Loads `ScanJob + Competitor + UserCompany` from DB
2. Sets scan status to "running", emits SSE status event
3. Calls `runScan()` — the full 5-step pipeline
4. Computes diff against previous scan
5. Calls `setScanResult()` to persist
6. Fires off post-scan tasks (self-analysis save, department briefs, knowledge base, market synthesis)
7. On error: `setScanError()` + SSE error event + rethrow (BullMQ handles retry)

### Scheduler (`src/queue/scheduler.ts`)

`node-cron` job runs every 5 minutes. Queries for scans that are due based on competitor schedule settings. Enqueues new scan jobs. `checkRedisHealth()` is called before each scheduler tick.

### Fire-and-Forget Pattern

Post-scan tasks (department briefs, knowledge extraction, market synthesis) are intentionally fire-and-forget — `.catch()` only logs warnings. Scan result is already persisted before these run. If they fail, the scan is still marked complete and the user still gets the primary result.

---

## 12. Storage Layer

### Overview (`src/storage/index.ts`)

All DB access is in one file. Functions follow the pattern:
- Take typed parameters
- Use Drizzle query builder with explicit column selection
- Return typed results via row mapper functions (`rowToScan()`, `rowToCompetitor()`, etc.)
- Never throw on "not found" — return `null` or empty array

### Key Functions

| Function | Purpose |
|---|---|
| `addScan / getScan / updateScanStatus` | Scan lifecycle |
| `setScanResult(scanId, result, prevScanId?)` | Persists result + denormalized completeness columns |
| `setScanError` | Marks scan failed with error message |
| `appendScanLog(scanId, entry)` | Appends log entry to `scans.log` jsonb array |
| `updateScanProgress(scanId, pct)` | Updates progress column |
| `updateScanResult(scanId, result)` | Patches result in-place (used for department briefs) |
| `getPreviousCompletedScan(competitorId, orgId, excludeScanId)` | Finds previous scan for diff |
| `getLatestScan(competitorId, orgId)` | Latest completed scan for market synthesis |
| `saveCompetitorRecon(competitorId, orgId, urlMap, companyType)` | Caches recon result |
| `saveMarketAnalysis / getMarketAnalysis` | Market synthesis storage |
| `saveSelfAnalysis(orgId, analysis)` | Updates `user_companies.selfAnalysis` |
| `saveKnowledgeEntries(orgId, competitorId, scanId, entries)` | Bulk insert KB entries |
| `getCompetitorKnowledgeEntries(competitorId, orgId, limit)` | Latest N KB entries for context injection |

### JSONB Pattern

Complex nested objects (CompetitorAnalysis, UrlMap, SelfAnalysis, MarketAnalysis) stored as jsonb columns. Type-cast with `.$type<T>()` in Drizzle schema. Row mappers extract and cast:

```typescript
if (row.selfAnalysis != null) base.self_analysis = row.selfAnalysis as SelfAnalysis;
```

`exactOptionalPropertyTypes` in `tsconfig.json` requires conditional assignment for optional fields (cannot assign `undefined` to `T | undefined` directly when the type is optional).

### Schema (`src/db/schema.ts`)

Tables: `users`, `organizations`, `sessions`, `accounts`, `verifications` (better-auth), `competitors`, `scans`, `schedules`, `discovery_sessions`, `user_companies`, `knowledge_entries`

---

## 13. Frontend Architecture

### Design Principles

- Vanilla JS ES modules — no build step, no framework, no bundler
- Single-file SPA (`public/index.html`) — all HTML, CSS, and JS in one file
- Hash router: `#/login`, `#/signup`, `#/onboarding`, `#/warroom`
- State is a plain object: `const state = { user, company, competitors, scans, knowledge, ... }`
- All rendering is imperative string concatenation → `innerHTML`
- Lucide icons via CDN: `<i data-lucide="icon-name">` + `lucide.createIcons()` after render

### Rendering Pattern

```javascript
function renderWarRoom() {
  const html = `<div class="sidebar">...</div><div class="main">...</div>`;
  document.getElementById("app").innerHTML = html;
  lucide.createIcons();
  attachEventListeners();
}
```

### State Management

`state` is module-level. Mutations happen in event handlers and SSE callbacks. After mutation, only the affected section re-renders (not full page).

`state.knowledge: Record<competitorId, KnowledgeEntry[]>` — lazy-loaded cache for knowledge trail data.

### Security

- `esc(str)`: escapes HTML entities before any string is inserted into innerHTML. Applied to all LLM-generated text, user-supplied content, and any external data.
- Event handlers registered via `onclick`/`addEventListener` after render — not inline `onclick="..."` strings.

### Hash Router

`currentHash()` returns the current hash fragment. `setHash(route)` programmatically navigates. `hashchange` listener calls the appropriate render function.

### Real-Time Updates

`openScanStream(scanId)` uses the browser's native `EventSource` API:
```javascript
const es = new EventSource(`/api/scans/${scanId}/stream`);
es.addEventListener("progress", e => updateProgressBar(JSON.parse(e.data)));
es.addEventListener("result", e => { state.competitors[id] = ...; renderIntelligence(); });
es.addEventListener("done", () => es.close());
```

---

## 14. Demo Mode

### Overview

`GET /demo` serves the war room SPA with `?demo=true`. No auth required. All data comes from seed endpoints.

### How It Works

`IS_DEMO` constant (set from URL params) gates all API calls:
- `IS_DEMO && ...` — use demo endpoints instead of real ones
- `loadCompetitorKnowledge(id)` hits `/api/demo/competitors/:id/knowledge`
- `generateBriefs()` returns pre-seeded briefs immediately

### Seed Data (`src/demo/seed.ts`)

Complete fake dataset for NimbleHR (the user's company) with 3 competitors:
- **Rippling** — full `CompetitorAnalysis` with `change_report` (score 72), `department_briefs` (all 5 roles), and `DEMO_RIPPLING_KNOWLEDGE` (3 KB entries)
- **Gusto** — full analysis
- **Lattice** — full analysis

`DEMO_SELF_ANALYSIS` — NimbleHR's own mirror analysis (4 vulnerabilities including no SSO, US-only payroll; 3 moats; honest perception quote)

`DEMO_MARKET_ANALYSIS` — pre-built market analysis across all 3 competitors

### Demo Endpoints (`src/server.ts`)

- `GET /api/demo/warroom` — returns `WarRoom` JSON including `market_analysis`, `knowledge` map
- `GET /api/demo/scan/:id/stream` — fake SSE stream that replays canned log events with delays
- `GET /api/demo/competitors/:id/knowledge` — returns pre-seeded KB entries for the competitor

### Guided Tour

`?tour=true` activates a 5-step guided tour overlay. Steps highlight specific UI elements with tooltips explaining each feature.

---

## Appendix: AI Call Summary

| Feature | File | Model | Input | Output | Retries |
|---|---|---|---|---|---|
| Scan synthesis | synthesis.ts | claude-3-5-sonnet-latest (Anthropic) | Intelligence + company context + self-analysis + KB entries | signals, battle_card, summary | 3 × 15s |
| Self-analysis synthesis | selfAnalysis.ts | claude-3-5-sonnet-latest (Anthropic) | Own company intelligence | signals + battle_card + self_analysis | 2 × 10s |
| Knowledge extraction | knowledgeExtractor.ts | claude-3-5-sonnet-latest (Anthropic) | Scan analysis summary | 1–5 narrative KB entries | 2 × 10s |
| Department briefs | departmentBriefs.ts | claude-3-5-sonnet-latest (Anthropic) | Compact analysis summary | 5 department briefs | 2 × 10s |
| Market synthesis | marketSynthesis.ts | claude-3-5-sonnet-latest (Anthropic) | All competitor summaries | market analysis | 2 × 10s |
| Discovery classify | discovery.ts | claude-3-5-sonnet-latest (Anthropic) | Web search snippets | classified candidates | 1 |
| Discovery assess | discovery.ts | claude-3-5-sonnet-latest (Anthropic) | Classified candidates | ranked landscape | 1 |

All AI calls go through Anthropic (`https://api.anthropic.com/v1/messages`) using plain `fetch` — no SDK dependency. All outputs are Zod-validated before use.

---

## Appendix: Environment Variables

```
TINYFISH_API_KEY       — Browser automation agent (required)
ANTHROPIC_API_KEY      — AI synthesis via Anthropic (required)
DATABASE_URL           — PostgreSQL connection string (required)
REDIS_URL              — Redis for BullMQ queue (required)
BETTER_AUTH_SECRET     — Session signing secret (required)
BETTER_AUTH_URL        — Public-facing URL for OAuth callbacks (required)
GOOGLE_CLIENT_ID       — Google OAuth (optional)
GOOGLE_CLIENT_SECRET   — Google OAuth (optional)
ADMIN_SECRET           — Admin dashboard token (optional)
PLAUSIBLE_DOMAIN       — Plausible analytics domain (optional)
RESEND_API_KEY         — Email digest via Resend (optional — app works without it)
RESEND_FROM_EMAIL      — Digest sender address (optional — defaults to digest@rivalhq.com)
```
