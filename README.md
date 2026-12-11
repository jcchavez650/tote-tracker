# Tote Tracker

AI-powered storage inventory: photograph a tote/bin, let Claude list what's inside,
organize it, and share a read-only contents page (QR code) with anyone.

**Stack:** React + Vite front end on **GitHub Pages**, backend on **Supabase**
(Postgres + Auth + Storage + Edge Functions). No server to run.

## Backend (Supabase project `tote-tracker`, ref `lqjgvpnkzhsrpusqnwkc`)
- Tables: `profiles`, `totes`, `items`, `photos`, `settings` — all Row-Level-Security protected
- Auth: Supabase Auth; roles `admin` / `editor` / `viewer`; first signup becomes admin
- Storage: private bucket `tote-photos`
- Edge Functions: `register`, `analyze` (Claude vision), `admin-create-user`, `admin-manage-user`
- Public sharing via the `get_shared_tote(token)` RPC
- SQL + function source live under [`supabase/`](./supabase)

The public Supabase URL + anon key are in `src/lib/supabase.js` (safe to ship —
all access is guarded by RLS).

## Run locally
```bash
npm install
npm run dev
```

## Deploy (GitHub Pages)
`.github/workflows/deploy.yml` builds the app and publishes it to the `gh-pages`
branch on every push to `main`.

One-time: **Settings → Pages → Source: "Deploy from a branch" → `gh-pages` / `(root)`**.
Live at **https://jcchavez650.github.io/tote-tracker/**

## Supabase one-time setup
1. **Authentication → Providers → Email:** turn **off** "Allow new users to sign up"
   (keeps it invite-only; the app creates accounts via Edge Functions).
2. **Edge Functions → Secrets:** add `ANTHROPIC_API_KEY` for AI scanning
   (optional `ANTHROPIC_MODEL`, defaults to `claude-sonnet-5`).
