'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { CARD_COLS } from '../../lib/stories';
import StoryCard from './StoryCard';

// Personalised shelf (followed authors + categories you read). Hidden when there is nothing real to show.
export default function ForYou({ catMap }) {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!user) return;
    supabase.rpc('recommended_stories', { p_limit: 4 }).select(CARD_COLS).then(({ data }) => setRows(data || []));
  }, [user]);
  if (!rows.length) return null;
  return <section aria-labelledby="foryou"><h2 id="foryou">Recommended for you</h2>{rows.map((s) => <StoryCard key={s.id} s={s} cats={catMap} />)}</section>;
}
