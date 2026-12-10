'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { safeNext } from '../../lib/forms';

function Mfa() {
  const { user, aal, loading, refresh } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'), '/');
  const [factors, setFactors] = useState([]); const [fid, setFid] = useState('');
  const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace('/login'); return; }
    if (aal && aal.current === 'aal2') { router.replace(next); return; }
    supabase.auth.mfa.listFactors().then(({ data }) => {
      const f = (data?.totp || []).filter((x) => x.status === 'verified');
      setFactors(f); setFid(f[0]?.id || '');
    });
  }, [loading, user, aal, next, router]);
  async function verify(e) {
    e.preventDefault(); setErr('');
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code from your authenticator app.');
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: fid, code });
    setBusy(false);
    if (error) { setErr(/invalid/i.test(error.message) ? 'That code is not valid. Check the time on your device and try again.' : error.message); setCode(''); return; }
    await refresh(); router.replace(next);
  }
  const out = async () => { await supabase.auth.signOut(); router.replace('/login'); };
  return (
    <div className="auth">
      <h1>Two-factor verification</h1>
      <div className="box">
        <p>Enter the 6-digit code from your authenticator app.</p>
        <form onSubmit={verify}>
          {factors.length > 1 && (
            <><label htmlFor="factor">Authenticator</label>
              <select id="factor" value={fid} onChange={(e) => setFid(e.target.value)}>
                {factors.map((f) => <option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator'}</option>)}</select></>
          )}
          <label htmlFor="code">Code</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus style={{ letterSpacing: '.4em', fontSize: '1.3rem', textAlign: 'center' }} />
          {err && <div className="err" role="alert">{err}</div>}
          <button className="pri" disabled={busy || !fid} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Verifying…' : 'Verify'}</button>
        </form>
        <p className="small">Lost your device? Use another enrolled authenticator, or contact support from the Help page to recover your account.</p>
        <button className="ghost" onClick={out}>Sign out</button>
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Mfa /></Suspense>; }
