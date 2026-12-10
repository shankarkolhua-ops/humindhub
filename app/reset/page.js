'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

// Landing page for the password-reset email link. Supabase signs the user in with a short-lived
// recovery session (PASSWORD_RECOVERY event); we then let them set a new password.
export default function Reset() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [checked, setChecked] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (session && event === 'SIGNED_IN')) setReady(true);
    });
    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.get('error_description')) setErr(hash.get('error_description').replace(/\+/g, ' '));
    // Give supabase-js a moment to read the token from the URL, then decide.
    const t = setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) setReady(true);
      setChecked(true);
    }, 800);
    return () => { clearTimeout(t); sub.subscription.unsubscribe(); };
  }, []);

  async function submit(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') || '');
    if (password.length < 8 || password.length > 72) return setErr('Password must be 8 to 72 characters.');
    if (password !== f.get('password2')) return setErr('The two passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setErr(error.message);
    setDone(true);
    setTimeout(() => router.replace('/feed/learn'), 1500);
  }

  return (
    <div className="auth">
      <h1>🌿 HumindHub</h1>
      <div className="box">
        <h2>Choose a new password</h2>
        {done ? <p className="small" role="status">Password updated. Taking you in…</p>
          : ready ? (
            <form onSubmit={submit} noValidate>
              <input name="password" type="password" placeholder="New password (8+ characters)" maxLength={72} autoComplete="new-password" required />
              <input name="password2" type="password" placeholder="Repeat new password" maxLength={72} autoComplete="new-password" required />
              {err && <div className="err" role="alert">{err}</div>}
              <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 8 }}>{busy ? 'Please wait…' : 'Save new password'}</button>
            </form>
          ) : checked ? (
            <>
              <p className="err" role="alert">{err || 'This reset link is invalid or has expired.'}</p>
              <p className="small"><Link href="/login">Request a new link</Link></p>
            </>
          ) : <p className="small">Checking your link…</p>}
      </div>
    </div>
  );
}
