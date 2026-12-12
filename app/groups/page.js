'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth, canWrite } from '../../lib/auth';
import { useJoinPrompt } from '../../components/JoinPrompt';

export default function Groups() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const { ask } = useJoinPrompt();
  const [rows, setRows] = useState(null); const [q, setQ] = useState(''); const [creating, setCreating] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [adding, setAdding] = useState(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('group_directory');
    if (error) setErr(error.message); setRows(data || []);
  }, []);
  // Visitors see public groups; members also see private groups they belong to (the database decides).
  useEffect(() => { if (!loading) load(); }, [user, loading, load]);

  async function create(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const { data, error } = await supabase.rpc('create_group', { p_name: String(f.get('name')).trim(), p_subject: String(f.get('subject')).trim(),
      p_description: String(f.get('description')).trim(), p_public: f.get('privacy') === 'public' });
    setBusy(false);
    if (error) return setErr(error.message);
    router.push('/chat?c=' + data);
  }
  const act = async (fn, args) => { setErr(''); const { error } = await supabase.rpc(fn, args); if (error) setErr(error.message); load(); };
  async function addMember(e, g) {
    e.preventDefault();
    const u = String(new FormData(e.currentTarget).get('u')).trim();
    const { error } = await supabase.rpc('add_group_member', { p_group: g, p_username: u });
    if (error) setErr(error.message); else { setAdding(null); load(); }
  }
  const shown = (rows || []).filter((g) => !q || `${g.name} ${g.subject || ''} ${g.description}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="row between"><div><h1 style={{ marginBottom: 0 }}>Study Groups</h1><p className="muted">Revise, plan and solve problems together. Group messages are visible to members only.</p></div>
        {canWrite(profile) ? <button className="pri" onClick={() => setCreating(!creating)}>{creating ? 'Close' : 'Create a group'}</button>
          : (profile || (!user && !loading)) && <button className="pri" onClick={() => ask('create a study group')}>Create a group</button>}</div>
      {creating && (
        <form className="box" onSubmit={create}>
          <label htmlFor="gn">Group name</label><input id="gn" name="name" maxLength={60} required placeholder="e.g. Class 12 Physics revision" />
          <label htmlFor="gs">Subject (optional)</label><input id="gs" name="subject" maxLength={40} placeholder="Physics" />
          <label htmlFor="gd">Description</label><textarea id="gd" name="description" maxLength={300} rows={2} placeholder="What will the group work on?" />
          <label htmlFor="gp">Who can join</label>
          <select id="gp" name="privacy"><option value="public">Public — anyone can find and join</option><option value="private">Private — only people you add</option></select>
          <button className="pri" disabled={busy}>{busy ? 'Creating…' : 'Create group'}</button>
        </form>
      )}
      {err && <div className="banner err" role="alert">{err}</div>}
      <input type="search" placeholder="Find a group…" aria-label="Find a group" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows === null ? <p className="small">Loading…</p> : !shown.length ? <p className="empty">No groups found.</p> : (
        <div className="grid">{shown.map((g) => (
          <div className="card" key={g.id}>
            <div className="row between"><b>{g.name}</b>{!g.is_public && <span className="tag vi">Private</span>}</div>
            {g.subject && <span className="tag">{g.subject}</span>}
            <p className="small">{g.description || 'No description.'}</p>
            <div className="small">{g.members} member{g.members === 1 ? '' : 's'}</div>
            <div className="row" style={{ marginTop: 8 }}>
              {g.is_member ? <><Link className="btn pri" href={`/chat?c=${g.id}`}>Open</Link>{!g.is_owner && <button className="ghost" onClick={() => act('leave_group', { p_group: g.id })}>Leave</button>}</>
                : <button className="pri" onClick={() => (canWrite(profile) ? act('join_group', { p_group: g.id }) : ask('join study groups'))}>Join</button>}
              {g.is_owner && <button onClick={() => setAdding(adding === g.id ? null : g.id)}>Add member</button>}
            </div>
            {adding === g.id && <form className="row" onSubmit={(e) => addMember(e, g.id)}><input name="u" placeholder="username" aria-label="Username to add" style={{ flex: 1 }} /><button>Add</button></form>}
          </div>))}</div>
      )}
    </>
  );
}
