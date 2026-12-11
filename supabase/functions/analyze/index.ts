import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const PROMPT = `You are analyzing the contents of a storage tote/bin. List every item you can see in the image.

Return ONLY a JSON array of objects with this exact format (no other text):
[
  { "name": "item name", "quantity": 1, "notes": "optional details like color, size, brand" }
]

Be specific and descriptive. If you see multiple of the same item, use the quantity field. If you cannot identify an item clearly, describe what you see.`;

function sanitize(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((it) => it && typeof it === 'object')
    .map((it: Record<string, unknown>) => ({
      name: typeof it.name === 'string' ? it.name.trim().slice(0, 200) : null,
      quantity: Number.isInteger(it.quantity) && (it.quantity as number) > 0 && (it.quantity as number) <= 9999 ? it.quantity : 1,
      notes: typeof it.notes === 'string' ? it.notes.trim().slice(0, 1000) : null,
    }))
    .filter((it) => it.name);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Authentication required' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: uerr } = await caller.auth.getUser();
    if (uerr || !user) return json({ error: 'Authentication required' }, 401);
    const { data: prof } = await caller.from('profiles').select('role').eq('id', user.id).single();
    if (!['editor', 'admin'].includes(prof?.role)) return json({ error: 'Editor or admin access required' }, 403);

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) return json({ error: 'AI is not configured — set ANTHROPIC_API_KEY on the server' }, 500);

    const { image_base64, media_type } = await req.json();
    if (!image_base64) return json({ error: 'No image provided' }, 400);

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5',
        max_tokens: 1024,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: media_type || 'image/jpeg', data: image_base64 } },
          { type: 'text', text: PROMPT },
        ] }],
      }),
    });

    if (!resp.ok) {
      const status = resp.status;
      let msg = 'AI analysis failed — please try again';
      if (status === 401) msg = 'AI request rejected — the ANTHROPIC_API_KEY is invalid or revoked';
      else if (status === 403) msg = 'AI request forbidden — check the API key permissions';
      else if (status === 404) msg = 'AI model unavailable — check the configured model name';
      else if (status === 429) msg = 'AI is rate-limited or out of credit — try again shortly';
      else if (status >= 500) msg = 'AI service is temporarily unavailable — try again shortly';
      else if (status === 400) msg = 'AI could not read this image — it may be too large or an unsupported format';
      return json({ error: msg }, 502);
    }

    const data = await resp.json();
    const text = data?.content?.[0]?.text ?? '';
    let items: unknown[] = [];
    const m = text.match(/\[[\s\S]*\]/);
    if (m) items = sanitize(JSON.parse(m[0]));
    return json({ items });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 502);
  }
});
