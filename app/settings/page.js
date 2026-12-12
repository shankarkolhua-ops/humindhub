'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase, uploadMedia } from '../../lib/supabase';
import { useAuth, canWrite, awaitingApproval, ROLES } from '../../lib/auth';
import { USERNAME_RE, EMAIL_RE, useUsernameCheck, passwordProblems, friendlyAuthError } from '../../lib/forms';
import { ago, fmtDate } from '../../lib/config';
import Avatar from '../../components/Avatar';

const TABS = [['profile', 'Profile & privacy'], ['security', 'Security'], ['data', 'Your data'], ['moderation', 'Moderation & appeals'], ['account', 'Account']];

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'profile';
  const { profile } = useAuth();
  if (!profile) return <div className="loading">Loading…</div>;
  return (
    <>
      <h1>Settings</h1>
      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => router.replace('/settings?tab=' + k)}>{l}</button>)}
      </div>
      {tab === 'profile' && <ProfileTab />}
      {tab === 'security' && <SecurityTab />}
      {tab === 'data' && <DataTab />}
      {tab === 'moderation' && <ModerationTab />}
      {tab === 'account' && <AccountTab />}
    </>
  );
}
export default function Page() { return <Suspense><Settings /></Suspense>; }

function ProfileTab() {
  const { user, profile, refresh } = useAuth();
  const [username, setUsername] = useState(profile.username);
  const check = useUsernameCheck(username, profile.username);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setErr(''); setMsg('');
    const f = new FormData(e.currentTarget);
    const upd = { username: username.trim().toLowerCase(), name: String(f.get('name')).trim(), bio: String(f.get('bio')).trim(), visibility: f.get('visibility') };
    if (!USERNAME_RE.test(upd.username)) return setErr('Username: 3–20 lowercase letters, numbers or _.');
    if (check.status === 'bad') return setErr(check.msg);
    setBusy(true);
    try {
      const file = f.get('avatar');
      if (file && file.size) {
        if (!file.type.startsWith('image/')) throw new Error('Profile photo must be an image.');
        upd.avatar_url = (await uploadMedia(user.id, file, 'avatar', 5)).url;
      }
      const { error } = await supabase.from('profiles').update(upd).eq('id', user.id);
      if (error) throw new Error(error.code === '23505' ? 'That username is taken.' : error.message);
      await refresh(); setMsg('Saved.');
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <form className="box" onSubmit={save}>
      <div className="row"><Avatar p={profile} size={64} /><div><b>{profile.name}</b> <span className="tag vi">{ROLES[profile.role]?.label}</span>
        <div className="small">Member since {fmtDate(profile.created_at)}</div></div></div>
      <label htmlFor="name">Name</label><input id="name" name="name" defaultValue={profile.name} maxLength={40} required />
      <label htmlFor="username">Username</label>
      <input id="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} maxLength={20} autoCapitalize="none" />
      <div className={'field-hint' + (check.status === 'bad' ? ' err' : check.status === 'ok' ? ' ok-msg' : '')} aria-live="polite">{check.msg}</div>
      <label htmlFor="bio">Bio</label><textarea id="bio" name="bio" defaultValue={profile.bio} maxLength={200} rows={3} />
      <label htmlFor="avatar">Profile photo</label><input id="avatar" name="avatar" type="file" accept="image/png,image/jpeg,image/webp,image/gif"
        disabled={!canWrite(profile)} aria-describedby={canWrite(profile) ? undefined : 'avatar-hint'} />
      {!canWrite(profile) && <div id="avatar-hint" className="field-hint">{awaitingApproval(profile) ? 'You can add a photo once your account is approved.' : 'You can’t upload a photo while your account is read-only.'}</div>}
      <label htmlFor="visibility">Who can see my profile</label>
      <select id="visibility" name="visibility" defaultValue={profile.visibility}>
        <option value="public">Public — anyone can view it, even without an account</option>
        <option value="members">Members only — approved HumindHub members</option>
      </select>
      <p className="field-hint">Your posts, comments and published stories can be read by anyone. With members only, people who aren’t approved members (visitors and accounts still waiting for approval) see them without your name or photo. Your email, last-active time and sessions are never shown to other members.</p>
      {err && <div className="err" role="alert">{err}</div>}{msg && <div className="ok-msg" role="status">{msg}</div>}
      <button className="pri" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
    </form>
  );
}

function SecurityTab() {
  const { user, aal, refresh } = useAuth();
  return (
    <>
      <EmailBox user={user} />
      <PasswordBox />
      <MfaBox aal={aal} refresh={refresh} />
      <SessionsBox />
    </>
  );
}

