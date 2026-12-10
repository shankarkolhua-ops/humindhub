'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ago } from '../../lib/config';

export default function Admin() {
  const { user, profile } = useAuth();
  const [reports, setReports] = useState([]); const [tickets, setTickets] = useState([]); const [stats, setStats] = useState({}); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const [r, t, u, p] = await Promise.all([
      supabase.from('reports').select('*, posts(id,title,user_id), profiles(username)').order('created_at', { ascending: false }),
      supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('profiles').select('*', { count: 'exact', head: true }),
      supabase.from('posts').select('*', { count: 'exact', head: true }),
    ]);
    if (r.error) setErr(r.error.message);
    setReports(r.data || []); setTickets(t.data || []); setStats({ users: u.count, posts: p.count });
  }, []);
  useEffect(() => { if (profile?.role === 'admin') load(); }, [profile, load]);
  if (!user || !profile) return <p>Loading…</p>;
  if (profile.role !== 'admin') return <p>Admins only.</p>;
  const act = async (q) => { const { error } = await q; if (error) setErr(error.message); load(); };
  return (
    <>
      <h2>Admin dashboard</h2><p className="small">{stats.users} users · {stats.posts} posts</p>{err && <div className="err">{err}</div>}
      <h3>Reports</h3>
      {reports.length ? reports.map((r) => (
        <div className="card" key={r.id}><b>{r.posts?.title}</b><p>Reason: {r.reason}</p><div className="small">By @{r.profiles?.username} · {ago(r.created_at)}</div>
          <div className="row"><button className="dg" onClick={() => act(supabase.from('posts').update({ hidden: true }).eq('id', r.post_id))}>Hide post</button>
            <button className="dg" onClick={() => confirm('Delete this post permanently?') && act(supabase.from('posts').delete().eq('id', r.post_id))}>Delete post</button>
            <button onClick={() => act(supabase.from('reports').delete().eq('id', r.id))}>Dismiss</button></div></div>)) : <p className="small">No open reports.</p>}
      <h3>Support tickets</h3>
      {tickets.length ? tickets.map((t) => <div className="card" key={t.id}><b>[{t.category}] {t.subject}</b><p>{t.message}</p><div className="small">{t.email} · {ago(t.created_at)}</div></div>) : <p className="small">No tickets.</p>}
    </>
  );
}
