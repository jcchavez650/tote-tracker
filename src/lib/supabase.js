import { createClient } from '@supabase/supabase-js';

// Public Supabase project credentials. The publishable (anon) key is safe to
// ship in the browser — all access is enforced by Row-Level Security on the
// server. Overridable via Vite env vars for other environments.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://lqjgvpnkzhsrpusqnwkc.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_S62KPFBBkPl1sASTMC55qg_uBRW_v92';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

// Base URL for a given Edge Function
export const fnUrl = (name) => `${SUPABASE_URL}/functions/v1/${name}`;

// Public share link for a tote (hash route, works on GitHub Pages under a base path)
export const shareLink = (token) => `${window.location.origin}${import.meta.env.BASE_URL}#/share/${token}`;

export { SUPABASE_ANON_KEY };
