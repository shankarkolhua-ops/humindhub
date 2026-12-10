'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

// Counts one view per browser session, and one "read" when the reader reaches the end of the
// article. No identifiers are sent beyond the signed-in user's own session (if any).
export default function ReadTracker({ storyId }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const vk = 'hh:v:' + storyId, rk = 'hh:r:' + storyId;
    if (!sessionStorage.getItem(vk)) { sessionStorage.setItem(vk, '1'); supabase.rpc('record_story_view', { p_story: storyId }).then(() => {}, () => {}); }
    let sent = !!sessionStorage.getItem(rk), max = 0, t = 0;
    const onScroll = () => {
      const art = document.querySelector('.prose'); if (!art) return;
      const r = art.getBoundingClientRect();
      const p = Math.max(0, Math.min(100, Math.round(((window.innerHeight - r.top) / (r.height || 1)) * 100)));
      setPct(p);
      if (p > max) max = p;
      if (!sent && max >= 90) {
        sent = true; sessionStorage.setItem(rk, '1');
        supabase.rpc('record_story_progress', { p_story: storyId, p_progress: 100 }).then(() => {}, () => {});
      }
    };
    const throttled = () => { if (!t) t = setTimeout(() => { t = 0; onScroll(); }, 150); };
    window.addEventListener('scroll', throttled, { passive: true }); onScroll();
    const flush = () => { if (!sent && max >= 25) supabase.rpc('record_story_progress', { p_story: storyId, p_progress: max }); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('scroll', throttled); window.removeEventListener('pagehide', flush); clearTimeout(t); flush(); };
  }, [storyId]);
  return <div className="progress-bar" style={{ width: pct + '%' }} role="progressbar" aria-label="Reading progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} />;
}
