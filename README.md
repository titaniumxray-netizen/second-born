# Second Born

A **Muse-inspired**, **$0** autonomous personal WhatsApp AI assistant with:

- **`apps/agent`** — **Node.js + TypeScript + Baileys** WhatsApp WebSocket bridge (~80 MB RAM, no Chrome) + **Gemini (`gemini-3.8-flash` primary, `gemini-3.5-flash-lite` fallback)** + optional **Groq** fallback + **Sentinel Safety Gate** + **Supabase-backed WhatsApp auth persistence**.
- **`apps/web`** — **Next.js App Router** web dashboard (OpenAI / Muse AI monochrome dark aesthetic), ready for **Vercel** with a server-side secret-safe API proxy (`/api/agent/[...path]`).
- **`apps/mobile`** — **React Native + Expo** mobile app sharing the exact same design system and **Supabase Realtime** database.
- **`supabase/schema.sql`** — PostgreSQL schema with Row Level Security, Realtime channels, and `whatsapp_auth_keys` persistence.

---

## Free ($0) Cloud Deployment Guide

### Step 1 — Create Supabase Database (free, no card)
1. Sign up at https://supabase.com and create a project named `second-born`.
2. Open **SQL Editor** → paste [`supabase/schema.sql`](supabase/schema.sql) → click **Run**.
3. Copy from **Project Settings → API**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` *(keep secret — server only!)*

### Step 2 — Get Free Gemini API Key (free, no card)
1. Visit https://aistudio.google.com → create a free `GEMINI_API_KEY`.
2. Optionally grab a free `GROQ_API_KEY` at https://console.groq.com for automatic fallback.

### Step 3 — Deploy Agent Server on Render Free (or Railway Free)
1. Push this repo to GitHub.
2. In **Render** (https://render.com), click **New → Blueprint** and select this repo (it reads [`render.yaml`](render.yaml) automatically).
3. Fill in the secret env vars:
   - `GEMINI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `AGENT_API_SECRET` (generate any long random password)
   - `ALLOWED_ORIGINS` (your Vercel URL once deployed)
4. After deploy, your agent runs in the cloud at `https://<your-agent>.onrender.com`.

### Step 4 — Deploy Web Dashboard on Vercel (free, no card)
1. Sign in at https://vercel.com → **Add New → Project** → import this repo.
2. Set **Root Directory** to `apps/web`.
3. Add env vars:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `AGENT_SERVER_URL` (`https://<your-agent>.onrender.com`)
   - `AGENT_API_SECRET` *(same secret as Render — stays server-side only!)*
4. Click **Deploy**.

### Step 5 — Link WhatsApp
Open your deployed Vercel dashboard → **Connect** tab:
- Enter your WhatsApp number with country code (e.g., `2348012345678`) → tap **Get Code**.
- On your phone: **WhatsApp → Linked Devices → Link a device → Link with phone number** and type the code.
- Because auth keys are stored in Supabase Postgres (`whatsapp_auth_keys`), restarts won't log you out!

### Step 6 — Run the React Native Mobile App (free via Expo Go)
```bash
cd apps/mobile
cp .env.example .env
# Fill in EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, EXPO_PUBLIC_WEB_API_URL
npm install
npx expo start
```
Scan the QR code with **Expo Go** on Android or iPhone!

---

## Owner Self-Commands (message yourself on WhatsApp)
- `!pause` — Pause autonomous replies
- `!resume` — Resume autonomous replies
- `!status` — Check status, pending queue & active AI model
- `!remember <fact>` — Save a fact to Active Memory
- `!task <title>` — Save a follow-up task

## Safety Note
Unofficial WhatsApp Web automation (`Baileys`) carries a risk of account restrictions under WhatsApp's Terms of Service if abused. Keep `DEFAULT_CONTACT_MODE=approve`, leave `IGNORE_GROUPS=true`, and let **Sentinel** intercept money, OTPs, emergencies, and commitments.
