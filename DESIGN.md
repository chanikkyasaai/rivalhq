# RivalHQ — Master Design Document
## Version 4.0 — Intelligence-First Architecture

> **North Star**: Replace the human competitive intelligence analyst for 90% of tasks.
> Not a monitoring dashboard. An intelligence officer that never sleeps.

---

## The Problem We Are Solving

Every CI tool on the market — Crayon ($60K/yr), Klue ($100K/yr) — has solved the wrong 33% of the problem. They automated **data collection** while leaving the **67% that matters** (analysis, synthesis, strategic interpretation, delivery) entirely on humans.

The result documented in real user research:
- "I'm still doing everything manually, just storing it in Crayon instead of Google Docs." — PM paying $15K/year
- Only 12% of sales reps open battlecards weekly despite $18K/year spend
- 65% of sales reps report their battlecards are outdated or irrelevant
- Weekly time cost with Klue: went from 8 hours (manual) to 12 hours with the tool

**The fundamental irony**: Software automates data collection but dumps analysis, prioritization, and strategic communication entirely onto humans. The analyst now drowns in 30+ daily automated alerts and calls this a productivity gain.

---

## The Aha Moment We Are Building Toward

> *"Here is the one thing that happened this week that specifically threatens your deal.
> Here is exactly what to say about it in tomorrow's call."*

That is instant, specific, and actionable. Every rep who experiences it once becomes an internal evangelist. That is the viral aha moment.

---

