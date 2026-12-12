'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { EMAIL_RE, friendlyAuthError } from '../../lib/forms';

function Verify() {
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get('email') || '');
  const [msg, setMsg] = useState(params.get('sent') ? 'We sent a verification link.' : ''); const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function resend() {
    setErr(''); setMsg('');
    if (!EMAIL_RE.test(email)) return setErr('Enter the email you signed up with.');
    setBusy(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
    setBusy(false);
    if (error) setErr(friendlyAuthError(error)); else setMsg('If that address has an unverified account, a new link is on its way.');
  }
  return (
    <div className="auth">
      <h1>Check your email</h1>
      <div className="box">
        <p>Open the link we emailed to verify your address, then log in. The link expires in 1 hour.</p>
        <p className="small muted">Then the HumindHub team checks your account. You can read everything meanwhile, and you’ll get a notification when you’re approved.</p>
        {msg && <p className="ok-msg" role="status">{msg}</p>}
        <label htmlFor="email">Email</label>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {err && <div className="err" role="alert">{err}</div>}
        <button onClick={resend} disabled={busy} style={{ width: '100%', marginTop: 10 }}>{busy ? 'Sending…' : 'Resend verification email'}</button>
        <p className="small" style={{ textAlign: 'center' }}><Link href="/login">Back to log in</Link></p>
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Verify /></Suspense>; }