function EmailBox({ user }) {
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr(''); setMsg('');
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid email address.');
    const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${location.origin}/auth/callback?next=/settings?tab=security` });
    if (error) setErr(friendlyAuthError(error)); else setMsg('Confirm the change from the links sent to both your old and new addresses.');
  }
  return (
    <form className="box" onSubmit={submit}>
      <h3>Email</h3>
      <p className="small">Current: <b>{user.email}</b> {user.email_confirmed_at ? <span className="tag">verified</span> : <span className="tag warn">unverified</span>}</p>
      <label htmlFor="email">New email</label><input id="email" name="email" type="email" autoComplete="email" />
      {err && <div className="err" role="alert">{err}</div>}{msg && <div className="ok-msg" role="status">{msg}</div>}
      <button>Change email</button>
    </form>
  );
}

function PasswordBox() {
  const [needNonce, setNeedNonce] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr(''); setMsg('');
    const form = e.currentTarget; const f = new FormData(form);
    const pw = String(f.get('password')); const nonce = String(f.get('nonce') || '').trim();
    const probs = passwordProblems(pw);
    if (probs.length) return setErr('Password needs ' + probs.join(', ') + '.');
    if (pw !== f.get('confirm')) return setErr('Passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser(nonce ? { password: pw, nonce } : { password: pw });
    if (error && /reauthenticat/i.test(error.message) && !needNonce) {
      await supabase.auth.reauthenticate();
      setNeedNonce(true); setBusy(false);
      return setMsg('For your security we emailed you a confirmation code. Enter it below and submit again.');
    }
    setBusy(false);
    if (error) return setErr(friendlyAuthError(error));
    await supabase.auth.signOut({ scope: 'others' });
    form.reset(); setNeedNonce(false); setMsg('Password updated. Your other devices were signed out.');
  }
  return (
    <form className="box" onSubmit={submit}>
      <h3>Password</h3>
      <label htmlFor="np">New password</label><input id="np" name="password" type="password" autoComplete="new-password" />
      <label htmlFor="cp">Confirm new password</label><input id="cp" name="confirm" type="password" autoComplete="new-password" />
      {needNonce && <><label htmlFor="nonce">Confirmation code from email</label><input id="nonce" name="nonce" inputMode="numeric" autoComplete="one-time-code" /></>}
      {err && <div className="err" role="alert">{err}</div>}{msg && <div className="ok-msg" role="status">{msg}</div>}
      <button disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
    </form>
  );
}

function MfaBox({ aal, refresh }) {
  const [factors, setFactors] = useState(null);
  const [enroll, setEnroll] = useState(null); const [code, setCode] = useState(''); const [name, setName] = useState('Authenticator app');
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    setFactors((data?.all || []).filter((f) => f.factor_type === 'totp'));
  }, []);
  useEffect(() => { load(); }, [load]);
  const verified = (factors || []).filter((f) => f.status === 'verified');

  async function start() {
    setErr(''); setMsg('');
    for (const f of (factors || []).filter((x) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
    const fname = (name.trim() || 'Authenticator app').slice(0, 40) + (verified.some((f) => f.friendly_name === name.trim()) ? ` ${verified.length + 1}` : '');
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: fname });
    if (error) return setErr(error.message);
    setEnroll(data); setCode('');
  }
  async function confirm(e) {
    e.preventDefault(); setErr('');
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code.');
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) return setErr('Invalid code. Make sure your device clock is correct.');
    setEnroll(null); setMsg('Two-factor authentication is on.'); await load(); await refresh();
  }
  async function remove(f) {
    if (!confirm_(`Remove "${f.friendly_name || 'Authenticator'}"? ${verified.length === 1 ? 'This turns off two-factor authentication.' : ''}`)) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) return setErr(/aal2/i.test(error.message) ? 'Verify with a 2FA code first (log out and in again).' : error.message);
    await supabase.auth.refreshSession(); await load(); await refresh();
  }
  return (
    <div className="box">
      <h3>Two-factor authentication (2FA)</h3>
      <p className="small">Protects your account with a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password, etc.). Required for staff tools.</p>
      {factors === null ? <p className="small">Loading…</p> : verified.length ? (
        <>
          <p><span className="tag">On</span> This session is {aal?.current === 'aal2' ? 'verified with 2FA' : 'not yet verified with 2FA'}.</p>
          {verified.map((f) => <div className="row between li" key={f.id} style={{ cursor: 'default' }}><span>{f.friendly_name || 'Authenticator'} <span className="small">added {fmtDate(f.created_at)}</span></span><button className="dg" onClick={() => remove(f)}>Remove</button></div>)}
          <p className="small">Tip: add a second authenticator (e.g. on another device) as a backup in case you lose your phone.</p>
        </>
      ) : <p><span className="tag warn">Off</span></p>}
      {!enroll ? (
        <div className="row" style={{ marginTop: 8 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Authenticator name" style={{ maxWidth: 240 }} />
          <button className="pri" onClick={start} disabled={verified.length > 0 && aal?.current !== 'aal2'}>{verified.length ? 'Add another authenticator' : 'Turn on 2FA'}</button>
        </div>
      ) : (
        <form onSubmit={confirm} className="stack">
          <p>1. Scan this QR code with your authenticator app, or enter the key manually.</p>
          {/* QR is an SVG data URI generated by the auth server for this enrolment only. */}
          <img src={enroll.totp.qr_code} alt="QR code for authenticator app" width={180} height={180} style={{ background: '#fff', borderRadius: 10, padding: 8 }} />
          <p className="small">Key: <code data-testid="totp-secret" style={{ userSelect: 'all' }}>{enroll.totp.secret}</code></p>
          <label htmlFor="totp">2. Enter the 6-digit code it shows</label>
          <input id="totp" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" style={{ maxWidth: 200 }} />
          <div className="row"><button className="pri">Verify and turn on</button><button type="button" className="ghost" onClick={() => { supabase.auth.mfa.unenroll({ factorId: enroll.id }); setEnroll(null); }}>Cancel</button></div>
        </form>
      )}
      {err && <div className="err" role="alert">{err}</div>}{msg && <div className="ok-msg" role="status">{msg}</div>}
    </div>
  );
}
const confirm_ = (m) => typeof window !== 'undefined' && window.confirm(m);

function describeUA(ua) {
  if (!ua) return 'Unknown device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${b}${o ? ' on ' + o : ''}`;
}

