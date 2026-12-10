'use client';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Only allow same-site relative redirects (prevents open redirects via ?next=).
export function safeNext(n, fallback = '/') {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : fallback;
}

export function passwordProblems(pw) {
  const p = [];
  if (pw.length < 8) p.push('at least 8 characters');
  if (!/[a-zA-Z]/.test(pw)) p.push('a letter');
  if (!/\d/.test(pw)) p.push('a number');
  return p;
}
export function passwordStrength(pw) {
  let s = 0;
  if (pw.length >= 8) s++; if (pw.length >= 12) s++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++; if (/[^\w]/.test(pw)) s++;
  return Math.min(s, 4);
}

// Debounced username availability check against the database.
export function useUsernameCheck(value, current) {
  const [state, setState] = useState({ status: 'idle', msg: '' });
  useEffect(() => {
    const u = (value || '').trim().toLowerCase();
    if (!u || u === current) { setState({ status: 'idle', msg: '' }); return; }
    if (!USERNAME_RE.test(u)) { setState({ status: 'bad', msg: '3–20 lowercase letters, numbers or _' }); return; }
    setState({ status: 'checking', msg: 'Checking…' });
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('username_available', { u });
      if (error) setState({ status: 'idle', msg: '' });
      else setState(data ? { status: 'ok', msg: `@${u} is available` } : { status: 'bad', msg: `@${u} is taken or reserved` });
    }, 350);
    return () => clearTimeout(t);
  }, [value, current]);
  return state;
}

export function friendlyAuthError(e) {
  const m = (e && (e.message || e.error_description)) || String(e || '');
  if (/invalid login credentials/i.test(m)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(m)) return 'Please verify your email first.';
  if (/user is banned/i.test(m)) return 'This account has been banned. Contact support if you believe this is a mistake.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
  if (/weak|password should/i.test(m)) return 'Choose a stronger password: 8+ characters with letters and numbers.';
  return m;
}