## The 5-Layer Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Layer 5: DELIVERY                                          │
│  Right intelligence → right person → right moment          │
│  Slack alerts | Weekly brief | Ask your CI chat | Email    │
├─────────────────────────────────────────────────────────────┤
│  Layer 4: MEMORY & PATTERNS                                 │
│  Intelligence that compounds over time                      │
│  Knowledge base | Trend detection | Pattern signals        │
├─────────────────────────────────────────────────────────────┤
│  Layer 3: ORG CONTEXT ENGINE                                │
│  Every signal filtered through YOUR specific situation     │
│  Self-analysis | ICP definition | Positioning matrix       │
├─────────────────────────────────────────────────────────────┤
│  Layer 2: SIGNAL INTELLIGENCE                               │
│  What signals actually mean, prioritized by impact        │
│  Signal scoring | Trend detection | Job post parsing       │
├─────────────────────────────────────────────────────────────┤
│  Layer 1: SIGNAL SURFACE                                    │
│  What we monitor and how we collect it                     │
│  TinyFish | Static fetch | Groq URL discovery             │
└─────────────────────────────────────────────────────────────┘
```

---

## Differentiation Matrix

| Capability | Crayon/Klue | Perplexity/Claude | RivalHQ |
|---|---|---|---|
| Real-time competitor monitoring | ✅ | ❌ | ✅ |
| Knows YOUR company context | ❌ | ❌ | ✅ |
| Tracks YOUR specific competitors | ✅ | ❌ | ✅ |
| Memory compounds over time | ❌ | ❌ | ✅ |
| Job posting → product bet inference | ❌ | ❌ | ✅ |
| Deal-level tactical intelligence | ❌ | ❌ | 🔜 |
| Ask your CI (grounded chat) | ❌ | ❌ | ✅ |
| Synthesized brief (not raw alerts) | ❌ | ❌ | ✅ |
| Price point accessible to SMBs | ❌ | N/A | ✅ |

---

## Phase 1 — Raise the Intelligence Quality
**Goal**: Every scan produces genuinely actionable intelligence, not just structured summaries.

### 1a. Job Posting Intelligence
**What**: Parse hiring patterns into product bet signals.
**Why**: A job posting for "ML Engineer" ×8 this month vs ×0 six months ago is a product bet signal months before any announcement. No current CI tool synthesizes this correctly.
**Implementation**:
- In `synthesis.ts` `buildUserPrompt()`: add dedicated HIRING ANALYSIS section that interprets `intel.jobs` data through the lens of product strategy
- New signal type reasoning: role names → product direction, volume spikes → investment areas, seniority patterns → build vs. buy signals
- Output: hiring signals scored as `technology_bet` or `product_acceleration` with specific role evidence
**Signal example**: "ClickUp posted 8 ML Engineer roles in 30 days (+400% YoY) → AI product acceleration incoming, HIGH confidence"

### 1b. Trend Detection Engine
**What**: Compare current scan vs. previous 2 scans. Surface pattern signals.
**Why**: A single pricing page change = noise. The same pricing page changing 3 times in 90 days = critical pattern. Current tools treat every scan independently.
**Implementation**:
- New file: `src/agent/trendAnalyzer.ts`
- Called in orchestrator after synthesis, before result storage
- Loads previous 2 completed scans for same competitor
- Runs Claude analysis: compare signals, pricing, jobs, content themes across time series
- Produces `TrendSignals[]` — patterns that only emerge across multiple scans
- Stored on `CompetitorAnalysis.trend_signals`
- Displayed in UI as "Pattern Signals" section (amber, clock icon) above regular signals

### 1c. Signal Ranking Engine
**What**: Score every signal, surface TOP 3 in overview. Eliminate noise.
**Why**: 30+ alerts/day requiring 45 minutes of triage is the #1 reason CI tools fail. Users stop trusting tools that cry wolf. Show less, mean more.
**Implementation**:
- Signal score = `severity_weight × relevance_to_orp × recency_decay × confidence`
- severity: critical=4, high=3, medium=2, low=1
- relevance_to_org: signals tagged `relevant_to_you: true` × 1.5
- recency_decay: signals from current scan × 1.0, older × 0.5
- Overview card shows MAX 3 signals. Intelligence tab shows all.
- "Top Signal" highlighted on competitor card in sidebar

### 1d. "Ask Your CI" — RAG Chat Interface
**What**: Natural language questions answered from YOUR accumulated intelligence data.
**Why**: This is the aha-moment feature. "What are Jira's top 3 weaknesses I should use in a call tomorrow?" → specific, grounded answer from 6 months of your own data. No hallucination. No generic answer.
**Why it differentiates**: Perplexity/Claude answer from their training data (stale, generic, hallucinated for non-public companies). This answers from YOUR specific scans.
**Implementation**:
- New file: `src/agent/ciChat.ts`
- New API: `POST /api/ci-chat` — takes `{ question, competitorId? }`, returns streamed answer
- Context building: load relevant knowledge entries + latest scan results + self-analysis + change reports
- Claude prompt: "Answer based ONLY on the following intelligence data. If the answer is not in the data, say so."
- New UI: Chat panel in war room (floating button bottom-right, expands to panel)
- Streaming response via SSE

### 1e. Synthesis Prompt Overhaul
**What**: Rewrite synthesis prompts to produce deal-specific, org-context-aware output.
**Why**: Current output is generic analysis. Target output is sales-ready intelligence.
**Changes**:
- Signals framed as "here is what this means for YOUR pipeline specifically" not "here is what competitor is doing"
- Battle card `how_you_win` must reference the gap between their weakness and your strength
- `proof_points` must be verbatim-usable in a 30-second call objection (tested in prompt)
- `deal_killers` must be honest — where do they genuinely beat you?
- Add `positioning_note` field: one sentence a rep can open with when this competitor comes up

---

## Phase 2 — The Aha Moment Features
**Goal**: Intelligence delivered in workflow, not in a dashboard you have to visit.

### 2a. Slack Integration
**What**: Webhook delivery of critical signals to Slack channel.
**Why**: 72% of knowledge workers say Slack is where they make decisions. Competitive intelligence that lives only in a web dashboard dies there.
**Implementation**:
- New file: `src/integrations/slack.ts` — simple `fetch` to webhook URL
- Schema change: `user_companies.slack_webhook_url text`
- Config: Settings tab → "Delivery" section → paste Slack webhook URL
- Trigger: After any scan where a `critical` or `high` signal fires → post to Slack
- Message format: Rich block with competitor name, signal title, evidence, recommended action, link to full analysis
- Graceful: if no webhook configured, skip silently

### 2b. Weekly Intelligence Brief Redesign
**What**: Monday morning synthesized narrative — not a list of scans but a strategic briefing.
**Why**: Current email digest lists scan results. A real intelligence brief tells a story: "This week, three things changed in your competitive landscape. Here is what they mean together. Here is the one action your team should take."
**Implementation**:
- Redesign `src/email/digest.ts` — replace scan-list format with narrative format
- New section: "The Week in Summary" — Claude-written 3-sentence synthesis across ALL competitors
- New section: "Action Required" — top 1-2 items needing response this week
- New section: "Watch List" — medium signals to monitor
- New section: "Opportunity Window" — competitor weaknesses to exploit
- Generate the narrative via Claude call in `digestScheduler.ts` (one call per org per week, ~500 tokens)

### 2c. ICP + Positioning Matrix
**What**: Let users define where they win and lose per competitor. Feed this into every synthesis.
**Why**: A competitor's enterprise push is a threat if your ICP is enterprise, irrelevant if you're SMB-only. Current CI tools are context-blind. Every signal filtered through ICP = dramatically more relevant output.
**Implementation**:
- Schema: `user_companies.icp_definition text` (free text), `user_companies.positioning_notes text`
- UI: Settings tab → "Your Positioning" section (below self-analysis)
- Feed into synthesis `buildUserPrompt()` as `[YOUR ICP]` block
- Feed into trendAnalyzer context

---

## Phase 3 — The Compounding Moat
**Goal**: Intelligence that gets smarter over time. The longer you use it, the harder it is to replace.

### 3a. Pattern Engine
**What**: Cross-scan trend analysis surfaced as "Pattern Signals" with historical context.
**Why**: The institutional memory no competitor has. "This is the 3rd time in 6 months Jira has pivoted their enterprise messaging." That sentence is worth $20K/year to the right buyer.
**Implementation**:
- Extend `trendAnalyzer.ts` to look back up to 6 scans (not just 2)
- New UI section: "Patterns Over Time" — timeline visualization on competitor detail
- Store trend signals in knowledge_entries with `entry_type: "pattern"`
- Weekly digest includes pattern section: "Emerging Patterns This Month"

### 3b. Win/Loss Synthesis
**What**: Paste raw win/loss call transcript or notes. Claude extracts CI.
**Why**: Win/loss interviews contain the richest competitive intelligence that exists — real objections, real reasons, real deal dynamics. No tool extracts this systematically.
**Implementation**:
- New API: `POST /api/win-loss` — takes raw text, `competitorId`, `outcome: win|loss`
- Claude extracts: competitor strengths/weaknesses mentioned, objections raised, deal factors
- Stores as knowledge entries with `entry_type: "win_loss"`
- Surfaces in battle card synthesis as additional evidence
- UI: "Add Win/Loss" button in competitor detail page

### 3c. Competitive Alerts (Continuous)
**What**: Background monitoring that re-scans competitors when trigger events detected.
**Why**: A competitor announcing a pricing change on Tuesday shouldn't wait until the weekly scan cycle.
**Implementation**:
- Extend `scheduler.ts`: Google News RSS check for competitor names (free, no API needed)
- If news detected for a competitor not scanned in last 24h → queue immediate scan
- News RSS: `https://news.google.com/rss/search?q={competitor+name}&hl=en`

