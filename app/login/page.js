'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { safeNext } from '../../lib/redirect';
import { EMAIL_RE, CODE_RE, RESEND_SECONDS, normalizePhone, maskTarget, isNoAccount, friendly } from '../../lib/otp';

// Passwordless login: the user enters an email or phone number, Supabase sends a one-time code,
// the user types it here, and Supabase verifies it and starts the session.
export default function Login() {
  const { user } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState('in');          // 'in' = log in, 'up' = create account
  const [channel, setChannel] = useState('email'); // 'email' | 'phone'
  const [step, setStep] = useState('start');       // 'start' = ask for address, 'code' = ask for code
  const [target, setTarget] = useState('');        // normalized email or E.164 phone the code went to
  const [profileData, setProfileData] = useState(null);
  const [next, setNext] = useState('/feed/learn');
  const [err, setErr] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const codeRef = useRef(null);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setNext(safeNext(p.get('next')));
    if (p.get('mode') === 'up') setMode('up');
  }, []);
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  const reset = (m = mode, c = channel) => { setMode(m); setChannel(c); setStep('start'); setErr(''); setInfo(''); };

  async function send(to, data) {
    const create = mode === 'up';
    const options = { shouldCreateUser: create, ...(create ? { data } : {}) };
    return channel === 'email'
      ? supabase.auth.signInWithOtp({ email: to, options: { ...options, emailRedirectTo: location.origin + next } })
      : supabase.auth.signInWithOtp({ phone: to, options: { ...options, channel: 'sms' } });
  }

  async function start(e) {
    e.preventDefault(); setErr(''); setInfo('');
    const f = new FormData(e.currentTarget);
    const raw = String(f.get('to') || '').trim();
    const to = channel === 'email' ? raw.toLowerCase() : normalizePhone(raw);
    if (channel === 'email' && !EMAIL_RE.test(to)) return setErr('Enter a valid email address.');
    if (channel === 'phone' && !to) return setErr('Enter your number with country code, e.g. +91 98765 43210.');

    let data = null;
    if (mode === 'up') {
      const username = String(f.get('username') || '').trim().toLowerCase();
      const name = String(f.get('name') || '').trim();
      if (name.length < 2 || name.length > 40) return setErr('Please enter your name (2 to 40 characters).');
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return setErr('Username: 3 to 20 lowercase letters, numbers or _.');
      if (!f.get('terms')) return setErr('Please accept the community rules and terms to continue.');
      data = { username, name };
    }

    setBusy(true);
    try {
      if (data) {
        const { data: taken } = await supabase.from('profiles').select('id').eq('username', data.username).maybeSingle();
        if (taken) return setErr('That username is taken.');
      }
      const { error } = await send(to, data);
      // Log-in tab with an unknown address: answer exactly as if a code was sent, so this form
      // cannot be used to find out which emails or phone numbers have accounts.
      if (error && !(mode === 'in' && isNoAccount(error))) return setErr(friendly(error));
      setTarget(to); setProfileData(data); setStep('code'); setWait(RESEND_SECONDS);
      setInfo(mode === 'in' ? `If an account exists for ${maskTarget(channel, to)}, a code is on its way.` : `We sent a code to ${maskTarget(channel, to)}.`);
    } finally { setBusy(false); }
  }

  async function verify(e) {
    e.preventDefault(); setErr('');
    const token = String(new FormData(e.currentTarget).get('code') || '').replace(/\s/g, '');
    if (!CODE_RE.test(token)) return setErr('Enter the code from your ' + (channel === 'email' ? 'email' : 'text message') + '.');
    setBusy(true);
    const { error } = channel === 'email'
      ? await supabase.auth.verifyOtp({ email: target, token, type: 'email' })
      : await supabase.auth.verifyOtp({ phone: target, token, type: 'sms' });
    setBusy(false);
    if (error) return setErr(friendly(error));
    // Success: AuthProvider sees the new session and the effect above redirects.
  }

  async function resend() {
    if (wait > 0 || busy) return;
    setErr(''); setBusy(true);
    const { error } = await send(target, profileData);
    setBusy(false);
    if (error && !(mode === 'in' && isNoAccount(error))) return setErr(friendly(error));
    setWait(RESEND_SECONDS); setInfo('A new code has been sent. Only the newest code works.');
  }

  async function google() {
    setErr('');
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + next } });
    if (error) setErr(friendly(error));
  }

  const tab = (c, label) => (
    <button type="button" role="tab" aria-selected={channel === c} className={channel === c ? 'pri' : ''}
      onClick={() => reset(mode, c)} style={{ flex: 1 }}>{label}</button>
  );

  return (
    <div className="auth">
      <h1>🌿 HumindHub</h1>
      <div className="box">
        <h2>{step === 'code' ? 'Enter your code' : mode === 'in' ? 'Log in' : 'Create your account'}</h2>

        {step === 'start' ? (
          <>
            <div className="row" role="tablist" aria-label="Get your code by" style={{ margin: '8px 0' }}>
              {tab('email', 'Email')}{tab('phone', 'Phone (SMS)')}
            </div>
            <form onSubmit={start} noValidate key={mode + channel}>
              {mode === 'up' && <>
                <input name="name" placeholder="Full name" maxLength={40} autoComplete="name" required />
                <input name="username" placeholder="Username (letters, numbers, _)" maxLength={20} autoCapitalize="none" autoComplete="username" required />
              </>}
              {channel === 'email'
                ? <input name="to" type="email" placeholder="Email" autoComplete="email" autoCapitalize="none" required />
                : <input name="to" type="tel" placeholder="Phone with country code, e.g. +91 98765 43210" autoComplete="tel" inputMode="tel" required />}
              {mode === 'up' && (
                <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start', margin: '6px 0' }}>
                  <input name="terms" type="checkbox" style={{ width: 'auto', margin: '2px 0 0' }} />
                  <span>I agree to the community rules and the <a href="/about" target="_blank">privacy policy and terms</a>.</span>
                </label>
              )}
              {err && <div className="err" role="alert">{err}</div>}
              <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 8 }}>{busy ? 'Please wait…' : 'Send code'}</button>
            </form>
            <p className="small" style={{ textAlign: 'center' }}>No password needed. We send you a one-time code each time you log in.</p>
            <button onClick={google} disabled={busy} style={{ width: '100%' }}>Continue with Google</button>
            <p className="small" style={{ textAlign: 'center' }}>
              {mode === 'in'
                ? <>New here? <a href="#" onClick={(e) => { e.preventDefault(); reset('up'); }}>Create an account</a></>
                : <>Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); reset('in'); }}>Log in</a></>}
            </p>
          </>
        ) : (
          <>
            {info && <p className="small" role="status">{info}</p>}
            <form onSubmit={verify} noValidate>
              <input ref={codeRef} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={10}
                placeholder="6-digit code" style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center' }} required />
              {err && <div className="err" role="alert">{err}</div>}
              <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 8 }}>{busy ? 'Checking…' : 'Verify and continue'}</button>
            </form>
            <p className="small" style={{ textAlign: 'center' }}>
              <button type="button" onClick={resend} disabled={wait > 0 || busy} style={{ fontSize: 13 }}>
                {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
              </button>
              <br />
              <a href="#" onClick={(e) => { e.preventDefault(); reset(); }}>Use a different {channel === 'email' ? 'email' : 'number'}</a>
              {mode === 'in' && <> · <a href="#" onClick={(e) => { e.preventDefault(); reset('up'); }}>Create an account</a></>}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
