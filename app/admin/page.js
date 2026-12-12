'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth, ROLES, isStaffRole } from '../../lib/auth';
import { ago, fmtDate, fmtNum, fmtBytes, REPORT_CATEGORIES } from '../../lib/config';
import { Kpi, ColumnChart } from '../../components/Chart';
import Globe from '../../components/Globe';
import Icon from '../../components/Icon';

// Control Centre. Every figure comes from a database function that checks the caller's permission
// and 2FA session. There is deliberately no screen that shows private message content.
const TABS = [
  ['overview', 'Overview', 'analytics.view', 'activity'], ['approvals', 'Join requests', 'users.approve', 'check'],
  ['users', 'Users', 'users.view', 'users'],
  ['reports', 'Reports', 'reports.review', 'flag'], ['appeals', 'Appeals', 'appeals.review', 'scroll'],
  ['content', 'Content', 'stories.feature', 'stories'], ['system', 'System', 'system.view', 'server'],
  ['audit', 'Audit log', 'moderation.history', 'shield'], ['tickets', 'Support', 'tickets.view', 'help'],
  ['privacy', 'Privacy requests', 'privacy.request', 'lock'],
];
const CAT = Object.fromEntries(REPORT_CATEGORIES);

function useRpc(fn, args, deps) {
  const [s, setS] = useState({ data: null, error: null, loading: true });
  const run = useCallback(async () => {
    setS((x) => ({ ...x, loading: true }));
    const { data, error } = await supabase.rpc(fn, args);
    setS({ data, error, loading: false });
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, [run]);
  return [s, run];
}
const askReason = (label) => { const r = prompt(label); return r && r.trim().length >= 5 ? r.trim() : (r !== null && alert('Please give a reason of at least 5 characters.'), null); };

function ControlCentre() {
  const { profile, aal, perms, loading } = useAuth();
  const params = useSearchParams(); const router = useRouter();
  // Join requests waiting (approvers only): shown on the tab and the overview.
  const [pendingN, setPendingN] = useState(0);
  const approver = aal?.current === 'aal2' && perms.includes('users.approve');
  const loadPending = useCallback(() => { if (approver) supabase.rpc('admin_pending_count').then(({ data }) => setPendingN(Number(data) || 0)); }, [approver]);
  useEffect(() => { loadPending(); }, [loadPending]);
  if (loading || !profile) return <div className="loading">Loading…</div>;
  if (!isStaffRole(profile.role)) return <div className="empty"><h2>Not available</h2><p>The Control Centre is for HumindHub staff.</p></div>;
  if (aal?.current !== 'aal2') {
    return (
      <div className="empty"><Icon name="lock" size={32} /><h2>Two-factor verification required</h2>
        <p>Staff tools only work in a session verified with 2FA. {aal?.next === 'aal2' ? 'Log out and log in again with your authenticator code.' : 'Turn on 2FA, then log in again.'}</p>
        <Link className="btn pri" href="/settings?tab=security">Security settings</Link></div>
    );
  }
  const tabs = TABS.filter(([, , p]) => perms.includes(p));
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  return (
    <>
      <div className="row between"><h1 style={{ marginBottom: 0 }}>Control <span className="gradient-text">Centre</span></h1>
        <span className="tag vi">{ROLES[profile.role].label} · 2FA verified</span></div>
      <div className="tabs" role="tablist">{tabs.map(([k, l, , ic]) => (
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => router.replace('/admin?tab=' + k)}><Icon name={ic} size={15} /> {l}{k === 'approvals' && pendingN > 0 && <span className="badge" aria-label={`${pendingN} waiting`}>{pendingN}</span>}</button>))}</div>
      {tab === 'overview' && <Overview pending={pendingN} />}
      {tab === 'approvals' && <JoinRequests onChange={loadPending} />}
      {tab === 'users' && <Users />}
      {tab === 'reports' && <Reports />}
      {tab === 'appeals' && <Appeals />}
      {tab === 'content' && <Content />}
      {tab === 'system' && <System />}
      {tab === 'audit' && <Audit />}
      {tab === 'tickets' && <Tickets />}
      {tab === 'privacy' && <Privacy />}
    </>
  );
}
export default function Page() { return <Suspense><ControlCentre /></Suspense>; }

function Err({ e }) { return e ? <div className="banner err" role="alert">{e.message || String(e)}</div> : null; }

