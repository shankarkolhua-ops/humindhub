'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { passwordProblems, friendlyAuthError } from '../../lib/forms';

export default function Reset() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget); const pw = String(f.get('password'));
    const probs = passwordProblems(pw);
    if (probs.length) return setErr('Password needs ' + probs.join(', ') + '.');
    if (pw !== f.get('confirm')) return setErr('Passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(friendlyAuthError(error));
    await supabase.auth.signOut({ scope: 'others' });
    setDone(true); setTimeout(() => router.replace('/'), 1500);
  }
  if (loading) return <div className="loading">Loading…</div>;
  return (
    <div className="auth">
      <h1>Choose a new password</h1>
      <div className="box">
        {!user ? <p>This reset link is invalid or has expired. <Link href="/forgot-password">Request a new one</Link>.</p>
          : done ? <p className="ok-msg" role="status">Password updated. Other devices have been signed out.</p> : (
          <form onSubmit={submit} noValidate>
            <label htmlFor="password">New password</label>
            <input id="password" name="password" type="password" autoComplete="new-password" required />
            <label htmlFor="confirm">Confirm new password</label>
            <input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
            {err && <div className="err" role="alert">{err}</div>}
            <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Saving…' : 'Update password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