---

## Data Model Extensions Needed

### Phase 1
```typescript
// CompetitorAnalysis (result jsonb)
trend_signals?: TrendSignal[]           // Phase 1b
signal_scores?: Record<string, number>  // Phase 1c

// New type
interface TrendSignal {
  type: "pricing_pattern" | "hiring_acceleration" | "messaging_pivot" |
        "sentiment_decline" | "product_velocity_change"
  title: string
  description: string           // what changed across time
  scan_count: number            // how many scans show this pattern
  first_detected_at: string
  confidence: "high" | "medium" | "low"
}
```

### Phase 2
```typescript
// user_companies table
slack_webhook_url?: string
icp_definition?: string
positioning_notes?: string
```

### Phase 3
```typescript
// knowledge_entries table (already exists)
// entry_type extended: "pattern" | "win_loss" | "news_trigger"
```

---

## Signal Type Reference (Canonical)

| Type | When to use |
|---|---|
| `pricing_change` | Any pricing tier/price/model change |
| `aggressive_hiring` | Headcount spike in specific dept (>20% in 30 days) |
| `product_acceleration` | Changelog shows 3+ releases in short window |
| `customer_dissatisfaction` | Review sentiment declining, specific complaint clusters |
| `market_expansion` | Entering new segment, geography, or ICP |
| `enterprise_push` | New enterprise tier, compliance features, SSO, SLA |
| `funding_signal` | Round announced, acqui-hire, runway indicator |
| `competitor_weakness` | Gap confirmed by multiple external sources |
| `your_opportunity` | Competitor weakness that directly maps to your strength |
| `technology_bet` | Hiring/content/product signals heavy investment in specific tech |
| `channel_shift` | Distribution/GTM motion change |
| `partnership_signal` | Integration, reseller, co-marketing announced |
| `brand_repositioning` | Messaging/ICP/category change detected |