// ------------------------------------------------------------------------------------------
function Overview({ pending = 0 }) {
  const [days, setDays] = useState(30);
  const [ov, reload] = useRpc('admin_overview', {}, []);
  const [gr] = useRpc('admin_growth', { p_days: days }, [days]);
  const [health, setHealth] = useState(null); const [catNames, setCatNames] = useState({});
  const ping = useCallback(() => fetch('/api/health', { cache: 'no-store' }).then((r) => r.json()).then(setHealth).catch(() => setHealth({ ok: false })), []);
  useEffect(() => { ping(); const t = setInterval(() => { ping(); reload(); }, 30000); return () => clearInterval(t); }, [ping, reload]);
  useEffect(() => { supabase.from('story_categories').select('slug,name').then(({ data }) => setCatNames(Object.fromEntries((data || []).map((c) => [c.slug, c.name])))); }, []);
  const o = ov.data; const g = gr.data || [];
  if (ov.error) return <Err e={ov.error} />;
  if (!o) return <p className="small">Loading…</p>;
  const u = o.users, c = o.content, q = o.queues;
  const series = (k) => g.map((r) => Number(r[k]));
  return (
    <div style={{ opacity: ov.loading ? 0.7 : 1, transition: 'opacity .2s' }}>
      <div className="cc-hero box">
        <div>
          <div className="small">Live · refreshed {new Date(o.generated_at).toLocaleTimeString()} · auto-refresh every 30s</div>
          <div className="row" style={{ gap: 28, margin: '8px 0' }}>
            <div><div style={{ fontSize: '3rem', fontWeight: 650, lineHeight: 1 }}>{fmtNum(u.total)}</div><div className="small">registered accounts</div></div>
            <div><div style={{ fontSize: '1.6rem', fontWeight: 650 }}>{fmtNum(u.active_7d)}</div><div className="small">active in last 7 days</div></div>
            <div><div style={{ fontSize: '1.6rem', fontWeight: 650 }}>{fmtNum(u.new_7d)}</div><div className="small">joined in last 7 days</div></div>
          </div>
          <div className="row">
            <span className={'health ' + (health ? (health.ok ? 'up' : 'down') : '')}>{health ? (health.ok ? 'All services operational' : 'Service degraded') : 'Checking services…'}</span>
            {pending > 0 && <Link href="/admin?tab=approvals" className="tag warn">{pending} join request{pending === 1 ? '' : 's'}</Link>}
            {q.open_reports > 0 && <Link href="/admin?tab=reports" className="tag warn">{q.open_reports} open reports</Link>}
            {q.pending_appeals > 0 && <Link href="/admin?tab=appeals" className="tag warn">{q.pending_appeals} pending appeals</Link>}
            {q.open_tickets > 0 && <Link href="/admin?tab=tickets" className="tag">{q.open_tickets} open tickets</Link>}
          </div>
        </div>
        <Globe points={320} lit={Math.min(u.active_7d, 320)} speed={1.4} label={`Decorative globe; ${u.active_7d} nodes highlighted for members active in the last 7 days`} />
      </div>

      <h3>Members</h3>
      <div className="kpis">
        <Kpi label="New today (24h)" value={u.new_24h} /><Kpi label="New (30 days)" value={u.new_30d} />
        <Kpi label="Active (24h)" value={u.active_24h} /><Kpi label="Active (30 days)" value={u.active_30d} />
        <Kpi label="Email verified" value={u.email_verified} sub={u.total ? `${Math.round((u.email_verified / u.total) * 100)}% of members` : ''} />
        <Kpi label="2FA enabled" value={u.mfa_enabled} /><Kpi label="Verified contributors" value={u.contributors} /><Kpi label="Staff" value={u.staff} />
        <Kpi label="Suspended" value={u.suspended} /><Kpi label="Banned" value={u.banned} /><Kpi label="Deactivated" value={u.deactivated} />
        <Kpi label="Deleted accounts" value={u.deleted} sub="since audit logging began" /><Kpi label="Reported accounts (30d)" value={u.reported_accounts_30d} />
      </div>

      <div className="box">
        <div className="row between">
          <h3 style={{ margin: 0 }}>Growth</h3>
          <div className="row" role="group" aria-label="Date range">{[7, 30, 90].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>Last {d} days</button>)}</div>
        </div>
        {g.length ? (
          <div className="grid2" style={{ opacity: gr.loading ? 0.6 : 1 }}>
            <ColumnChart title="New members per day" labels={g.map((r) => r.day)} values={series('signups')} name="New members" />
            <ColumnChart title="Posts per day" labels={g.map((r) => r.day)} values={series('posts')} name="Posts" />
            <ColumnChart title="Stories published per day" labels={g.map((r) => r.day)} values={series('stories')} name="Stories" />
            <ColumnChart title="Messages sent per day (count only)" labels={g.map((r) => r.day)} values={series('messages')} name="Messages" />
          </div>
        ) : <p className="small">Loading…</p>}
      </div>

      <h3>Content</h3>
      <div className="kpis">
        <Kpi label="Posts" value={c.posts} /><Kpi label="Learning resources" value={c.learning_resources} /><Kpi label="Uploaded documents" value={c.documents} />
        <Kpi label="Environmental reports" value={c.environment_reports} sub={`${fmtNum(c.environment_solved)} solved`} /><Kpi label="Discussions" value={c.discussions} />
        <Kpi label="Stories published" value={c.stories_published} sub={`${fmtNum(c.stories_draft)} drafts · ${fmtNum(c.stories_removed)} removed`} />
        <Kpi label="Comments" value={c.comments + c.story_comments} /><Kpi label="Study groups" value={c.study_groups} />
        <Kpi label="Messages" value={c.messages_total} sub={`${fmtNum(c.messages_24h)} in last 24h · ${fmtNum(c.direct_conversations)} DMs`} />
      </div>

      <div className="grid2">
        <div className="box"><h3>Most active study groups (7 days)</h3>
          {o.top_groups_7d.length ? <table className="t"><thead><tr><th>Group</th><th>Messages</th><th>Members</th></tr></thead>
            <tbody>{o.top_groups_7d.map((x) => <tr key={x.name}><td>{x.name}</td><td>{fmtNum(x.messages)}</td><td>{fmtNum(x.members)}</td></tr>)}</tbody></table> : <p className="small">No groups yet.</p>}</div>
        <div className="box"><h3>Popular subjects (30 days)</h3>
          {o.top_post_categories_30d.length ? <table className="t"><thead><tr><th>Section</th><th>Category</th><th>Posts</th></tr></thead>
            <tbody>{o.top_post_categories_30d.map((x) => <tr key={x.kind + x.category}><td>{x.kind}</td><td>{x.category}</td><td>{fmtNum(x.posts)}</td></tr>)}</tbody></table> : <p className="small">No posts in the last 30 days.</p>}</div>
        <div className="box"><h3>Story categories</h3>
          {o.top_story_categories.length ? <table className="t"><thead><tr><th>Category</th><th>Stories</th><th>Reads</th></tr></thead>
            <tbody>{o.top_story_categories.map((x) => <tr key={x.category}><td>{catNames[x.category] || x.category}</td><td>{fmtNum(x.stories)}</td><td>{fmtNum(x.reads)}</td></tr>)}</tbody></table> : <p className="small">No published stories yet.</p>}
          {o.top_tags.length > 0 && <div className="row" style={{ marginTop: 8 }}>{o.top_tags.map((t) => <span key={t.tag} className="tag vi">#{t.tag} · {t.stories}</span>)}</div>}</div>
        <div className="box"><h3>Storage</h3>
          {o.storage.length ? <table className="t"><thead><tr><th>Bucket</th><th>Files</th><th>Size</th></tr></thead>
            <tbody>{o.storage.map((x) => <tr key={x.bucket}><td>{x.bucket}</td><td>{fmtNum(x.objects)}</td><td>{fmtBytes(x.bytes)}</td></tr>)}</tbody></table> : <p className="small">No files uploaded yet.</p>}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------
// New accounts wait here until an Admin or Super Admin approves them. Only people who verified their email
// are listed (an unverified account cannot sign in anyway), oldest first.
function JoinRequests({ onChange }) {
  const [status, setStatus] = useState('pending'); const [page, setPage] = useState(0);
  const [rows, setRows] = useState(null); const [err, setErr] = useState(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_join_requests', { p_status: status, p_limit: 50, p_offset: page * 50 });
    setErr(error); setRows(data || []);
  }, [status, page]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, args, ok) => {
    setBusy(args.p_user); setErr(null); setMsg('');
    const { error } = await supabase.rpc(fn, args);
    setBusy(null);
    if (error) setErr(error); else { setMsg(ok); load(); if (onChange) onChange(); }
  };
  const reject = (r) => {
    const reason = askReason(`Reason for not approving @${r.username} (kept in the audit log, not shown to them):`);
    if (reason) act('admin_reject_user', { p_user: r.id, p_reason: reason }, `@${r.username} was not approved.`);
  };
  const total = rows?.[0]?.total || 0;
  return (
    <>
      <p className="small">Until you approve them, new accounts can read everything but cannot post, reply, like, follow, message or join groups. Every decision is written to the audit log.</p>
      <div className="row" role="group" aria-label="Show">
        {[['pending', 'Waiting'], ['rejected', 'Not approved']].map(([k, l]) => (
          <button key={k} className={status === k ? 'on' : ''} aria-pressed={status === k} onClick={() => { setStatus(k); setPage(0); setMsg(''); }}>{l}</button>))}
      </div>
      <Err e={err} />{msg && <div className="ok-msg" role="status">{msg}</div>}
      {rows === null ? <p className="small">Loading…</p>
        : !rows.length ? <p className="empty">{status === 'pending' ? 'No one is waiting for approval.' : 'No one has been turned down.'}</p>
        : <div className="table-wrap"><table className="t">
            <thead><tr><th>Person</th><th>About them</th><th>Signed up</th><th>Decision</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.name}</b><div className="small">@{r.username}{r.email ? ` · ${r.email}` : ''}</div></td>
                <td className="small">{r.bio || (r.onboarded ? 'No bio yet.' : 'Still choosing a username.')}</td>
                <td>{ago(r.created_at)}</td>
                <td><div className="row">
                  <button className="pri" disabled={busy === r.id} aria-label={`Approve @${r.username}`} onClick={() => act('admin_approve_user', { p_user: r.id }, `Approved @${r.username}.`)}>Approve</button>
                  {status === 'pending' && <button className="dg" disabled={busy === r.id} aria-label={`Reject @${r.username}`} onClick={() => reject(r)}>Reject</button>}
                </div></td>
              </tr>))}</tbody>
          </table></div>}
      {total > 50 && <div className="row"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span className="small">Page {page + 1} of {Math.ceil(total / 50)}</span><button disabled={(page + 1) * 50 >= total} onClick={() => setPage(page + 1)}>Next</button></div>}
    </>
  );
}

