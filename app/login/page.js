'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { safeNext } from '../../lib/redirect';

const TITLES = { in: 'Log in', up: 'Create your account', forgot: 'Reset your password' };
const EMAIL_RE = /^\S+@\S+\.\S+$/;

// Supabase error messages are fine to show, except the ones that reveal whether an account exists.
function friendly(error) {
  const m = error?.message || 'Something went wrong. Please try again.';
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first. Use "Resend confirmation email" below.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
  return m;
}

export default function Login() {
  const { user } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState('in');
  const [next, setNext] = useState('/feed/learn');
  const [err, setErr] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [lastEmail, setLastEmail] = useState('');

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setNext(safeNext(p.get('next')));
    if (p.get('mode') === 'up') setMode('up');
  }, []);
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  const switchMode = (m) => { setMode(m); setErr(''); setInfo(''); setShow(false); };
  const redirectTo = (path) => location.origin + path;

  async function submit(e) {
    e.preventDefault(); setErr(''); setInfo('');
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid email address.');
    setLastEmail(email);

    if (mode === 'forgot') {
      setBusy(true);
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo('/reset') });
      setBusy(false);
      // Same message whether or not the account exists, so the form cannot be used to discover accounts.
      if (error && /rate limit|too many/i.test(error.message)) return setErr(friendly(error));
      return setInfo('If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.');
    }

    const password = String(f.get('password') || '');
    if (password.length < 8) return setErr('Password must be at least 8 characters.');
    if (password.length > 72) return setErr('Password must be at most 72 characters.');
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) setErr(friendly(error));
        return;
      }
      const username = String(f.get('username') || '').trim().toLowerCase();
      const name = String(f.get('name') || '').trim();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return setErr('Username: 3 to 20 lowercase letters, numbers or _.');
      if (name.length < 2 || name.length > 40) return setErr('Please enter your name (2 to 40 characters).');
      if (password !== f.get('password2')) return setErr('The two passwords do not match.');
      if (!f.get('terms')) return setErr('Please accept the community rules and terms to continue.');
      const { data: taken } = await supabase.from('profiles').select('id').eq('username', username).maybeSingle();
      if (taken) return setErr('That username is taken.');
      const { data, error } = await supabase.auth.signUp({
        email, password, options: { data: { username, name }, emailRedirectTo: redirectTo('/login') },
      });
      if (error) setErr(/database error/i.test(error.message) ? 'That username was just taken. Please pick another.' : friendly(error));
      else if (!data.session) { setInfo('Account created. Check your email to confirm it, then log in.'); setMode('in'); }
    } finally { setBusy(false); }
  }

  async function resend() {
    setErr(''); setInfo('');
    if (!EMAIL_RE.test(lastEmail)) return setErr('Type your email above and try to log in first.');
    setBusy(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: lastEmail, options: { emailRedirectTo: redirectTo('/login') } });
    setBusy(false);
    if (error && /rate limit|too many/i.test(error.message)) return setErr(friendly(error));
    setInfo('If that account still needs confirming, a new confirmation email has been sent.');
  }

  async function google() {
    setErr('');
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo(next) } });
    if (error) setErr(friendly(error));
  }

  return (
    <div className="auth">
      <h1>🌿 HumindHub</h1>
      <div className="box">
        <h2>{TITLES[mode]}</h2>
        {mode === 'forgot' && <p className="small">Enter the email you signed up with and we will send you a link to choose a new password.</p>}
        <form onSubmit={submit} noValidate key={mode}>
          {mode === 'up' && <>
            <input name="name" placeholder="Full name" maxLength={40} autoComplete="name" required />
            <input name="username" placeholder="Username (letters, numbers, _)" maxLength={20} autoCapitalize="none" autoComplete="username" required />
          </>}
          <input name="email" type="email" placeholder="Email" autoComplete="email" autoCapitalize="none" required />
          {mode !== 'forgot' && <>
            <div style={{ position: 'relative' }}>
              <input name="password" type={show ? 'text' : 'password'} placeholder="Password (8+ characters)" maxLength={72}
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required style={{ paddingRight: 64 }} />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}
                style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', padding: '2px 8px', fontSize: 12 }}>
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
            {mode === 'up' && <>
              <input name="password2" type={show ? 'text' : 'password'} placeholder="Repeat password" maxLength={72} autoComplete="new-password" required />
              <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start', margin: '6px 0' }}>
                <input name="terms" type="checkbox" style={{ width: 'auto', margin: '2px 0 0' }} />
                <span>I agree to the community rules and the <a href="/about" target="_blank">privacy policy and terms</a>.</span>
              </label>
            </>}
          </>}
          {err && <div className="err" role="alert">{err}</div>}
          {info && <div className="small" role="status">{info}</div>}
          <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 8 }}>
            {busy ? 'Please wait…' : mode === 'in' ? 'Log in' : mode === 'up' ? 'Sign up' : 'Send reset link'}
          </button>
        </form>
        {mode !== 'forgot' && <button onClick={google} disabled={busy} style={{ width: '100%', marginTop: 8 }}>Continue with Google</button>}
        <p className="small" style={{ textAlign: 'center' }}>
          {mode === 'in' && <>
            <a href="#" onClick={(e) => { e.preventDefault(); switchMode('forgot'); }}>Forgot password?</a>
            {' · '}<a href="#" onClick={(e) => { e.preventDefault(); resend(); }}>Resend confirmation email</a><br />
            New here? <a href="#" onClick={(e) => { e.preventDefault(); switchMode('up'); }}>Create an account</a>
          </>}
          {mode !== 'in' && <>Back to <a href="#" onClick={(e) => { e.preventDefault(); switchMode('in'); }}>Log in</a></>}
        </p>
      </div>
    </div>
  );
}
