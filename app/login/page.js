'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase, googleEnabled } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { EMAIL_RE, safeNext, friendlyAuthError } from '../../lib/forms';

function LoginForm() {
  const { user, aal } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'), '/');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [unverified, setUnverified] = useState('');
  useEffect(() => {
    if (!user) return;
    if (aal && aal.next === 'aal2' && aal.current === 'aal1') router.replace('/mfa?next=' + encodeURIComponent(next));
    else if (aal) router.replace(next);
  }, [user, aal, next, router]);

  async function submit(e) {
    e.preventDefault(); setErr(''); setUnverified('');
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')).trim(), password = String(f.get('password'));
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid email address.');
    if (!password) return setErr('Enter your password.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      if (/email not confirmed/i.test(error.message)) setUnverified(email);
      setErr(friendlyAuthError(error));
    }
  }
  const google = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });

  return (
    <div className="auth">
      <h1>Welcome back</h1>
      <p className="muted">Log in to learn, write and connect.</p>
      <div className="box">
        <form onSubmit={submit} noValidate>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <div className="row between" style={{ marginTop: 4 }}><span /><Link href="/forgot-password" className="small">Forgot password?</Link></div>
          {err && <div className="err" role="alert">{err}</div>}
          {unverified && <Link className="small" href={`/verify-email?email=${encodeURIComponent(unverified)}`}>Resend verification email</Link>}
          <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Logging in…' : 'Log in'}</button>
        </form>
        {googleEnabled && <button onClick={google} style={{ width: '100%', marginTop: 10 }}>Continue with Google</button>}
        <p className="small" style={{ textAlign: 'center' }}>New to HumindHub? <Link href={`/signup${next !== '/' ? '?next=' + encodeURIComponent(next) : ''}`}>Create an account</Link></p>
      </div>
    </div>
  );
}
export default function Login() { return <Suspense><LoginForm /></Suspense>; }