// ------------------------------------------------------------------------------------------
function Users() {
  const { can } = useAuth();
  const [q, setQ] = useState(''); const [role, setRole] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(0);
  const [rows, setRows] = useState(null); const [err, setErr] = useState(null); const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_users', { p_query: q, p_role: role || null, p_status: status || null, p_limit: 50, p_offset: page * 50 });
    setErr(error); setRows(data || []);
  }, [q, role, status, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const total = rows?.[0]?.total || 0;
  return (
    <>
      <div className="row">
        <input type="search" placeholder={can('users.view_email') ? 'Search username, name or email…' : 'Search username or name…'} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ flex: 2, minWidth: 220 }} aria-label="Search users" />
        <select value={role} onChange={(e) => { setRole(e.target.value); setPage(0); }} aria-label="Role" style={{ flex: 1, minWidth: 150 }}><option value="">All roles</option>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} aria-label="Status" style={{ flex: 1, minWidth: 140 }}><option value="">All statuses</option>{['active', 'pending', 'rejected', 'suspended', 'banned', 'deactivated'].map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <Err e={err} />
      <p className="small">{fmtNum(total)} accounts. Opening an account’s record is written to the audit log.</p>
      <div className="table-wrap"><table className="t">
        <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th>Last active</th><th>Security</th><th>Content</th><th>Reports</th></tr></thead>
        <tbody>{(rows || []).map((r) => (
          <tr key={r.id} onClick={() => setOpen(r.id)} style={{ cursor: 'pointer' }} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}>
            <td><b>{r.name}</b><div className="small">@{r.username}{r.email ? ` · ${r.email}` : ''}</div></td>
            <td>{ROLES[r.role]?.label}</td>
            <td><span className={'tag' + (r.status === 'active' ? '' : ['deactivated', 'pending'].includes(r.status) ? ' warn' : ' dg')}>{r.status}</span></td>
            <td>{fmtDate(r.created_at)}</td><td>{r.last_seen_at ? ago(r.last_seen_at) : '—'}</td>
            <td className="small">{r.email_confirmed ? 'email ✓' : 'email ✗'} · {r.mfa_enabled ? '2FA ✓' : '2FA ✗'}</td>
            <td className="small">{r.posts} posts · {r.stories} stories</td><td>{r.reports_received || ''}</td>
          </tr>))}</tbody>
      </table></div>
      <div className="row"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span className="small">Page {page + 1} of {Math.max(1, Math.ceil(total / 50))}</span><button disabled={(page + 1) * 50 >= total} onClick={() => setPage(page + 1)}>Next</button></div>
      {open && <UserDetail id={open} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}

