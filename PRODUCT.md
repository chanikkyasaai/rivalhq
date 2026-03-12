# RivalHQ — Product Guide

**Who this is for:** Anyone — founders, sales reps, marketers, product managers, investors — who wants to understand what RivalHQ does, why it exists, and how each feature works.

No technical knowledge required.

---

## What Is RivalHQ?

RivalHQ is a **competitive intelligence platform**. It automatically monitors your competitors and tells you what's changing — so you never get caught off-guard by a pricing move, a product launch, or a shift in market positioning.

Instead of spending hours Googling competitors, reading their job postings, and scrolling through reviews, RivalHQ does all of that automatically and turns raw data into strategic intelligence your whole team can act on.

---

## The Core Problem It Solves

Every company has competitors. Most companies handle competitive intelligence the same way: someone bookmarks a few URLs, occasionally checks them, and shares notes in a Slack channel that everyone forgets to read.

The result: you find out a competitor dropped their price **after** you lose a deal. You see a competitor's product launch **after** your customers start asking about it. You learn they're hiring 50 engineers in payments **after** they ship a feature you needed.

**RivalHQ flips this.** You get notified. The intelligence comes to you. And it's specific — not "Rippling launched something" but "Rippling added a new enterprise pricing tier at $24/seat and hired 22 people in compliance this quarter."

---

## How It Works (The Simple Version)

1. **You add your competitors** — just the company name and website URL.
2. **RivalHQ scans them** — it uses AI-powered browser automation to visit their pricing pages, job listings, product changelogs, review sites, news articles, Reddit discussions, LinkedIn, Crunchbase, and more.
3. **The raw data gets analyzed** — Claude (the AI) turns all that raw information into strategic signals, a battle card, and a clear summary.
4. **You see what matters** — changes are scored and ranked by how much they affect your business. Critical pricing moves come first. Noise stays filtered out.
5. **You get the digest** — weekly or daily, you receive an email with the most significant changes. No login required to stay informed.

---

## Feature-by-Feature Guide

---

### 1. Competitor Scanning (The Core Engine)

**What it is:** The fundamental capability — RivalHQ visits competitor websites and extracts structured data.

**What it covers:** Up to 11 data sources per competitor:
- **Pricing** — their tiers, prices, pricing model, free tier, trial length
- **Jobs / Hiring** — open roles by department, total headcount signal, notable hires
- **Product Changelog** — recent releases, new features, build velocity
- **G2 Reviews** — customer ratings, top praise, top complaints
- **Trustpilot Reviews** — same, different platform
- **Blog** — content strategy, posting frequency, topic focus areas
- **News** — press coverage, funding announcements, acquisitions
- **Reddit** — unfiltered community sentiment, common complaints, brand perception
- **ProductHunt** — launch history, early adopter reception
- **Crunchbase** — funding rounds, investors, employee count trajectory
- **LinkedIn** — company following, recent posts, activity themes

**You choose which sources to monitor per competitor.** A Series A startup might not be on Crunchbase yet. A niche B2B tool might not have Reddit threads. You pick what's relevant.

**How long does a scan take?** Typically 3–8 minutes depending on how many sources you've selected and how responsive the competitor's website is.

**What if a scan fails?** The system shows you a "data quality score" — if not enough data was collected, synthesis is skipped and you see the raw data that was available rather than a fabricated analysis.

---

### 2. Data Quality Scoring

**What it is:** Every scan produces a completeness score (0–100) and a tier label (Sufficient / Partial / Insufficient).

**Why it matters:** AI analysis of bad data produces bad intelligence. A competitor with no public pricing and a dead changelog won't yield useful signals. Instead of hiding this, RivalHQ shows you exactly what was collected and how reliable the analysis is.

**Sufficient (60+):** Full analysis runs. Battle card, signals, summary — all generated.

**Partial (30–59):** Analysis runs with a caveat. Some sections may be thin.

**Insufficient (<30):** Analysis skipped. You see the raw data only. The system tells you why.

**The Data Coverage grid** (in the Raw Data tab) shows every source attempted, whether it succeeded, the confidence level, and what was found. You can see exactly why a scan scored what it scored.

---

### 3. AI Intelligence Analysis

**What it is:** After data is collected, Claude (an AI) analyzes everything and produces three outputs:

