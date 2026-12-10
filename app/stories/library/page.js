'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import { CARD_COLS } from '../../../lib/stories';
import { ago } from '../../../lib/config';
import StoryCard from '../../../components/story/StoryCard';

export default function Library() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState('saved'); const [saved, setSaved] = useState(null); const [hist, setHist] = useState(null);
  useEffect(() => {
    if (!user) return;
    supabase.from('story_bookmarks').select(`created_at, story:stories(${CARD_COLS})`).eq('user_id', user.id).order('created_at', { ascending: false }).limit(100)
      .then(({ data }) => setSaved((data || []).filter((x) => x.story)));
    supabase.from('reading_history').select(`last_read_at, progress, completed, story:stories(${CARD_COLS})`).eq('user_id', user.id).order('last_read_at', { ascending: false }).limit(100)
      .then(({ data }) => setHist((data || []).filter((x) => x.story)));
  }, [user]);
  if (loading) return <div className="loading">Loading…</div>;
  if (!user) return <div className="empty"><p>Log in to see your saved stories and reading history.</p><Link className="btn pri" href="/login?next=/stories/library">Log in</Link></div>;
  return (
    <>
      <h1>Your library</h1>
      <div className="tabs"><button className={tab === 'saved' ? 'on' : ''} onClick={() => setTab('saved')}>Saved</button><button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Reading history</button></div>
      {tab === 'saved' && (saved === null ? <p className="small">Loading…</p> : saved.length ? saved.map((x) => <StoryCard key={x.story.id} s={x.story} />) : <div className="empty">Nothing saved yet. Tap “Save” on any story.</div>)}
      {tab === 'history' && (hist === null ? <p className="small">Loading…</p> : hist.length ? hist.map((x) => (
        <div key={x.story.id}><StoryCard s={x.story} /><div className="small" style={{ marginTop: -10 }}>Read {ago(x.last_read_at)} · {x.completed ? 'finished' : `${x.progress}% read`}</div></div>
      )) : <div className="empty">Stories you read will appear here. Only you can see this. <Link href="/settings?tab=data">Manage</Link></div>)}
    </>
  );
}