function UserDetail({ id, onClose }) {
  const { can, profile: me } = useAuth();
  const [d, setD] = useState(null); const [err, setErr] = useState(null); const [msg, setMsg] = useState('');
  const load = useCallback(async () => { const { data, error } = await supabase.rpc('admin_user_detail', { p_user: id }); setErr(error); setD(data); }, [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, args, ok) => { setErr(null); const { error } = await supabase.rpc(fn, args); if (error) setErr(error); else { setMsg(ok); load(); } };
  const p = d?.profile;
  const myRank = ROLES[me.role].rank;
  const roleOptions = Object.keys(ROLES).filter((r) => can('roles.assign_all') || ['moderator', 'contributor', 'user'].includes(r));
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-label="Account record" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 'min(760px, 100%)' }}>
        <div className="row between"><h2 style={{ margin: 0 }}>{p ? `${p.name} (@${p.username})` : 'Account'}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <Err e={err} />{msg && <div className="ok-msg" role="status">{msg}</div>}
        {!d ? <p className="small">Loading…</p> : <>
          <div className="grid2">
            <div><h3>Profile</h3><table className="t"><tbody>
              <tr><th>Role</th><td>{ROLES[p.role]?.label}</td></tr><tr><th>Status</th><td>{p.status}{p.suspended_until ? ` until ${fmtDate(p.suspended_until)}` : ''}</td></tr>
              <tr><th>Visibility</th><td>{p.visibility}</td></tr><tr><th>Joined</th><td>{fmtDate(p.created_at)}</td></tr><tr><th>Last active</th><td>{p.last_seen_at ? ago(p.last_seen_at) : '—'}</td></tr>
            </tbody></table></div>
            <div><h3>Account</h3><table className="t"><tbody>
              <tr><th>Email</th><td>{d.account.email || <span className="small">hidden for your role</span>}</td></tr>
              <tr><th>Verified</th><td>{d.account.email_confirmed_at ? fmtDate(d.account.email_confirmed_at) : 'No'}</td></tr>
              <tr><th>Sign-in</th><td>{(d.account.providers || []).join(', ')} · last {d.account.last_sign_in_at ? ago(d.account.last_sign_in_at) : '—'}</td></tr>
              <tr><th>2FA</th><td>{d.account.mfa_enabled ? 'Enabled' : 'Off'}</td></tr><tr><th>Sessions</th><td>{d.account.active_sessions}</td></tr>
            </tbody></table></div>
          </div>
          <h3>Activity summary</h3>
          <div className="row small" style={{ gap: 16 }}>{Object.entries(d.activity).map(([k, v]) => <span key={k}><b>{fmtNum(v)}</b> {k.replace(/_/g, ' ')}</span>)}</div>
          <p className="field-hint">Message counts only. Message content is end-user private and not accessible here.</p>
          {ROLES[p.role].rank < myRank && p.id !== me.id && (
            <div className="box"><h3>Actions</h3>
              <div className="row">
                {can('roles.assign_basic') && <select aria-label="Change role" value="" onChange={(e) => { const r = e.target.value; const reason = r && askReason(`Reason for changing role to ${ROLES[r].label}:`); if (reason) act('admin_set_role', { p_user: id, p_role: r, p_reason: reason }, 'Role updated.'); }} style={{ width: 'auto' }}>
                  <option value="">Change role…</option>{roleOptions.filter((r) => r !== p.role).map((r) => <option key={r} value={r}>{ROLES[r].label}</option>)}</select>}
                {p.status === 'active' && can('users.suspend') && [1, 7, 30].map((n) => <button key={n} onClick={() => { const r = askReason(`Reason for a ${n}-day suspension (shown to the member):`); if (r) act('mod_suspend_user', { p_user: id, p_days: n, p_reason: r }, `Suspended for ${n} days.`); }}>Suspend {n}d</button>)}
                {['pending', 'rejected'].includes(p.status) && can('users.approve') && <button className="pri" onClick={() => act('admin_approve_user', { p_user: id }, 'Approved.')}>Approve</button>}
                {p.status === 'pending' && can('users.approve') && <button className="dg" onClick={() => { const r = askReason('Reason for not approving (kept in the audit log, not shown to them):'); if (r) act('admin_reject_user', { p_user: id, p_reason: r }, 'Not approved.'); }}>Reject</button>}
                {!['banned', 'pending', 'rejected'].includes(p.status) && can('users.ban') && <button className="dg" onClick={() => { const r = askReason('Reason for a permanent ban:'); if (r && confirm('Ban this account? They will be signed out everywhere and unable to log in.')) act('mod_suspend_user', { p_user: id, p_days: 0, p_reason: r }, 'Account banned.'); }}>Ban</button>}
                {['suspended', 'banned'].includes(p.status) && <button className="pri" onClick={() => { const r = askReason('Reason for restoring this account:'); if (r) act('mod_restore_user', { p_user: id, p_reason: r }, 'Account restored.'); }}>Restore account</button>}
                {can('privacy.request') && <Link className="btn ghost" href={`/admin?tab=privacy&user=${id}`}>Data access request…</Link>}
              </div></div>
          )}
          <h3>Moderation & role history</h3>
          {d.moderation_history.length ? <table className="t"><thead><tr><th>When</th><th>Action</th><th>By</th><th>Reason</th></tr></thead>
            <tbody>{d.moderation_history.map((h) => <tr key={h.id}><td>{ago(h.created_at)}</td><td>{h.action}</td><td>{h.actor || 'system'}</td><td>{h.reason}</td></tr>)}</tbody></table> : <p className="small">No moderation history.</p>}
        </>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------
function Reports() {
  const { can } = useAuth();
  const [status, setStatus] = useState('open');
  const [rq, reload] = useRpc('mod_report_queue', { p_status: status, p_limit: 100 }, [status]);
  const [err, setErr] = useState(null);
  const act = async (fn, args) => { setErr(null); const { error } = await supabase.rpc(fn, args); if (error) setErr(error); reload(); };
  const link = (r) => r.target_type === 'profile' ? `/u/${r.target_username}` : r.target_type === 'post' ? '/feed/learn' : null;
  return (
    <>
      <div className="row" role="group" aria-label="Report status">{['open', 'actioned', 'dismissed'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s}</button>)}</div>
      <Err e={rq.error || err} />
      {!rq.data ? <p className="small">Loading…</p> : !rq.data.length ? <p className="empty">No {status} reports.</p> : rq.data.map((r) => (
        <div className="card" key={r.id}>
          <div className="row between">
            <div className="row"><span className={'tag' + (['hate', 'violence', 'sexual', 'harassment'].includes(r.category) ? ' dg' : ' warn')}>{CAT[r.category] || r.category}</span>
              <span className="tag vi">{r.target_type.replace('_', ' ')}</span>{r.reports_on_target > 1 && <span className="tag dg">{r.reports_on_target} reports on this</span>}
              {r.content_hidden && <span className="tag">already removed</span>}</div>
            <span className="small">{ago(r.created_at)} · by @{r.reporter || 'deleted'}</span>
          </div>
          <p><b>{r.content_title || '(no title)'}</b> {link(r) && <Link className="small" href={link(r)}>view</Link>}</p>
          {r.content_excerpt ? <blockquote className="cm small" style={{ whiteSpace: 'pre-wrap' }}>{r.content_excerpt}</blockquote> : <p className="small">Content no longer exists.</p>}
          <p className="small">Owner: @{r.target_username || 'deleted'} · Reporter says: “{r.reason}”{r.evidence_url && <> · <a href={r.evidence_url} target="_blank" rel="noopener noreferrer nofollow">evidence link</a></>}</p>
          {r.status === 'open' && (
            <div className="row">
              {r.target_type !== 'profile' && !r.content_hidden && r.content_excerpt && can('content.moderate') &&
                <button className="dg" onClick={() => { const why = askReason('Reason for removal (shown to the author):'); if (why) act('mod_set_content', { p_type: r.target_type, p_id: r.target_id, p_hide: true, p_reason: why, p_report: r.id }); }}>Remove content</button>}
              {can('users.suspend') && r.target_user_id && <button onClick={() => { const why = askReason('Reason for a 7-day suspension of the owner:'); if (why) act('mod_suspend_user', { p_user: r.target_user_id, p_days: 7, p_reason: why, p_report: r.id }); }}>Suspend owner 7d</button>}
              <button onClick={() => { const why = prompt('Note (optional):') ?? null; if (why !== null) act('mod_resolve_report', { p_report: r.id, p_status: 'dismissed', p_resolution: why || 'No violation found' }); }}>Dismiss</button>
              <button className="ghost" onClick={() => { const why = askReason('What action was taken?'); if (why) act('mod_resolve_report', { p_report: r.id, p_status: 'actioned', p_resolution: why }); }}>Mark actioned</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function Appeals() {
  const [status, setStatus] = useState('pending');
  const [aq, reload] = useRpc('admin_appeal_queue', { p_status: status }, [status]);
  const [err, setErr] = useState(null);
  const decide = async (id, decision) => {
    const resp = askReason(decision === 'overturned' ? 'Message to the member explaining the reversal:' : 'Message to the member explaining why the decision stands:');
    if (!resp) return;
    const { error } = await supabase.rpc('admin_review_appeal', { p_appeal: id, p_decision: decision, p_response: resp });
    setErr(error); reload();
  };
  return (
    <>
      <div className="row">{['pending', 'upheld', 'overturned'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s}</button>)}</div>
      <p className="small">You cannot review an appeal of a decision you made; the database enforces this. Overturning automatically restores the content or account.</p>
      <Err e={aq.error || err} />
      {!aq.data ? <p className="small">Loading…</p> : !aq.data.length ? <p className="empty">No {status} appeals.</p> : aq.data.map((a) => (
        <div className="card" key={a.id}>
          <div className="row between"><b>@{a.username || 'deleted'} appeals “{a.action}”</b><span className="small">{ago(a.created_at)}</span></div>
          <p className="small">Original decision by {a.original_actor || 'system'} {ago(a.original_at)}: {a.original_reason}</p>
          <blockquote className="cm" style={{ whiteSpace: 'pre-wrap' }}>{a.message}</blockquote>
          {a.response && <p className="small">Response: {a.response}</p>}
          {a.status === 'pending' && <div className="row"><button className="pri" onClick={() => decide(a.id, 'overturned')}>Overturn</button><button onClick={() => decide(a.id, 'upheld')}>Uphold</button></div>}
        </div>
      ))}
    </>
  );
}

// ------------------------------------------------------------------------------------------
function Content() {
  const { can } = useAuth();
  const [picks, setPicks] = useState(null); const [removed, setRemoved] = useState(null); const [cats, setCats] = useState(null); const [err, setErr] = useState(null);
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('stories').select('id,slug,title,featured_at,author:profiles!stories_user_id_fkey(username)').eq('status', 'published').not('featured_at', 'is', null).order('featured_at', { ascending: false }),
      supabase.from('stories').select('id,slug,title,updated_at,author:profiles!stories_user_id_fkey(username)').eq('status', 'removed').order('updated_at', { ascending: false }).limit(50),
      supabase.from('story_categories').select('*').order('sort'),
    ]);
    setErr(a.error || b.error || c.error); setPicks(a.data || []); setRemoved(b.data || []); setCats(c.data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const rpc = async (fn, args) => { const { error } = await supabase.rpc(fn, args); setErr(error); load(); };
  async function saveCat(e) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    await rpc('admin_upsert_category', { p_slug: String(f.get('slug')).trim().toLowerCase(), p_name: String(f.get('name')).trim(), p_description: String(f.get('description')).trim(), p_sort: Number(f.get('sort')) || 0, p_active: true });
    e.currentTarget.reset();
  }
  return (
    <>
      <Err e={err} />
      <div className="box"><h3>Editor’s picks</h3><p className="small">Feature a story from its page (Feature button). Picks appear at the top of Stories.</p>
        {picks === null ? <p className="small">Loading…</p> : !picks.length ? <p className="small">No featured stories.</p> : picks.map((s) => (
          <div className="li" key={s.id} style={{ cursor: 'default' }}><div style={{ flex: 1 }}><Link href={`/stories/${s.slug}`}>{s.title}</Link><div className="small">@{s.author?.username} · featured {ago(s.featured_at)}</div></div>
            <button onClick={() => rpc('admin_feature_story', { p_story: s.id, p_featured: false })}>Unfeature</button></div>))}</div>
      <div className="box"><h3>Removed stories</h3>
        {removed === null ? <p className="small">Loading…</p> : !removed.length ? <p className="small">None.</p> : removed.map((s) => (
          <div className="li" key={s.id} style={{ cursor: 'default' }}><div style={{ flex: 1 }}><b>{s.title}</b><div className="small">@{s.author?.username} · {ago(s.updated_at)}</div></div>
            {can('content.moderate') && <button onClick={() => { const r = askReason('Reason for restoring this story:'); if (r) rpc('mod_set_content', { p_type: 'story', p_id: s.id, p_hide: false, p_reason: r }); }}>Restore</button>}</div>))}</div>
      {can('categories.manage') && (
        <div className="box"><h3>Story categories</h3>
          <div className="table-wrap"><table className="t"><thead><tr><th>Name</th><th>Slug</th><th>Order</th><th>Status</th><th></th></tr></thead>
            <tbody>{(cats || []).map((c) => <tr key={c.slug}><td>{c.name}<div className="small">{c.description}</div></td><td>{c.slug}</td><td>{c.sort}</td><td>{c.active ? 'active' : 'hidden'}</td>
              <td><button onClick={() => rpc('admin_upsert_category', { p_slug: c.slug, p_name: c.name, p_description: c.description, p_sort: c.sort, p_active: !c.active })}>{c.active ? 'Hide' : 'Show'}</button></td></tr>)}</tbody></table></div>
          <form onSubmit={saveCat} className="row" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: 1, minWidth: 140 }}><label htmlFor="cn">Name</label><input id="cn" name="name" required maxLength={40} /></div>
            <div style={{ flex: 1, minWidth: 140 }}><label htmlFor="cs">Slug</label><input id="cs" name="slug" required pattern="[a-z0-9-]{2,40}" /></div>
            <div style={{ flex: 2, minWidth: 180 }}><label htmlFor="cd">Description</label><input id="cd" name="description" maxLength={200} /></div>
            <div style={{ width: 80 }}><label htmlFor="co">Order</label><input id="co" name="sort" type="number" defaultValue={20} /></div>
            <button className="pri">Add / update</button>
          </form></div>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------
function System() {
  const [st, reload] = useRpc('admin_system_status', {}, []);
  const [health, setHealth] = useState(null);
  const ping = useCallback(() => fetch('/api/health', { cache: 'no-store' }).then((r) => r.json()).then(setHealth).catch(() => setHealth({ ok: false, services: {} })), []);
  useEffect(() => { ping(); const t = setInterval(() => { ping(); reload(); }, 15000); return () => clearInterval(t); }, [ping, reload]);
  const s = st.data;
  const svc = (k, l) => { const x = health?.services?.[k]; return <Kpi key={k} label={l} value={x ? (x.ok ? 'Up' : 'Down') : '…'} sub={x ? `${x.ms} ms · HTTP ${x.status}` : ''} />; };
  return (
    <>
      <Err e={st.error} />
      <p className="small">Auto-refreshes every 15 seconds. Latency is measured from this app server to each service.</p>
      <div className="kpis">
        {svc('database_api', 'Database API')}{svc('auth', 'Auth')}{svc('storage', 'Storage')}
        <Kpi label="App instance uptime" value={health?.app ? `${Math.round(health.app.instance_uptime_s / 60)} min` : '…'} sub={health?.app?.node} />
        {s && <>
          <Kpi label="Database up since" value={fmtDate(s.db_started_at)} sub={`Postgres ${s.db_version}`} />
          <Kpi label="Database size" value={fmtBytes(s.db_size_bytes)} />
          <Kpi label="Connections" value={`${s.connections} / ${s.max_connections}`} />
          <Kpi label="Cache hit ratio" value={s.cache_hit_ratio != null ? s.cache_hit_ratio + '%' : '—'} />
          <Kpi label="Client errors (24h)" value={s.errors_24h} /><Kpi label="Failed uploads (24h)" value={s.failed_uploads_24h} />
        </>}
      </div>
      {s && <div className="grid2">
        <div className="box"><h3>Security alerts</h3>
          {s.security.staff_without_mfa.length ? <p className="err">Staff without 2FA: {s.security.staff_without_mfa.map((u) => '@' + u).join(', ')}</p> : <p className="ok-msg">All staff have 2FA enabled.</p>}
          <p className="small">Role changes in the last 7 days: <b>{s.security.role_changes_7d}</b> · Unconfirmed sign-ups (7d): <b>{s.security.unconfirmed_signups_7d}</b></p>
          {s.security.accounts_reported_3plus_7d.length > 0 && <p className="small">Accounts reported 3+ times this week: {s.security.accounts_reported_3plus_7d.map((x) => `@${x.username} (${x.reports})`).join(', ')}</p>}
        </div>
        <div className="box"><h3>Largest tables</h3><table className="t"><thead><tr><th>Table</th><th>Rows (approx.)</th><th>Size</th></tr></thead>
          <tbody>{(s.largest_tables || []).map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.approx_rows < 0 ? '—' : fmtNum(t.approx_rows)}</td><td>{fmtBytes(t.bytes)}</td></tr>)}</tbody></table></div>
      </div>}
      <div className="box"><h3>Backups & background jobs</h3>
        <p className="small">Backups are run by the database host (Supabase) and are not visible to the application; check the Supabase dashboard → Database → Backups. This app runs no background job workers, so there is no job queue to monitor.</p></div>
      <div className="box"><h3>Recent client errors & failed uploads</h3>
        {!s ? <p className="small">Loading…</p> : !s.recent_events.length ? <p className="small">No errors reported in the last 30 days.</p> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Type</th><th>Message</th><th>Page</th></tr></thead>
            <tbody>{s.recent_events.map((e) => <tr key={e.id}><td>{ago(e.created_at)}</td><td>{e.kind}</td><td>{e.message}</td><td>{e.path}</td></tr>)}</tbody></table></div>)}</div>
    </>
  );
}

// ------------------------------------------------------------------------------------------
function Audit() {
  const [cat, setCat] = useState(''); const [rows, setRows] = useState(null); const [err, setErr] = useState(null); const [page, setPage] = useState(0);
  useEffect(() => {
    let q = supabase.from('audit_log').select('*').order('id', { ascending: false }).range(page * 100, page * 100 + 99);
    if (cat) q = q.eq('category', cat);
    q.then(({ data, error }) => { setErr(error); setRows(data || []); });
  }, [cat, page]);
  return (
    <>
      <p className="small">Append-only: entries cannot be edited or deleted by anyone, including super admins.</p>
      <select value={cat} onChange={(e) => { setCat(e.target.value); setPage(0); }} aria-label="Category" style={{ maxWidth: 240 }}>
        <option value="">All categories</option>{['moderation', 'role', 'privacy', 'content', 'account', 'system', 'user'].map((c) => <option key={c}>{c}</option>)}</select>
      <Err e={err} />
      {!rows ? <p className="small">Loading…</p> : !rows.length ? <p className="empty">No entries.</p> : (
        <div className="table-wrap"><table className="t"><thead><tr><th>#</th><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Reason / details</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.id}</td><td title={r.created_at}>{ago(r.created_at)}</td><td>{r.actor_username ? `@${r.actor_username}` : 'system'}<div className="small">{r.actor_role}</div></td>
            <td><span className="tag vi">{r.category}</span> {r.action}</td><td className="small">{r.target_type} {r.target_id ? String(r.target_id).slice(0, 8) : ''}</td>
            <td className="small">{r.reason}{Object.keys(r.metadata || {}).length > 0 && <div><code>{JSON.stringify(r.metadata).slice(0, 160)}</code></div>}</td></tr>)}</tbody></table></div>)}
      <div className="row"><button disabled={!page} onClick={() => setPage(page - 1)}>Newer</button><button disabled={!rows || rows.length < 100} onClick={() => setPage(page + 1)}>Older</button></div>
    </>
  );
}

function Tickets() {
  const [status, setStatus] = useState('open'); const [rows, setRows] = useState(null); const [err, setErr] = useState(null);
  const load = useCallback(() => supabase.from('support_tickets').select('*').eq('status', status).order('created_at', { ascending: false }).limit(100)
    .then(({ data, error }) => { setErr(error); setRows(data || []); }), [status]);
  useEffect(() => { load(); }, [load]);
  const close = async (id) => { const { error } = await supabase.rpc('admin_close_ticket', { p_ticket: id }); setErr(error); load(); };
  return (
    <>
      <div className="row">{['open', 'closed'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s}</button>)}</div>
      <Err e={err} />
      {!rows ? <p className="small">Loading…</p> : !rows.length ? <p className="empty">No {status} tickets.</p> : rows.map((t) => (
        <div className="card" key={t.id}><div className="row between"><b>[{t.category}] {t.subject}</b><span className="small">{ago(t.created_at)}</span></div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{t.message}</p><div className="row between"><span className="small">Reply to: <a href={`mailto:${t.email}`}>{t.email}</a></span>
            {t.status === 'open' && <button onClick={() => close(t.id)}>Close ticket</button>}</div></div>))}
    </>
  );
}