**Strategic Signals** — Specific, ranked findings about what's happening and why it matters to your business. Not "Rippling is hiring" but "Rippling opened 22 compliance roles in Q4 — they're building HIPAA/SOC2 certifications, likely targeting enterprise healthcare. If you're in that space, expect their sales team to use this as positioning." Each signal has:
- A severity level (Critical / High / Medium / Low)
- A description of what the data actually shows
- Specific evidence (the actual data points, not interpretations)
- A suggested next step for your company

**Battle Card** — A deal-ready cheat sheet:
- Their genuine strengths (confirmed by external data, not their marketing)
- Their actual weaknesses (from customer complaints and review patterns)
- How you win in a head-to-head comparison
- Proof points you can use verbatim in a sales conversation
- What to watch out for when competing against them

**Executive Summary** — 2–3 sentences of "what does this all mean for us right now."

---

### 4. Change Detection (Diff Engine)

**What it is:** Every new scan is automatically compared against the previous scan of the same competitor. The system detects what changed — not just what exists.

**What it tracks:**
- **Pricing changes** — tiers added or removed, prices increased or decreased, free tier added/removed, trial length extended or shortened
- **Hiring shifts** — headcount delta and percentage change (e.g., "+22% total roles, up 48 in engineering")
- **New product releases** — changelog entries that weren't present in the last scan
- **Review score movement** — e.g., "G2 score dropped from 4.7 to 4.4 since last scan"

**Change score (0–100):** How much changed overall. A score of 70+ is a major move. 20–69 is significant. Below 20 is routine.

**Change headline:** A one-line summary that tells the story — "2 pricing changes · Hiring up 22% · 3 new releases"

This is what powers the email digest. You only get notified when something actually changes, not every time a scheduled scan runs.

---

### 5. Email Digest

**What it is:** A weekly or daily email that summarizes significant competitor changes since your last digest. You don't have to log in to stay informed.

**What triggers a digest:** Only competitors with meaningful changes (change score ≥ 20) appear in your digest. If nothing significant happened — no email. No noise.

**What's in a digest:**
- One card per changed competitor, with their change score and headline
- The top 3 strategic signals from that scan
- Their executive summary
- Optional: a market overview section (if cross-competitor patterns are available)
- Link to open the full war room analysis

**Frequency:** You choose weekly or daily. Default is weekly.

**Where to turn it on:** Settings → Email Digest. Toggle on, pick frequency.

**Technical requirement:** Requires a Resend API key configured by your administrator. If not configured, the war room works fully — digest just doesn't send.

---

### 6. Market Synthesis (Cross-Competitor Intelligence)

**What it is:** After scanning multiple competitors, RivalHQ analyzes them all together to find patterns that only emerge when you look across the whole competitive landscape simultaneously.

**What it produces:**
- **Market signals** — trends visible across 2+ competitors (e.g., "All three major competitors are adding compliance features simultaneously — regulatory change likely driving this")
- **Consensus weaknesses** — gaps that multiple competitors' customers complain about (these are your opportunities)
- **Table stakes features** — capabilities that are converging across the market (becoming minimum-viable expectations)
- **Threat ranking** — your competitors ranked by how much they currently threaten your specific business
- **Your best opportunity** — the single most actionable gap, specific to your strengths
- **Market position assessment** — Leading / Competitive / At Risk / Unknown

**When does it run?** Automatically after every scan completes. It also respects a debounce — if it ran in the last 2 minutes, it skips to avoid redundant calls during bulk scans. You can also trigger it manually.

**Minimum requirement:** At least 2 competitors with sufficient scan data. Market synthesis across 0 or 1 competitor makes no sense.

---

### 7. Department Intelligence Briefs

**What it is:** The same competitive intelligence, reframed for 5 different internal audiences. Different teams need completely different things from the same data.

**The 5 briefs:**

**Sales** — Tactical, deal-level intelligence. "Here's what to say when a prospect mentions Rippling in a demo. Here's the price comparison. Here's the objection handler."

**Product** — Feature gaps, velocity signals, roadmap implications. "They're shipping 3 new releases a month in payments. We're at 1. Here's what their customers want that we don't have yet."

**Marketing** — Positioning counter-plays, messaging gaps, content opportunities. "Their customers are complaining about complexity. Our 'simple setup' positioning is a direct counter to their biggest weakness."

