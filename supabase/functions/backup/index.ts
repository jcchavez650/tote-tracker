import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

// Full data export for the automatic PC/USB backup tool.
// Auth: header `x-backup-token` whose SHA-256 must match a row in public.backup_keys
// (no Supabase login needed, so a scheduled task can call it).
// Returns all tables plus short-lived download links for every scan photo.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-backup-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const token = req.headers.get('x-backup-token') ?? '';
    if (token.length < 32) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: key } = await admin.from('backup_keys').select('id').eq('token_hash', await sha256Hex(token)).maybeSingle();
    if (!key) return json({ error: 'Unauthorized' }, 401);
    await admin.from('backup_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);

    // Read every row (paged, so large inventories aren't cut off at 1000 rows)
    async function all(table: string, order: string) {
      const rows: Record<string, unknown>[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin.from(table).select('*').order(order).range(from, from + 999);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) return rows;
      }
    }
    const [profiles, settings, totes, items, photos] = await Promise.all([
      all('profiles', 'created_at'), all('settings', 'key'), all('totes', 'created_at'),
      all('items', 'tote_id'), all('photos', 'created_at'),
    ]);

    // One-hour download links for the private photo files
    const urls: Record<string, string> = {};
    for (let i = 0; i < photos.length; i += 100) {
      const paths = photos.slice(i, i + 100).map((p) => p.path as string);
      const { data } = await admin.storage.from('tote-photos').createSignedUrls(paths, 3600);
      for (const s of data ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }

    return json({
      exported_at: new Date().toISOString(),
      project: 'tote-tracker',
      counts: { users: profiles.length, totes: totes.length, items: items.length, photos: photos.length },
      profiles, settings, totes, items,
      photos: photos.map((p) => ({ ...p, download_url: urls[p.path as string] ?? null })),
    });
  } catch (e) {
    console.error('backup failed', (e as Error)?.message ?? e);
    return json({ error: 'Backup failed' }, 500);
  }
});
