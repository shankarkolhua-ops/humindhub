'use client';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';

const Ctx = createContext({ user: null, profile: null, loading: true, refresh: () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [s, setS] = useState({ user: null, profile: null, loading: true });
  const load = useCallback(async (session) => {
    const user = session?.user || null;
    let profile = null;
    if (user) { const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single(); profile = data; }
    setS({ user, profile, loading: false });
  }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { setTimeout(() => load(session), 0); });
    return () => sub.subscription.unsubscribe();
  }, [load]);
  const refresh = useCallback(async () => { const { data } = await supabase.auth.getSession(); await load(data.session); }, [load]);
  return <Ctx.Provider value={{ ...s, refresh }}>{children}</Ctx.Provider>;
}
