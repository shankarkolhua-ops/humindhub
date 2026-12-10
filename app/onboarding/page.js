'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, uploadMedia } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { USERNAME_RE, useUsernameCheck } from '../../lib/forms';
import Avatar from '../../components/Avatar';

export default function Onboarding() {
  const { user, profile, loading, refresh } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const check = useUsernameCheck(username, profile?.username);
  useEffect(() => { if (!loading && !user) router.replace('/login'); }, [loading, user, router]);
  useEffect(() => { if (profile) setUsername(profile.username); }, [profile]);
  if (!profile) return <div className="loading">Loading…</div>;

  async function save(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    const upd = { username: username.trim().toLowerCase(), name: String(f.get('name')).trim(), bio: String(f.get('bio')).trim(),
      visibility: f.get('visibility'), onboarded: true };
    if (!USERNAME_RE.test(upd.username)) return setErr('Username: 3–20 lowercase letters, numbers or _.');
    if (check.status === 'bad') return setErr(check.msg);
    if (upd.name.length < 1) return setErr('Enter your name.');
    setBusy(true);
    try {
      const file = f.get('avatar');
      if (file && file.size) {
        if (!file.type.startsWith('image/')) throw new Error('Profile photo must be an image.');
        upd.avatar_url = (await uploadMedia(user.id, file, 'avatar', 5)).url;
      }
      const { error } = await supabase.from('profiles').update(upd).eq('id', user.id);
      if (error) throw new Error(error.code === '23505' ? 'That username is taken.' : error.message);
      await refresh(); router.replace('/');
    } catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <div className="auth">
      <h1>Set up your profile</h1>
      <div className="box">
        <div className="row"><Avatar p={profile} size={56} /><div><b>{profile.name}</b><div className="small">This is how others will see you.</div></div></div>
        <form onSubmit={save}>
          <label htmlFor="username">Username</label>
          <input id="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} maxLength={20} autoCapitalize="none" />
          <div className={'field-hint' + (check.status === 'bad' ? ' err' : check.status === 'ok' ? ' ok-msg' : '')} aria-live="polite">{check.msg}</div>
          <label htmlFor="name">Name</label>
          <input id="name" name="name" defaultValue={profile.name} maxLength={40} required />
          <label htmlFor="bio">About you</label>
          <textarea id="bio" name="bio" defaultValue={profile.bio} maxLength={200} rows={3} placeholder="What you study, teach or care about" />
          <label htmlFor="avatar">Profile photo (optional)</label>
          <input id="avatar" name="avatar" type="file" accept="image/png,image/jpeg,image/webp,image/gif" />
          <label htmlFor="visibility">Profile visibility</label>
          <select id="visibility" name="visibility" defaultValue={profile.visibility}>
            <option value="public">Public — anyone can see my profile</option>
            <option value="members">Members only — signed-in members can see my profile</option>
          </select>
          {err && <div className="err" role="alert">{err}</div>}
          <button className="pri" disabled={busy} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Saving…' : 'Continue'}</button>
        </form>
      </div>
    </div>
  );
}