function Privacy() {
  const { can, user } = useAuth();
  const params = useSearchParams();
  const [rows, setRows] = useState(null); const [err, setErr] = useState(null); const [msg, setMsg] = useState('');
  const load = useCallback(() => supabase.from('privacy_requests').select('*, target:profiles!privacy_requests_target_user_id_fkey(username)').order('created_at', { ascending: false })
    .then(({ data, error }) => { setErr(error); setRows(data || []); }), []);
  useEffect(() => { load(); }, [load]);
  async function submit(e) {
    e.preventDefault(); setErr(null); setMsg('');
    const f = new FormData(e.currentTarget);
    const { data: prof } = await supabase.from('profiles').select('id').eq('username', String(f.get('username')).trim().toLowerCase()).maybeSingle();
    if (!prof) return setErr({ message: 'User not found.' });
    const { error } = await supabase.rpc('admin_request_privacy_access', { p_user: prof.id, p_scope: f.get('scope'), p_basis: String(f.get('basis')).trim(), p_reference: String(f.get('reference')).trim() });
    if (error) setErr(error); else { setMsg('Request recorded. A different super admin must approve it.'); e.currentTarget.reset(); load(); }
  }
  const decide = async (id, status) => { const note = askReason(`Note for ${status}:`); if (!note) return; const { error } = await supabase.rpc('admin_decide_privacy_access', { p_request: id, p_status: status, p_note: note }); setErr(error); load(); };
  return (
    <>
      <div className="box small">
        <b>How sensitive data access works.</b> Staff cannot read private messages in the app — no such screen or database permission exists. If the law requires disclosure (e.g. a valid court order), an admin records the request here with its legal basis; a <i>different</i> super admin approves or rejects it; the database operator fulfils approved requests outside the app under legal review, and the request is marked fulfilled. Every step is in the audit log.
      </div>
      <Err e={err} />{msg && <div className="ok-msg">{msg}</div>}
      <form className="box" onSubmit={submit}><h3>Record a request</h3>
        <PrefillUser id={params.get('user')} />
        <label htmlFor="ps">Scope</label><select id="ps" name="scope"><option value="account_metadata">Account metadata</option><option value="content">Content</option><option value="messages">Messages</option><option value="other">Other</option></select>
        <label htmlFor="pb">Legal basis (court order, law, user consent…)</label><textarea id="pb" name="basis" required minLength={10} maxLength={1000} rows={3} />
        <label htmlFor="pr">Reference number</label><input id="pr" name="reference" maxLength={200} />
        <button className="pri">Record request</button>
      </form>
      {!rows ? <p className="small">Loading…</p> : !rows.length ? <p className="empty">No requests.</p> : (
        <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Subject</th><th>Scope</th><th>Basis</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{ago(r.created_at)}</td><td>@{r.target?.username || 'deleted'}</td><td>{r.scope}</td><td className="small">{r.legal_basis}{r.reference ? ` (${r.reference})` : ''}</td><td>{r.status}</td>
            <td className="row">{can('privacy.approve') && r.requester_id !== user.id && r.status === 'pending' && <><button className="pri" onClick={() => decide(r.id, 'approved')}>Approve</button><button onClick={() => decide(r.id, 'rejected')}>Reject</button></>}
              {can('privacy.approve') && r.status === 'approved' && r.requester_id !== user.id && <button onClick={() => decide(r.id, 'fulfilled')}>Mark fulfilled</button>}</td></tr>)}</tbody></table></div>)}
    </>
  );
}
function PrefillUser({ id }) {
  const [u, setU] = useState('');
  useEffect(() => { if (id) supabase.from('profiles').select('username').eq('id', id).maybeSingle().then(({ data }) => data && setU(data.username)); }, [id]);
  return <><label htmlFor="pu">Username</label><input id="pu" name="username" required value={u} onChange={(e) => setU(e.target.value)} /></>;
}
