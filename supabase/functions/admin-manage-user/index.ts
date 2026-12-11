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
    const { data: me } = await admin.from('profiles').select('role').eq('id', user.id).single();
    if (me?.role !== 'admin') return json({ error: 'Admin access required' }, 403);

    const { action, id, name, role, password } = await req.json();
    if (!id) return json({ error: 'Missing user id' }, 400);
    const { data: target } = await admin.from('profiles').select('role').eq('id', id).single();
    if (!target) return json({ error: 'User not found' }, 404);

    async function adminCount() {
      const { count } = await admin.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'admin');
      return count ?? 0;
    }

    if (action === 'delete') {
      if (id === user.id) return json({ error: 'You cannot delete your own account' }, 400);
      if (target.role === 'admin' && (await adminCount()) <= 1) return json({ error: 'Cannot remove the last admin' }, 400);
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === 'update') {
      const validRole = ['admin', 'editor', 'viewer'].includes(role) ? role : target.role;
      if (target.role === 'admin' && validRole !== 'admin' && (await adminCount()) <= 1) {
        return json({ error: 'Cannot remove the last admin' }, 400);
      }
      if (password) {
        if (String(password).length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
        const { error: pErr } = await admin.auth.admin.updateUserById(id, { password });
        if (pErr) return json({ error: pErr.message }, 400);
      }
      const patch: Record<string, unknown> = { role: validRole };
      if (typeof name === 'string' && name.trim()) patch.name = name.trim().slice(0, 100);
      const { data: updated, error: profErr } = await admin.from('profiles')
        .update(patch).eq('id', id).select('id,email,name,role,created_at').single();
      if (profErr) return json({ error: profErr.message }, 400);
      return json({ user: updated });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
