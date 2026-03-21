# RivalHQ — Autonomous Competitive Intelligence

Deploy AI agents that navigate the live web, extract real intelligence, and tell you exactly how to beat each competitor — specific to your company.

**Stack:** Node.js 22 · TypeScript 5.7 · Hono · PostgreSQL · Redis · BullMQ · better-auth · TinyFish · Claude

---

## Prerequisites

- Node.js 22+
- PostgreSQL 15+
- Redis 7+
- TinyFish API key — [agent.tinyfish.ai](https://agent.tinyfish.ai)
- Anthropic API key — [console.anthropic.com](https://console.anthropic.com)

---

## Quick Start

### 1. Install dependencies

```bash
npm install --legacy-peer-deps
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
TINYFISH_API_KEY=your_key_here
ANTHROPIC_API_KEY=your_key_here
DATABASE_URL=postgresql://user:password@localhost:5432/rivalhq
REDIS_URL=redis://localhost:6379
BETTER_AUTH_SECRET=<openssl rand -hex 32>
BETTER_AUTH_URL=http://localhost:3000
PORT=3000
NODE_ENV=development
```

### 3. Set up database

```bash
# Create the database
createdb rivalhq

# Run migrations
npm run db:push
```

### 4. Start development server

```bash
npm run dev
```

### Windows one-command local mode (Docker DB + Redis, app local)

```bash
npm run dev:local
```

This command automatically:
- starts `postgres` and `redis` via Docker Compose
- waits for Postgres readiness
- runs `drizzle-kit push --force`
- starts the app locally (`npm run dev`)

Open `http://localhost:3000` → sign up → add your company → add competitors → scan.

---

## Docker (recommended for production)

```bash
# Copy and fill in .env
cp .env.example .env

# Start everything (Postgres + Redis + app)
docker compose up -d

# Run database migrations
docker compose exec app npm run db:push
```

---

## Architecture

```
src/
├── server.ts              # Hono entry point
├── config/index.ts        # Env validation (Zod)
├── types/index.ts         # Shared TypeScript types
├── db/
│   ├── schema.ts          # Drizzle ORM schema
│   └── index.ts           # DB client
├── auth/
│   ├── index.ts           # better-auth setup
│   └── middleware.ts      # requireAuth Hono middleware
├── agent/
│   ├── tinyfish.ts        # TinyFish SSE API client
│   ├── extractor.ts       # Goal templates per data source
│   ├── orchestrator.ts    # Scan workflow coordinator
│   └── synthesis.ts       # Claude claude-sonnet-4 synthesis
├── queue/
│   ├── index.ts           # BullMQ queue
│   ├── worker.ts          # Background worker (concurrency 3)
│   └── scheduler.ts       # node-cron auto-scan scheduler
├── api/
│   ├── routes.ts          # Scan CRUD + SSE stream
│   └── org.ts             # Company, competitor, war room
├── storage/index.ts       # PostgreSQL via Drizzle
└── utils/
    ├── sse.ts             # SSE event bus
    ├── logger.ts          # Structured JSON logger
    └── helpers.ts         # ID gen, URL normalize, SSRF check

public/
├── index.html             # War room SPA (vanilla JS)
└── rivalhq.html        # Landing page (served at /landing)
```

---

## API Reference

### Auth (better-auth)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/sign-up/email` | Create account |
| POST | `/api/auth/sign-in/email` | Sign in |
| POST | `/api/auth/sign-out` | Sign out |
| GET | `/api/auth/get-session` | Get current session |

### Setup & Profile
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/setup` | First-time: create org + company profile |
| GET | `/api/me` | Current user + company |
| PUT | `/api/company` | Update company profile |

### Competitors
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/competitors` | Add competitor |
| GET | `/api/competitors` | List competitors |
| PUT | `/api/competitors/:id` | Update competitor |
| DELETE | `/api/competitors/:id` | Soft delete |
| POST | `/api/competitors/:id/schedule` | Set scan schedule |
| GET | `/api/competitors/:id/latest` | Latest scan result |
| GET | `/api/warroom` | Full war room (all analyses) |

### Scans
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/scans` | Create scan job |
| GET | `/api/scans` | List scans |
| GET | `/api/scans/:id` | Get scan + result |
| DELETE | `/api/scans/:id` | Delete scan |
| GET | `/api/scans/:id/stream` | SSE live stream |
| GET | `/api/health` | Health check |

---

## How TinyFish Is Used

RivalHQ uses the single TinyFish SSE endpoint:

```
POST https://agent.tinyfish.ai/v1/automation/run-sse
X-API-Key: TINYFISH_API_KEY
{ "url": "https://competitor.com/pricing", "goal": "Extract all pricing tiers..." }
```

The response is an SSE stream of `THINKING`, `ACTION`, and `COMPLETE` events. The `COMPLETE` event contains the extracted `resultJson`.

No sessions, no navigate/click/scroll — just a URL and a goal in plain English.

---

## How Claude Is Used

After extraction, raw intelligence flows into Claude claude-sonnet-4:

1. User's company profile (name, description, target market, strengths) provides context
2. All extracted data (pricing, jobs, changelog, reviews) is included
3. Claude returns structured JSON: signals (sorted by severity), battle card, and executive summary
4. Every insight is specific to the user's company — not generic competitive advice

---

## Production Notes

- **Database:** Drizzle ORM makes it easy to add migrations (`npm run db:generate`)
- **Queue:** BullMQ with concurrency 3; retries 3× with exponential backoff
- **Auth:** better-auth session cookies (7-day rolling); set `BETTER_AUTH_URL` to your domain
- **CORS:** In production, CORS is restricted to `BETTER_AUTH_URL` only
- **SSRF:** All URLs checked against private IP ranges before sending to TinyFish
