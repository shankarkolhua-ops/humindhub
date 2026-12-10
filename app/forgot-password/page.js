'use client';
import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { EMAIL_RE, friendlyAuthError } from '../../lib/forms';

export default function Forgot() {
  const [sent, setSent] = useState(false); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr('');
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid email address.');
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/callback?next=/reset-password` });
    setBusy(false);
    // Same message whether or not the account exists (no account enumeration).
    if (error && !/not found/i.test(error.message)) setErr(friendlyAuthError(error)); else setSent(true);
  }
  return (
    <div className="auth">
      <h1>Reset your password</h1>
      <div className="box">
        {sent ? <p role="status">If an account exists for that email, a reset link is on its way. It expires in 1 hour.</p> : (
          <form onSubmit={submit} noValidate>
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required />
            {err && <div className="err" role="alert">{err}</div>}
            <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </form>
        )}
        <p className="small" style={{ textAlign: 'center' }}><Link href="/login">Back to log in</Link></p>
      </div>
    </div>
  );
}
