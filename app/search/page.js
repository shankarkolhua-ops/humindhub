'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { clean } from '../../lib/config';
import Avatar from '../../components/Avatar';

const LABEL = { learn: 'Learn', env: 'Environment', talk: 'Discuss' };
export default function Search() {
  const { user } = useAuth();
  const [q, setQ] = useState(''); const [people, setPeople] = useState([]); const [posts, setPosts] = useState([]); const [done, setDone] = useState(false);
  useEffect(() => {
    const s = clean(q);
    if (!user || s.length < 2) { setPeople([]); setPosts([]); setDone(false); return; }
    const t = setTimeout(async () => {
      const [a, b] = await Promise.all([
        supabase.from('profiles').select('id,username,name,avatar_url,bio').or(`username.ilike.%${s}%,name.ilike.%${s}%`).limit(10),
        supabase.from('posts').select('id,kind,title,category,area,created_at,profiles(name)').or(`title.ilike.%${s}%,body.ilike.%${s}%,area.ilike.%${s}%`).order('created_at', { ascending: false }).limit(20),
      ]);
      setPeople(a.data || []); setPosts(b.data || []); setDone(true);
    }, 300);
    return () => clearTimeout(t);
  }, [q, user]);
  return (
    <>
      <h2>Search</h2>
      <input autoFocus placeholder="Search people, notes, reports and discussions…" value={q} onChange={(e) => setQ(e.target.value)} />
      {people.length > 0 && <><h3>People</h3>{people.map((x) => <Link key={x.id} href={`/u/${x.username}`} style={{ textDecoration: 'none', color: 'inherit' }}><div className="li"><Avatar p={x} size={40} /><div><b>{x.name}</b><div className="small">@{x.username}</div></div></div></Link>)}</>}
      {posts.length > 0 && <><h3>Posts</h3>{posts.map((x) => <Link key={x.id} href={`/feed/${x.kind}`} style={{ textDecoration: 'none', color: 'inherit' }}><div className="li"><div><b>{x.title}</b><div className="small">{LABEL[x.kind]} · {x.category}{x.area ? ` · 📍 ${x.area}` : ''} · {x.profiles?.name}</div></div></div></Link>)}</>}
      {done && !people.length && !posts.length && <p className="small">No results.</p>}
    </>
  );
}