function SessionsBox() {
  const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_sessions');
    if (error) setErr(error.message); else setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const revoke = async (id) => { const { error } = await supabase.rpc('revoke_session', { p_session: id }); if (error) setErr(error.message); load(); };
  const others = async () => { const { error } = await supabase.auth.signOut({ scope: 'others' }); if (error) setErr(error.message); load(); };
  return (
    <div className="box">
      <div className="row between"><h3>Active sessions</h3>{rows && rows.length > 1 && <button onClick={others}>Sign out all other devices</button>}</div>
      <p className="small">Revoked devices are signed out within an hour at most (when their current access token expires).</p>
      {err && <div className="err">{err}</div>}
      {rows === null ? <p className="small">Loading…</p> : rows.map((s) => (
        <div className="li" key={s.id} style={{ cursor: 'default' }}>
          <div style={{ flex: 1 }}>
            <b>{describeUA(s.user_agent)}</b> {s.current && <span className="tag">This device</span>} {s.aal === 'aal2' && <span className="tag vi">2FA</span>}
            <div className="small">Signed in {ago(s.created_at)} · last active {ago(s.last_active)}{s.ip_hint ? ` · network ${s.ip_hint}` : ''}</div>
          </div>
          {!s.current && <button className="dg" onClick={() => revoke(s.id)}>Revoke</button>}
        </div>
      ))}
    </div>
  );
}

