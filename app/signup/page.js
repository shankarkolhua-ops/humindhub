'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase, googleEnabled } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { EMAIL_RE, USERNAME_RE, safeNext, passwordProblems, passwordStrength, useUsernameCheck, friendlyAuthError } from '../../lib/forms';

const STRENGTH = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'];

function SignupForm() {
  const { user } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'), '/');
  const [username, setUsername] = useState(''); const [pw, setPw] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const check = useUsernameCheck(username);
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  async function submit(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    const name = String(f.get('name')).trim(), email = String(f.get('email')).trim(), u = username.trim().toLowerCase();
    if (name.length < 2) return setErr('Please enter your name.');
    if (!USERNAME_RE.test(u)) return setErr('Username: 3–20 lowercase letters, numbers or _.');
    if (check.status === 'bad') return setErr(check.msg);
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid email address.');
    const probs = passwordProblems(pw);
    if (probs.length) return setErr('Password needs ' + probs.join(', ') + '.');
    if (pw !== f.get('confirm')) return setErr('Passwords do not match.');
    if (!f.get('agree')) return setErr('Please accept the Terms and Community Guidelines.');
    setBusy(true);
    const { data: ok } = await supabase.rpc('username_available', { u });
    if (ok === false) { setBusy(false); return setErr('That username was just taken. Try another.'); }
    const { data, error } = await supabase.auth.signUp({
      email, password: pw,
      options: { data: { username: u, name }, emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (error) return setErr(friendlyAuthError(error));
    if (!data.session) router.push('/verify-email?email=' + encodeURIComponent(email) + '&sent=1');
  }
  const google = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback?next=/onboarding` } });
  const st = passwordStrength(pw);

  return (
    <div className="auth">
      <h1>Join HumindHub</h1>
      <p className="muted">Learn together. Share knowledge. Improve society.</p>
      <div className="box">
        <form onSubmit={submit} noValidate>
          <label htmlFor="name">Full name</label>
          <input id="name" name="name" maxLength={40} autoComplete="name" required />
          <label htmlFor="username">Username</label>
          <input id="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} maxLength={20}
            autoCapitalize="none" autoComplete="username" required aria-describedby="u-hint" />
          <div id="u-hint" className={'field-hint' + (check.status === 'bad' ? ' err' : check.status === 'ok' ? ' ok-msg' : '')} aria-live="polite">{check.msg || 'Your public handle, e.g. @maya_reads'}</div>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required aria-describedby="pw-hint" />
          <div id="pw-hint" className="field-hint">{pw ? `Strength: ${STRENGTH[st]}` : '8+ characters with letters and numbers'}</div>
          <label htmlFor="confirm">Confirm password</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
          <label className="inline" style={{ marginTop: 12 }}><input type="checkbox" name="agree" /> <span className="small">I agree to the <Link href="/terms" target="_blank">Terms</Link>, <Link href="/privacy" target="_blank">Privacy Policy</Link> and <Link href="/guidelines" target="_blank">Community Guidelines</Link>.</span></label>
          {err && <div className="err" role="alert">{err}</div>}
          <p className="small muted" id="approval-note">The HumindHub team checks every new account before it can post, reply or message. You can read everything while you wait.</p>
          <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 4 }} aria-describedby="approval-note">{busy ? 'Creating account…' : 'Create account'}</button>
        </form>
        {googleEnabled && <button onClick={google} style={{ width: '100%', marginTop: 10 }}>Continue with Google</button>}
        <p className="small" style={{ textAlign: 'center' }}>Already have an account? <Link href="/login">Log in</Link></p>
      </div>
    </div>
  );
}
export default function Signup() { return <Suspense><SignupForm /></Suspense>; }
