'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { safeNext } from '../../../lib/forms';

// Landing page for email verification, password recovery and OAuth. supabase-js exchanges the
// one-time ?code= (PKCE) during initialisation; we wait for that, then continue.
function Callback() {
  const router = useRouter();
  const params = useSearchParams();
  const [err, setErr] = useState('');
  useEffect(() => {
    const next = safeNext(params.get('next'), '/');
    const hash = new URLSearchParams(typeof location !== 'undefined' ? location.hash.slice(1) : '');
    const desc = params.get('error_description') || hash.get('error_description');
    if (desc) { setErr(desc); return; }
    let done = false;
    const go = (session) => { if (!done && session) { done = true; router.replace(next); } };
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) go(data.session);
      else setTimeout(() => supabase.auth.getSession().then(({ data: d }) => {
        if (d.session) go(d.session);
        else setErr('This link was opened in a different browser or has expired. If you were verifying your email, it is now verified — please log in.');
      }), 1200);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => go(s));
    return () => sub.subscription.unsubscribe();
  }, [params, router]);
  return (
    <div className="auth">
      <div className="box">
        {err ? <><p className="err" role="alert">{err}</p><Link href="/login" className="btn pri">Go to log in</Link></> : <p aria-busy="true">Signing you in…</p>}
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Callback /></Suspense>; }