function DataTab() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  async function exportData() {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('export_my_data');
    setBusy(false);
    if (error) return setErr(error.message);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `humindhub-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function clearHistory() {
    if (!confirm_('Clear your reading history? This cannot be undone.')) return;
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('reading_history').delete().eq('user_id', user.id);
    if (error) setErr(error.message); else setMsg('Reading history cleared.');
  }
  return (
    <>
      <div className="box">
        <h3>Download your data</h3>
        <p className="small">A JSON file with your account details, profile, posts, comments, stories, messages you sent, follows, bookmarks, reading history, reports you filed and moderation decisions about you.</p>
        <button className="pri" onClick={exportData} disabled={busy}>{busy ? 'Preparing…' : 'Download my data'}</button>
      </div>
      <div className="box">
        <h3>Reading history</h3>
        <p className="small">Used only for your history page and recommendations. Never shown to authors or other members.</p>
        <button onClick={clearHistory}>Clear reading history</button>
      </div>
      {err && <div className="err">{err}</div>}{msg && <div className="ok-msg">{msg}</div>}
    </>
  );
}

const ACTION_LABEL = { 'content.hidden': 'Content removed', 'story.removed': 'Story removed', 'user.suspended': 'Account suspended', 'user.banned': 'Account banned' };
function ModerationTab() {
  const [rows, setRows] = useState(null); const [open, setOpen] = useState(null); const [text, setText] = useState('');
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const load = useCallback(async () => { const { data, error } = await supabase.rpc('my_moderation_actions'); if (error) setErr(error.message); setRows(data || []); }, []);
  useEffect(() => { load(); }, [load]);
  async function appeal(id) {
    setErr('');
    if (text.trim().length < 10) return setErr('Explain your appeal in at least 10 characters.');
    const { error } = await supabase.rpc('submit_appeal', { p_audit_id: id, p_message: text.trim() });
    if (error) return setErr(error.message);
    setOpen(null); setText(''); setMsg('Appeal submitted. A different staff member will review it.'); load();
  }
  return (
    <div className="box">
      <h3>Moderation decisions about you</h3>
      <p className="small">You can appeal within 60 days. Appeals are reviewed by a staff member other than the one who made the decision. See our <a href="/guidelines">guidelines</a>.</p>
      {msg && <div className="ok-msg">{msg}</div>}
      {rows === null ? <p className="small">Loading…</p> : !rows.length ? <p className="empty">No moderation actions on your account.</p> : rows.map((r) => (
        <div className="card" key={r.id}>
          <div className="row between"><b>{ACTION_LABEL[r.action] || r.action}</b><span className="small">{ago(r.created_at)}</span></div>
          <p className="small">Reason: {r.reason}</p>
          {r.appeal_status ? <span className={'tag' + (r.appeal_status === 'overturned' ? '' : r.appeal_status === 'upheld' ? ' dg' : ' warn')}>Appeal {r.appeal_status}</span>
            : open === r.id ? (
              <div><textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Why should this decision be reversed?" aria-label="Appeal message" />
                {err && <div className="err">{err}</div>}
                <div className="row"><button className="pri" onClick={() => appeal(r.id)}>Submit appeal</button><button className="ghost" onClick={() => setOpen(null)}>Cancel</button></div></div>
            ) : <button onClick={() => { setOpen(r.id); setErr(''); }}>Appeal</button>}
        </div>
      ))}
    </div>
  );
}

function AccountTab() {
  const { user, profile, refresh, signOut } = useAuth();
  const [err, setErr] = useState(''); const [confirmText, setConfirmText] = useState(''); const [busy, setBusy] = useState(false);
  async function deactivate() {
    if (!confirm_('Deactivate your account? Your profile will be hidden until you log in and reactivate it.')) return;
    const { error } = await supabase.rpc('deactivate_my_account');
    if (error) return setErr(error.message);
    await signOut('/', 'global');
  }
  async function del() {
    setErr('');
    if (confirmText !== 'DELETE') return setErr('Type DELETE to confirm.');
    setBusy(true);
    try {
      // Remove the user's uploaded files first (storage enforces that only the owner can delete them).
      for (const folder of ['', 'files', 'avatar', 'stories']) {
        const prefix = folder ? `${user.id}/${folder}` : user.id;
        const { data } = await supabase.storage.from('media').list(prefix, { limit: 1000 });
        const paths = (data || []).filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
        if (paths.length) await supabase.storage.from('media').remove(paths);
      }
      // ...and files the user sent in conversations (private chat bucket, <conversation>/<user>/<file>).
      const { data: convs } = await supabase.from('members').select('conversation_id').eq('user_id', user.id);
      for (const c of convs || []) {
        const prefix = `${c.conversation_id}/${user.id}`;
        const { data } = await supabase.storage.from('chat').list(prefix, { limit: 1000 });
        const paths = (data || []).filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
        if (paths.length) await supabase.storage.from('chat').remove(paths);
      }
      const { error } = await supabase.rpc('delete_my_account', { p_confirm: 'DELETE' });
      if (error) throw error;
      await signOut('/?deleted=1');
    } catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <>
      {profile.status === 'active' && (
        <div className="box">
          <h3>Deactivate account</h3>
          <p className="small">Hides your profile from everyone. Your content stays. Log in again any time to reactivate.</p>
          <button onClick={deactivate}>Deactivate</button>
        </div>
      )}
      {profile.status === 'deactivated' && <div className="box"><p>Your account is deactivated.</p><button className="pri" onClick={async () => { await supabase.rpc('reactivate_my_account'); refresh(); }}>Reactivate</button></div>}
      <div className="box" style={{ borderColor: 'color-mix(in srgb, var(--dg) 40%, transparent)' }}>
        <h3>Delete account permanently</h3>
        <p className="small">Deletes your account, profile, posts, comments, stories, messages you sent, uploads, follows, bookmarks and history. This cannot be undone. Download your data first if you want a copy. Moderation records keep no personal details.</p>
        <label htmlFor="del">Type DELETE to confirm</label>
        <input id="del" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" style={{ maxWidth: 220 }} />
        <div><button className="dg" onClick={del} disabled={busy || confirmText !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete my account'}</button></div>
      </div>
      {err && <div className="err" role="alert">{err}</div>}
    </>
  );
}
