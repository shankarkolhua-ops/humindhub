'use client';
import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from './supabase';

const Ctx = createContext({ user: null, profile: null, perms: [], aal: null, loading: true, leaving: false, refresh: async () => {}, signOut: async () => {} });
export const useAuth = () => useContext(Ctx);

// Roles, labels and badges shared by the UI. The database is the authority; this only drives display.
export const ROLES = {
  super_admin: { label: 'Super Admin', rank: 4 },
  admin: { label: 'Admin', rank: 3 },
  moderator: { label: 'Moderator', rank: 2 },
  contributor: { label: 'Verified Contributor', rank: 1 },
  user: { label: 'Member', rank: 0 },
};
export const isStaffRole = (r) => ['moderator', 'admin', 'super_admin'].includes(r);

// Mirrors can_write() in the database, which is the authority: only approved accounts that are not
// suspended can post, reply, like, follow, message, join groups or upload. Saving and reporting are open
// to every signed-in account.
export function canWrite(p) {
  if (!p) return false;
  if (p.status === 'active') return true;
  return p.status === 'suspended' && !!p.suspended_until && new Date(p.suspended_until) <= new Date();
}
// New accounts wait for staff approval ('pending'); 'rejected' means they were not approved.
export const awaitingApproval = (p) => !!p && (p.status === 'pending' || p.status === 'rejected');

export function AuthProvider({ children }) {
  const [s, setS] = useState({ user: null, profile: null, perms: [], aal: null, loading: true });
  const [leaving, setLeaving] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (session) => {
    const n = ++seq.current;
    const user = session?.user || null;
    let profile = null, perms = [], aal = null;
    if (user) {
      const [p, a] = await Promise.all([
        supabase.rpc('my_profile'),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      profile = p.data && p.data.id ? p.data : null;
      aal = a.data ? { current: a.data.currentLevel, next: a.data.nextLevel } : null;
      if (profile && isStaffRole(profile.role)) {
        const { data } = await supabase.from('role_permissions').select('permission').eq('role', profile.role);
        perms = (data || []).map((x) => x.permission);
      }
      supabase.rpc('touch_last_seen').then(() => {}, () => {});
    }
    if (n === seq.current) setS({ user, profile, perms, aal, loading: false });
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return;
      setTimeout(() => load(session), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const refresh = useCallback(async () => { const { data } = await supabase.auth.getSession(); await load(data.session); }, [load]);
  // Sign out and leave with a full page load, so nothing of the previous user stays in memory
  // (React state, router cache). `leaving` stops the Shell from redirecting to /login meanwhile.
  // scope 'local' ends this device's session on the server; 'global' ends every session.
  const signOut = useCallback(async (to = '/', scope = 'local') => {
    setLeaving(true);
    try { await supabase.auth.signOut({ scope }); } catch { /* the local session is cleared regardless */ }
    window.location.replace(to);
  }, []);
  // Staff permissions only apply to 2FA-verified sessions (enforced in the database).
  const can = useCallback((p) => s.aal?.current === 'aal2' && s.perms.includes(p), [s.aal, s.perms]);
  return <Ctx.Provider value={{ ...s, leaving, refresh, can, signOut }}>{children}</Ctx.Provider>;
}