**Leadership** — Strategic picture for board meetings, investor calls, all-hands. "They raised a $50M Series C in November. Their enterprise push is accelerating. This is the threat level and the strategic options."

**Customer Success** — Their customers' pain points = your retention and win-back material. "Their top G2 complaints are exactly the problems you should be asking your customers if they're experiencing — it's how you prevent churn to them."

**How to access:** Each competitor has a "Briefs" tab in the war room. Click it. If briefs haven't been generated yet, there's a "Generate Briefs" button.

---

### 8. Mirror Intelligence (Analyze Your Own Company)

**What it is:** Run the same scan — but on yourself. Get an outside-in view of how the market actually perceives your company, based on external data (not your own description of yourself).

**Why it matters:** Most companies have a "marketing story" of themselves. Mirror Intelligence asks: what does the data say? What do your customers actually say in reviews? What do Reddit users say when they're not talking to your sales team? What signals do your hiring patterns and funding send?

**What you get:**
- Strategic signals framed as "here's what the market is signaling to you"
- A battle card from the outside-in (your genuine strengths confirmed externally, your real weaknesses)
- A **Self-Analysis** breakdown:
  - **Key differentiators** — what external evidence confirms you're actually better at
  - **Market vulnerabilities** — where you're exposed, based on what customers complain about
  - **Competitive moats** — advantages that are structurally hard to copy (network effects, data, switching costs — not just "we have good support")
  - **Customer perception summary** — the honest 1–2 sentence outside view

**Where the self-analysis goes:** Once generated, it flows as context into every future competitor synthesis call. This makes every signal dramatically more specific — instead of generic intelligence, you get "This is how this competitor threatens your specific weakness of no SSO."

---

### 9. Knowledge Base (Competitive Memory)

**What it is:** After each competitor scan, RivalHQ extracts 1–5 key learnings and writes them as durable intelligence documents. These accumulate over time, forming a growing knowledge trail for each competitor.

**The difference from signals:** Signals tell you what happened in this scan. The knowledge base tells you the story across all scans — patterns, trends, escalating moves.

A single signal says: "Rippling raised prices."
A knowledge base entry says: "Rippling has raised enterprise pricing three times in 18 months — from $8/seat to $12/seat to $16/seat. Each increase followed a product release that expanded the feature set to a new compliance use case. The pattern suggests a land-and-expand playbook targeting companies that will pay more for compliance coverage."

**Entry types:**
- **Insight** — a notable observation about strategy, product, or market position
- **Pattern** — something recurring across multiple scans
- **Opportunity** — a confirmed gap that represents a concrete opening for you
- **Risk** — a move, capability, or trajectory that threatens your position

**Where to find it:** Each competitor has a "Knowledge Trail" section in the war room, showing all accumulated entries with timestamps and tags.

**How it improves future analyses:** The latest 3 knowledge base entries for each competitor are automatically injected as context into every synthesis call. This means Claude knows what it already knows — it doesn't waste tokens restating the obvious, and it can identify when something has materially changed versus continuing an existing pattern.

---

### 10. Competitor Discovery (AI-Assisted)

**What it is:** For new users — or anyone wanting to find competitors they don't know about — RivalHQ can search the web and identify relevant competitors from a description of your company.

**How it works:**
1. Describe your company in a few sentences
2. RivalHQ generates targeted search queries, runs them, and finds competitor candidates
3. An AI classifies each candidate as direct, adjacent, or indirect competition
4. You select which ones to track
5. RivalHQ builds a **competitive landscape assessment** — a market map showing each competitor's relative strength, your position, and a market density score

**The landscape assessment** recommends a plan tier based on how many real competitors exist in your space:
- **Starter** — 1–3 competitors (tight niche or early market)
- **Growth** — 4–10 competitors (competitive but defined)
- **Enterprise** — 11+ competitors (established, fragmented market)

**When to use it:** First-time setup, or when you want a systematic view of everyone in your space.

---

### 11. Scheduled Scanning

**What it is:** Competitors can be set to scan automatically — daily or weekly — without you having to trigger scans manually.

**How it works:** RivalHQ runs a background scheduler every 5 minutes. It checks which competitors are due for a scan (based on their schedule and the last time they ran), queues the scan automatically, and runs it in the background. You see the results in your war room the next time you visit, or in your email digest.

**Frequency options:** Daily, Weekly, or Manual (on-demand only).

