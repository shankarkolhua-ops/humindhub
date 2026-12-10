'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';

export default function Login() {
  const { user } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState('in');
  const [err, setErr] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (user) router.replace('/feed/learn'); }, [user, router]);

  async function submit(e) {
    e.preventDefault(); setErr(''); setInfo('');
    const f = new FormData(e.currentTarget);
    const email = f.get('email').trim(), password = f.get('password');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a valid email address.');
    if (password.length < 8) return setErr('Password must be at least 8 characters.');
    setBusy(true);
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setErr(error.message);
    } else {
      const username = f.get('username').trim().toLowerCase(), name = f.get('name').trim();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) { setBusy(false); return setErr('Username: 3 to 20 letters, numbers or _.'); }
      if (name.length < 2) { setBusy(false); return setErr('Please enter your name.'); }
      const { data: taken } = await supabase.from('profiles').select('id').eq('username', username).maybeSingle();
      if (taken) { setBusy(false); return setErr('That username is taken.'); }
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { username, name } } });
      if (error) setErr(error.message);
      else if (!data.session) setInfo('Account created. Check your email to confirm it, then log in.');
    }
    setBusy(false);
  }
  const google = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/feed/learn' } });

  return (
    <div className="auth">
      <h1>🌿 HumindHub</h1>
      <div className="box">
        <h2>{mode === 'in' ? 'Log in' : 'Create your account'}</h2>
        <form onSubmit={submit}>
          {mode === 'up' && <><input name="name" placeholder="Full name" maxLength={40} required /><input name="username" placeholder="Username (letters, numbers, _)" maxLength={20} autoCapitalize="none" required /></>}
          <input name="email" type="email" placeholder="Email" autoComplete="email" required />
          <input name="password" type="password" placeholder="Password (8+ characters)" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required />
          {err && <div className="err">{err}</div>}{info && <div className="small">{info}</div>}
          <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 8 }}>{busy ? 'Please wait…' : mode === 'in' ? 'Log in' : 'Sign up'}</button>
        </form>
        <button onClick={google} style={{ width: '100%', marginTop: 8 }}>Continue with Google</button>
        <p className="small" style={{ textAlign: 'center' }}>
          {mode === 'in' ? 'New here? ' : 'Already have an account? '}
          <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === 'in' ? 'up' : 'in'); setErr(''); setInfo(''); }}>{mode === 'in' ? 'Create an account' : 'Log in'}</a>
        </p>
      </div>
    </div>
  );
}
