# RivalHQ — Setup Guide

Complete guide for running RivalHQ locally and deploying to Railway.

---

## What you need

| Requirement | Where to get it |
|---|---|
| Node.js 22+ | [nodejs.org](https://nodejs.org) |
| TinyFish API key | [agent.tinyfish.ai](https://agent.tinyfish.ai) |
| Anthropic API key | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| PostgreSQL 15+ | Local install or Railway (production) |
| Redis 7+ | Local install or Railway (production) |

---

## Local Development

### Step 1 — Clone and install

```bash
git clone <your-repo-url>
cd webstalker

npm install --legacy-peer-deps
```

> **Note:** `--legacy-peer-deps` is required because `better-auth` and `drizzle-kit` have a peer dependency conflict. This flag is safe — it just skips the conflict check.

---

### Step 2 — Set up PostgreSQL locally

**Option A — Homebrew (Mac):**
```bash
brew install postgresql@16
brew services start postgresql@16
createdb rivalhq
```

**Option B — Already have Postgres running:**
```bash
createdb rivalhq
```

**Option C — Docker (easiest, no install):**
```bash
docker run -d \
  --name rivalhq-pg \
  -e POSTGRES_USER=rivalhq \
  -e POSTGRES_PASSWORD=password \
  -e POSTGRES_DB=rivalhq \
  -p 5432:5432 \
  postgres:16-alpine
```

---

### Step 3 — Set up Redis locally

**Option A — Homebrew (Mac):**
```bash
brew install redis
brew services start redis
```

**Option B — Docker:**
```bash
docker run -d --name rivalhq-redis -p 6379:6379 redis:7-alpine
```

---

### Step 4 — Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in:

```env
# Required
TINYFISH_API_KEY=tf_xxxxxxxxxxxxxxxxxxxx
ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxx
DATABASE_URL=postgresql://rivalhq:password@localhost:5432/rivalhq
REDIS_URL=redis://localhost:6379
BETTER_AUTH_SECRET=<generate below>
BETTER_AUTH_URL=http://localhost:3000

# Optional but recommended
ADMIN_SECRET=<generate below>

# Leave these empty for local dev
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
PLAUSIBLE_DOMAIN=

PORT=3000
NODE_ENV=development
```

**Generate secrets:**
```bash
# BETTER_AUTH_SECRET
openssl rand -hex 32

# ADMIN_SECRET (for /admin dashboard)
openssl rand -hex 32
```

Paste each output into the corresponding variable in `.env`.

---

### Step 5 — Run database migrations

```bash
npm run db:push
```

This creates all tables in your local Postgres database. Run this once on first setup, and again after any schema changes.

---

### Step 6 — Start the dev server

```bash
npm run dev
```

You should see:

```
INFO  RivalHQ server started  url=http://localhost:3000
```

Open your browser:

| URL | What it is |
|---|---|
| `http://localhost:3000` | War room (main app) |
| `http://localhost:3000/landing` | Landing page |
| `http://localhost:3000/demo` | Demo mode (no login required) |
| `http://localhost:3000/admin` | Admin dashboard |
| `http://localhost:3000/api/health` | Health check |

---

### Day-to-day commands

```bash
npm run dev          # Start dev server with hot reload
npm run typecheck    # TypeScript type check (0 errors expected)
npm run db:push      # Sync schema changes to database
npm run db:generate  # Generate SQL migration files (optional)
npm run build        # Compile TypeScript to dist/
npm start            # Run compiled production build
```

---

### Accessing the Admin Dashboard

1. Go to `http://localhost:3000/admin`
2. Enter the value of `ADMIN_SECRET` from your `.env`
3. The dashboard shows users, scans, and system stats

---

## Production on Railway

Railway handles Postgres, Redis, and your app in one place. This is the recommended setup.

### Step 1 — Create a Railway project

1. Go to [railway.app](https://railway.app) and sign in
2. Click **New Project**
3. Choose **Deploy from GitHub repo** → connect your GitHub and select the repo

---

### Step 2 — Add PostgreSQL

Inside your Railway project:

1. Click **+ New** → **Database** → **PostgreSQL**
2. Railway creates a Postgres instance and gives you `DATABASE_URL`
3. Click on the Postgres service → **Variables** tab → copy `DATABASE_URL`

---

### Step 3 — Add Redis

1. Click **+ New** → **Database** → **Redis**
2. Click on the Redis service → **Variables** tab → copy `REDIS_URL`

---

### Step 4 — Configure your app's environment variables

Click on your **app service** (not Postgres/Redis) → **Variables** tab → add:

```
TINYFISH_API_KEY         = tf_xxxxxxxxxxxxxxxxxxxx
ANTHROPIC_API_KEY        = sk-ant-xxxxxxxxxxxxxxxx
DATABASE_URL             = (paste from Postgres service)
REDIS_URL                = (paste from Redis service)
BETTER_AUTH_SECRET       = (openssl rand -hex 32)
BETTER_AUTH_URL          = https://your-app.up.railway.app
ADMIN_SECRET             = (openssl rand -hex 32)
NODE_ENV                 = production
PORT                     = 3000
```

> **Important:** `BETTER_AUTH_URL` must be your actual Railway public domain — get it from the app service's **Settings → Domains** tab. Set it before your first deploy.

---

### Step 5 — Set up the domain

1. App service → **Settings** → **Networking** → **Generate Domain**
2. Copy the generated URL (e.g. `https://rivalhq-production.up.railway.app`)
3. Paste it into `BETTER_AUTH_URL` in Variables

---

### Step 6 — Deploy

Railway auto-deploys on every push to your main branch. For a manual deploy:

1. Push to GitHub → Railway picks it up automatically
2. Or: Railway dashboard → app service → **Deploy** button

Railway uses your `Dockerfile` automatically. The build process:
1. Compiles TypeScript (`npm run build`)
2. Copies `dist/` and `public/` into the final image
3. Starts with `node dist/server.js`

---

### Step 7 — Run database migrations on Railway

After first deploy, run migrations on the Railway Postgres:

**Option A — Railway CLI:**
```bash
# Install Railway CLI
npm install -g @railway/cli

# Login and link project
railway login
railway link

# Run migrations
railway run npm run db:push
```

**Option B — Railway shell (in browser):**
1. App service → **Deploy** tab → click on latest deployment
2. Click **Shell** (top right) → type:
```bash
npm run db:push
```

---

### Subsequent deploys

After setup, your workflow is:

```bash
# Make changes locally
npm run dev

# When ready — push to GitHub
git add .
git commit -m "your message"
git push

# Railway auto-deploys within ~2 minutes
```

---

## Google OAuth (optional)

To enable "Continue with Google" buttons:

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a project → **APIs & Services** → **Credentials** → **Create OAuth 2.0 Client ID**
3. Application type: **Web application**
4. Authorized redirect URIs:
   - Local: `http://localhost:3000/api/auth/callback/google`
   - Production: `https://your-app.up.railway.app/api/auth/callback/google`
5. Copy the **Client ID** and **Client Secret**
6. Add to `.env` (local) and Railway Variables (production):
   ```
   GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxxxxxx
   ```

---

## Troubleshooting

**`npm install` fails with peer dependency errors**
```bash
npm install --legacy-peer-deps
```

**`npm run db:push` fails — connection refused**
- Make sure Postgres is running: `pg_isready -h localhost`
- Check `DATABASE_URL` in `.env` is correct

**Redis connection errors on startup**
- Make sure Redis is running: `redis-cli ping` (should return `PONG`)

**Auth errors in production**
- `BETTER_AUTH_URL` must exactly match your public domain (no trailing slash)
- Make sure `BETTER_AUTH_SECRET` is set and at least 32 characters

**Scans never complete / queue not processing**
- Worker runs in the same process — check logs for BullMQ errors
- Redis must be reachable from the app

**`Cannot find module` errors after schema changes**
- Run `npm run db:push` again after pulling new code

---

## Architecture recap

```
Browser → Hono server (port 3000)
              ├── /api/auth/*        ← better-auth (login, signup, Google OAuth)
              ├── /api/*             ← your routes (competitors, scans, warroom)
              ├── /api/admin/*       ← admin API (requires ADMIN_SECRET header)
              ├── /landing           ← serves public/webstalker.html
              ├── /demo              ← serves public/index.html in demo mode
              └── /*                 ← serves public/ static files

Background (same process):
  BullMQ Worker → picks up scan jobs → calls TinyFish + Anthropic Claude → stores results
  node-cron Scheduler → every 5 min checks for due scans → enqueues them
```