---

## Quality Bar — What "Done" Looks Like Per Feature

Every feature ships when it passes this test:

**Signal quality**: A non-technical sales rep reads a signal and says "I know exactly what to do with this" without needing to click anything else.

**Battle card quality**: A rep can copy a `proof_point` verbatim into a live call without editing it. It sounds like a human, not a report.

**Chat quality**: A question about a specific competitor returns an answer that cites specific evidence from YOUR scans, not generic market knowledge.

**Trend quality**: A pattern signal is only generated when there are ≥2 data points confirming it. No speculation labeled as pattern.

**Brief quality**: The weekly brief is something a CEO would forward to their sales team without editing it.

---

## Technology Stack (Current)

| Layer | Technology |
|---|---|
| Runtime | Node.js 22, TypeScript 5.7 strict |
| Web framework | Hono 4.6 |
| Database | SQLite (demo) / PostgreSQL (prod) via Drizzle ORM |
| AI (synthesis) | Claude 3.5 Haiku via AICredits.in |
| AI (URL discovery) | Groq llama-3.3-70b-versatile (free tier) |
| Browser automation | TinyFish SSE agent |
| Static scraping | Native fetch + HTML stripping |
| Frontend | Vanilla JS, no build step |
| Queue | In-memory (demo) |
| Scheduling | node-cron |

---

## Build Order Rationale

1. **"Ask your CI" first** — highest leverage, lowest LOC, most viral. Shows the intelligence layer is real.
2. **Trend detection second** — turns the knowledge base into active value, not just an archive.
3. **Job posting intelligence third** — highest-uniqueness signal; no competitor does this well.
4. **Signal ranking fourth** — cleans up noise, makes every feature above look better.
5. **Synthesis prompt overhaul fifth** — lifts quality of everything produced.
6. **Slack sixth** — makes it feel alive; turns individual tool into team tool.
7. **Brief redesign seventh** — ties together all Phase 1 improvements into a narrative.
8. **ICP/positioning eighth** — deepens org context layer.
9. **Pattern engine ninth** — the compounding moat; gets better the longer you use it.
10. **Win/loss tenth** — brings the most valuable external CI signal source into the system.

---

## Version History

| Version | Description |
|---|---|
| v1.0 | Initial scan engine (TinyFish + basic extraction) |
| v2.0 | Claude synthesis (signals + battle cards) |
| v3.0 | Google OAuth, security, rate limiting, admin dashboard |
| v3.3 | Data quality pipeline (recon, adaptive source planning, completeness scoring) |
| v3.4 | Change detection / diff engine |
| v3.5 | Cross-competitor market synthesis |
| v3.6 | Department intelligence briefs |
| v3.7 | Mirror intelligence (self-scan) + knowledge base |
| v3.8 | Email digest (daily/weekly) |
| **v4.0** | **Intelligence-first architecture (this document)** |

---

*This document is the source of truth. Every feature built must trace back to a section here.
After each phase completes, update PROGRESS.md and re-read this document to verify alignment.*
