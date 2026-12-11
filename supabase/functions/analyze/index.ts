import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

// Identifies items in a tote photo. Works with either provider:
//   ANTHROPIC_API_KEY  → Claude   (optional ANTHROPIC_MODEL, default claude-sonnet-5)
//   GEMINI_API_KEY     → Gemini   (optional GEMINI_MODEL,   default gemini-flash-latest)
// If both are set, Claude is used unless AI_PROVIDER=gemini.
// Returns detected items for review — nothing is saved here.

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

// Pull the item array out of model text (bare array, {items:[...]}, or array inside prose)
function extractItems(text: string) {
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return sanitize(parsed);
    if (parsed && Array.isArray(parsed.items)) return sanitize(parsed.items);
  } catch { /* fall through to regex */ }
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { return sanitize(JSON.parse(m[0])); } catch { /* ignore */ } }
  return [];
}

function errorMessage(provider: string, status: number, detail: string) {
  const who = provider === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY';
  if (status === 401 || (status === 400 && /api key/i.test(detail))) return `AI request rejected — the ${who} is invalid or revoked`;
  if (status === 403) return 'AI request forbidden — check the API key permissions';
  if (status === 404) return 'AI model unavailable — check the configured model name';
  if (status === 429) return 'AI is rate-limited or out of quota/credit — try again shortly';
  if (status >= 500) return 'AI service is temporarily unavailable — try again shortly';
  if (status === 400) return 'AI could not read this image — it may be too large or an unsupported format';
  return 'AI analysis failed — please try again';
}

async function callClaude(apiKey: string, image: string, mediaType: string) {
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5',
      max_tokens: 1024,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: PROMPT },
      ] }],
    }),
  });
  if (!resp.ok) return { error: errorMessage('anthropic', resp.status, await resp.text()) };
  const data = await resp.json();
  const text = (data?.content ?? []).map((b: { text?: string }) => b.text ?? '').join('');
  return { items: extractItems(text) };
}

async function callGemini(apiKey: string, image: string, mediaType: string) {
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-flash-latest';
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [
        { inline_data: { mime_type: mediaType, data: image } },
        { text: PROMPT },
      ] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!resp.ok) return { error: errorMessage('gemini', resp.status, await resp.text()) };
  const data = await resp.json();
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p: { text?: string }) => p.text ?? '').join('');
  return { items: extractItems(text) };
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

    const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
    const geminiKey = Deno.env.get('GEMINI_API_KEY');
    const pref = (Deno.env.get('AI_PROVIDER') || '').toLowerCase();
    const provider =
      pref === 'gemini' && geminiKey ? 'gemini'
      : pref === 'anthropic' && anthropicKey ? 'anthropic'
      : anthropicKey ? 'anthropic'
      : geminiKey ? 'gemini'
      : null;
    if (!provider) {
      return json({ error: 'AI is not configured — add GEMINI_API_KEY (free tier) or ANTHROPIC_API_KEY in Supabase → Edge Functions → Secrets' }, 500);
    }

    const { image_base64, media_type } = await req.json();
    if (!image_base64) return json({ error: 'No image provided' }, 400);
    const mediaType = media_type || 'image/jpeg';

    const result = provider === 'gemini'
      ? await callGemini(geminiKey!, image_base64, mediaType)
      : await callClaude(anthropicKey!, image_base64, mediaType);

    if (result.error) return json({ error: result.error, provider }, 502);
    return json({ items: result.items, provider });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 502);
  }
});
