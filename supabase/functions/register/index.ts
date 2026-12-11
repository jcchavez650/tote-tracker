import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { email, name, password } = await req.json();
    if (!email || !name || !password) return json({ error: 'Email, name and password are required' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Invalid email address' }, 400);
    if (String(password).length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { count } = await admin.from('profiles').select('*', { count: 'exact', head: true });
    const userCount = count ?? 0;
    if (userCount > 0) {
      const { data: setting } = await admin.from('settings').select('value').eq('key', 'open_registration').single();
      if (setting?.value !== 'true') {
        return json({ error: 'Registration is closed. Ask an admin to create an account for you.' }, 403);
      }
    }

    const { error } = await admin.auth.admin.createUser({
      email: String(email).toLowerCase().trim(),
      password,
      email_confirm: true,
      user_metadata: { name: String(name).trim().slice(0, 100), role: 'viewer' },
    });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