**Why not hourly?** Most competitors don't change daily. Weekly scans catch pricing changes, major product releases, and hiring signals without creating noise. If you're in a fast-moving market, daily scanning is available.

---

### 12. Real-Time Scan Progress (Live Log)

**What it is:** When you trigger a scan, you can watch it happen in real time. The Live Log tab shows a timestamped stream of everything the AI agent is doing — which page it's visiting, what it found, how long each step took, what it's thinking during synthesis.

**Why it matters:** Competitive intelligence tools are black boxes. RivalHQ shows its work. When a scan says "pricing data unavailable," you can see in the log that it visited the pricing page and what happened (page blocked, redirected to login, no structured data found). You know exactly why the result is what it is.

---

### 13. Admin Dashboard

**What it is:** A separate, password-protected admin interface for whoever runs the RivalHQ installation.

**What admins can see:** All users, their organization names, recent scans across all orgs, total system usage stats, and system health (database and Redis connection status).

**What admins can do:** Delete users, view per-user activity.

**Access:** Navigate to `/admin`. Requires an admin token configured at setup.

---

### 14. Demo Mode

**What it is:** A fully functional war room with pre-loaded sample data, requiring no account and no setup.

**Who it's for:** Evaluating the product before signing up, showing it to stakeholders, or demonstrating capabilities without real competitor data.

**What's in the demo:** NimbleHR (fictional) is the user's company. Competitors are Rippling, Gusto, and Lattice — all with full analyses, change reports, department briefs, market analysis, knowledge base entries, and self-analysis already generated.

**How to access:** Go to `/demo`. A yellow banner shows "DEMO MODE." The guided tour (`?tour=true`) walks through every feature with explanations.

---

## Who Uses Which Features

| Role | Most Relevant Features |
|---|---|
| Founder / CEO | Mirror Intelligence, Market Synthesis, Leadership briefs, Email Digest |
| Head of Sales | Battle cards, Sales briefs, Change Detection (pricing changes) |
| Product Manager | Product briefs, Changelog monitoring, Market Synthesis (table stakes) |
| Marketing | Marketing briefs, Blog/News sources, Consensus Weaknesses |
| Customer Success | CS briefs, Review tracking, Reddit sentiment |
| Competitive Intel analyst | All features — full war room |

---

## How to Get Started

1. **Sign up** at the root URL (`/`) or visit `/demo` to see the product first
2. **Set up your company profile** — name, URL, description, target market, key strengths (this makes every AI analysis specific to your situation)
3. **Add your first competitor** — URL and which data sources to monitor
4. **Run a scan** — takes 3–8 minutes
5. **Optionally: run "Analyze My Company"** in Settings to generate Mirror Intelligence (highly recommended — it makes all future competitor analyses dramatically more specific)
6. **Turn on Email Digest** in Settings to get weekly intelligence without logging in

---

## Privacy and Security

- RivalHQ only scrapes **publicly available** information — pages anyone can visit in a browser
- All scan data is stored per organization — your data is never shared with other users
- Auth is handled via email/password or Google OAuth
- No competitor websites are logged into — only public pages are accessed
- All API endpoints require authentication

---

## Frequently Asked Questions

**Does it work for any industry?**
Yes. The intelligence framework (signals, battle cards, change detection) is domain-agnostic. It works for SaaS, e-commerce, services companies, agencies — any business with publicly visible competitors.

**What if my competitor blocks automated access?**
The system will log a failure for that source and score the data quality accordingly. You'll see "pricing data unavailable" rather than a fabricated analysis. Completeness scores tell you exactly what was collected.

**How is this different from just Googling competitors?**
Google gives you the same public pages. RivalHQ extracts and structures the data from those pages, compares it against the last scan, and uses AI to tell you what changed and what it means — automatically, on a schedule, for every competitor simultaneously.

**Is there a limit on how many competitors I can track?**
The platform is built to handle multiple competitors per organization. Scan concurrency is set to 3 simultaneous jobs to manage load. No hard limit on competitor count is enforced in the software itself.

**Can multiple people at my company use it?**
The system supports multiple users per organization (multi-tenancy is built in). Everyone in the same organization shares the same war room and competitor data.

**What happens if the AI analysis is wrong?**
Every signal includes the raw evidence (data points directly from the scraped data). If a signal seems off, you can check the Raw Data tab to see the underlying data and judge for yourself. The AI doesn't hide its reasoning.
