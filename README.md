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
2. **Edge Functions → Secrets:** add **one** AI key for photo scanning:
   - `GEMINI_API_KEY` — Google Gemini, has a free tier (get a key at aistudio.google.com).
     Optional `GEMINI_MODEL` (default `gemini-flash-latest`).
   - `ANTHROPIC_API_KEY` — Claude (pay per use). Optional `ANTHROPIC_MODEL`
     (default `claude-sonnet-5`).
   - If both are set, Claude is used; set `AI_PROVIDER=gemini` to prefer Gemini.

## No API key? Paste a list instead
On any tote, tap **📋 Paste a list (from the Claude app)**: copy the suggested prompt,
send it with a photo in the Claude app (your normal subscription), and paste Claude's
answer back. It opens the same review screen as the scanner, where you can edit and save.

## Automatic USB backup (Windows)
`tools/usb-backup/` is a small Windows tool that backs Tote Tracker up to a USB stick
once a day, whenever the stick is plugged in (data, spreadsheet, and scan photos; keeps
the last 30). It calls the `backup` Edge Function, authorized by a private key whose
SHA-256 hash is stored in `public.backup_keys`. The committed script has a
`__BACKUP_TOKEN__` placeholder — personal copies with a real key are never committed.
