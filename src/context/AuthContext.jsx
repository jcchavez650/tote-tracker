import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, fnUrl, SUPABASE_ANON_KEY } from '../lib/supabase.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); // profile: { id, email, name, role }
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (session) => {
    if (!session?.user) { setUser(null); return; }
    const { data } = await supabase
      .from('profiles').select('id,email,name,role').eq('id', session.user.id).single();
    setUser(data || { id: session.user.id, email: session.user.email, name: session.user.email, role: 'viewer' });
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      await loadProfile(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      loadProfile(session);
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const login = useCallback(async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.toLowerCase().trim(), password,
    });
    if (error) {
      throw new Error(/invalid login/i.test(error.message) ? 'Invalid email or password' : error.message);
    }
  }, []);

  const register = useCallback(async (email, name, password) => {
    // The register Edge Function enforces invite-only and makes the first user admin
    const res = await fetch(fnUrl('register'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ email, name, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    await login(email, password);
  }, [login]);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, supabase }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
