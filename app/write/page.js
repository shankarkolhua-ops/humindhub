'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ago, fmtNum } from '../../lib/config';
import { Kpi, LineChart } from '../../components/Chart';
import Icon from '../../components/Icon';

// Author dashboard: every number here is computed from data the platform actually records.
export default function Write() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const [stories, setStories] = useState(null); const [stats, setStats] = useState([]); const [followers, setFollowers] = useState(null);
  const [tab, setTab] = useState('all'); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [days, setDays] = useState(30);
  const load = useCallback(async () => {
    if (!user) return;
    const [s, f] = await Promise.all([
      supabase.from('stories').select('id,slug,title,status,word_count,reading_minutes,views,reads,recommends,comments_count,updated_at,published_at,featured_at').eq('user_id', user.id).order('updated_at', { ascending: false }),
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', user.id),
    ]);
    if (s.error) setErr(s.error.message);
    setStories(s.data || []); setFollowers(f.count ?? 0);
  }, [user]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (user) supabase.rpc('my_story_stats', { p_days: days }).then(({ data }) => setStats(data || [])); }, [user, days]);

  async function create() {
    setBusy(true); setErr('');
    const { data, error } = await supabase.from('stories').insert({ user_id: user.id }).select('id').single();
    setBusy(false);
    if (error) return setErr(error.message);
    router.push('/write/' + data.id);
  }
  async function remove(s) {
    if (!confirm(`Delete “${s.title || 'Untitled'}” permanently? This cannot be undone.`)) return;
    const { error } = await supabase.from('stories').delete().eq('id', s.id);
    if (error) setErr(error.message); else load();
  }
  if (!profile) return <div className="loading">Loading…</div>;
  const pub = (stories || []).filter((s) => s.status === 'published');
  const sum = (k) => pub.reduce((a, s) => a + (s[k] || 0), 0);
  const views = sum('views'), reads = sum('reads');
  const shown = (stories || []).filter((s) => tab === 'all' || s.status === tab);
  return (
    <>
      <div className="row between">
        <div><h1 style={{ marginBottom: 0 }}>Your stories</h1><p className="muted">Write, publish and see how readers respond.</p></div>
        <button className="pri" onClick={create} disabled={busy || profile.status !== 'active'}><Icon name="write" size={16} /> {busy ? 'Creating…' : 'New story'}</button>
      </div>
      {err && <div className="banner err">{err}</div>}
      <div className="kpis">
        <Kpi label="Published" value={pub.length} sub={`${(stories || []).filter((s) => s.status === 'draft').length} drafts`} />
        <Kpi label="Views" value={views} sub="one per reader per day" />
        <Kpi label="Reads" value={reads} sub="reached the end" />
        <Kpi label="Completion rate" value={views ? `${Math.round((reads / views) * 100)}%` : null} sub={views ? 'reads ÷ views' : 'appears after your first views'} />
        <Kpi label="Recommendations" value={sum('recommends')} />
        <Kpi label="Responses" value={sum('comments_count')} />
        <Kpi label="Followers" value={followers} />
      </div>
      <div className="box">
        <div className="row" role="group" aria-label="Date range" style={{ marginBottom: 8 }}>
          {[7, 30, 90].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>Last {d} days</button>)}
        </div>
        {stats.length ? <LineChart title={`Views and reads per day, last ${days} days`} labels={stats.map((x) => x.day)}
          series={[{ name: 'Views', values: stats.map((x) => Number(x.views)), color: 'var(--s1)' }, { name: 'Reads', values: stats.map((x) => Number(x.reads)), color: 'var(--s2)' }]} /> : <p className="small">Loading…</p>}
      </div>
      <div className="tabs">{[['all', 'All'], ['draft', 'Drafts'], ['published', 'Published'], ['removed', 'Removed']].map(([k, l]) =>
        <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {stories === null ? <p className="small">Loading…</p> : !shown.length ? <div className="empty">{tab === 'all' ? 'You haven’t written anything yet. Start your first story.' : 'Nothing here.'}</div> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Story</th><th>Status</th><th>Views</th><th>Reads</th><th>Completion</th><th>♥</th><th>💬</th><th></th></tr></thead>
          <tbody>{shown.map((s) => (
            <tr key={s.id}>
              <td><Link href={`/write/${s.id}`}><b>{s.title || 'Untitled draft'}</b></Link><div className="small">{s.word_count} words · edited {ago(s.updated_at)}</div></td>
              <td><span className={'tag' + (s.status === 'draft' ? ' warn' : s.status === 'removed' ? ' dg' : '')}>{s.status}</span>{s.featured_at && <span className="tag vi" style={{ marginLeft: 4 }}>pick</span>}</td>
              <td>{fmtNum(s.views)}</td><td>{fmtNum(s.reads)}</td><td>{s.views ? Math.round((s.reads / s.views) * 100) + '%' : '—'}</td>
              <td>{fmtNum(s.recommends)}</td><td>{fmtNum(s.comments_count)}</td>
              <td className="row" style={{ flexWrap: 'nowrap' }}>{s.status === 'published' && <Link className="btn" href={`/stories/${s.slug}`}>View</Link>}<button className="ghost dg" onClick={() => remove(s)} aria-label={`Delete ${s.title || 'draft'}`}>Delete</button></td>
            </tr>))}</tbody>
        </table></div>
      )}
      <p className="small">Views count once per signed-in reader per day (anonymous visitors once per browser session). Your own visits are never counted. <Link href="/stories/guidelines">Publishing guidelines</Link></p>
    </>
  );
}
