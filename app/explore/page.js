'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { clean } from '../../lib/config';
import { CARD_COLS } from '../../lib/stories';
import Avatar from '../../components/Avatar';
import StoryCard from '../../components/story/StoryCard';

const LABEL = { learn: 'Learn', env: 'Environment', talk: 'Discussions' };
export default function Explore() {
  const { user } = useAuth();
  const [q, setQ] = useState(''); const [res, setRes] = useState(null); const [trend, setTrend] = useState([]);
  useEffect(() => { supabase.rpc('trending_stories', { p_limit: 5 }).select(CARD_COLS).then(({ data }) => setTrend(data || [])); }, []);
  useEffect(() => {
    const s = clean(q);
    // Open to visitors: the database returns only what they may see (public profiles, visible posts, published stories).
    if (s.length < 2) { setRes(null); return; }
    const t = setTimeout(async () => {
      const [a, b, c] = await Promise.all([
        supabase.from('profiles').select('id,username,name,avatar_url,bio,role').or(`username.ilike.%${s}%,name.ilike.%${s}%`).limit(10),
        supabase.from('posts').select('id,kind,title,category,area,created_at,profiles!posts_user_id_fkey(name)').or(`title.ilike.%${s}%,body.ilike.%${s}%,area.ilike.%${s}%`).order('created_at', { ascending: false }).limit(20),
        supabase.rpc('search_stories', { p_query: s, p_limit: 10 }).select(CARD_COLS),
      ]);
      setRes({ people: a.data || [], posts: b.data || [], stories: c.data || [] });
    }, 300);
    return () => clearTimeout(t);
  }, [q, user]); // re-run when someone logs in: members also see members-only profiles
  return (
    <>
      <h1>Explore</h1>
      <input type="search" autoFocus placeholder="Search people, notes, reports, discussions and stories…" aria-label="Search HumindHub" value={q} onChange={(e) => setQ(e.target.value)} />
      {res && <>
        {res.stories.length > 0 && <section><h2>Stories</h2>{res.stories.map((s) => <StoryCard key={s.id} s={s} />)}</section>}
        {res.people.length > 0 && <section><h2>People</h2>{res.people.map((x) => <Link key={x.id} href={`/u/${x.username}`} className="li"><Avatar p={x} size={40} /><div><b>{x.name}</b><div className="small">@{x.username}</div></div></Link>)}</section>}
        {res.posts.length > 0 && <section><h2>Posts</h2>{res.posts.map((x) => <Link key={x.id} href={`/feed/${x.kind}`} className="li"><div><b>{x.title}</b><div className="small">{LABEL[x.kind]} · {x.category}{x.area ? ` · 📍 ${x.area}` : ''} · {x.profiles?.name || 'A member'}</div></div></Link>)}</section>}
        {!res.people.length && !res.posts.length && !res.stories.length && <p className="empty">No results for “{q}”.</p>}
      </>}
      {!res && (
        <div className="grid2" style={{ marginTop: 10 }}>
          <section><h2>Trending stories</h2>{trend.length ? trend.map((s) => <StoryCard key={s.id} s={s} />) : <p className="small">Nothing trending yet.</p>}</section>
          <section><h2>Browse</h2>
            {[['/notes', 'Notes & documents'], ['/feed/learn', 'Questions & resources'], ['/feed/env', 'Environmental reports'], ['/feed/talk', 'Discussions'], ['/groups', 'Study groups'], ['/stories', 'All stories']].map(([h, l]) =>
              <Link key={h} href={h} className="li">{l} →</Link>)}
          </section>
        </div>
      )}
    </>
  );
}
