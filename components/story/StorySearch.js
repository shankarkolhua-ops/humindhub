'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { CARD_COLS } from '../../lib/stories';
import StoryCard from './StoryCard';

export default function StorySearch() {
  const [q, setQ] = useState(''); const [rows, setRows] = useState(null);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setRows(null); return; }
    const t = setTimeout(() => supabase.rpc('search_stories', { p_query: s.slice(0, 100), p_limit: 15 }).select(CARD_COLS)
      .then(({ data }) => setRows(data || [])), 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stories by title, topic or tag…" aria-label="Search stories" />
      {rows && <div className="box">{rows.length ? rows.map((s) => <StoryCard key={s.id} s={s} />) : <p className="small">No stories match “{q}”.</p>}</div>}
    </div>
  );
}
