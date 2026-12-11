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
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Authentication required' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: uerr } = await caller.auth.getUser();
    if (uerr || !user) return json({ error: 'Authentication required' }, 401);

    const admin = createClient(url, service);
    const { data: prof } = await admin.from('profiles').select('role').eq('id', user.id).single();
    if (prof?.role !== 'admin') return json({ error: 'Admin access required' }, 403);

    const { email, name, password, role } = await req.json();
    if (!email || !name || !password) return json({ error: 'Email, name and password are required' }, 400);
    if (String(password).length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
    const validRole = ['admin', 'editor', 'viewer'].includes(role) ? role : 'viewer';

    const { data, error } = await admin.auth.admin.createUser({
      email: String(email).toLowerCase().trim(),
      password,
      email_confirm: true,
      user_metadata: { name: String(name).trim().slice(0, 100), role: validRole },
    });
    if (error) return json({ error: error.message }, 400);

    const { data: newProf } = await admin.from('profiles').select('id,email,name,role,created_at').eq('id', data.user.id).single();
    return json({ user: newProf });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
