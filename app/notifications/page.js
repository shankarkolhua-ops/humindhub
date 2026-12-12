'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ago } from '../../lib/config';
import Avatar from '../../components/Avatar';

const TEXT = {
  follow: 'started following you', comment: 'commented on your post', story_comment: 'responded to your story',
  reply: 'replied to your response', recommend: 'recommended your story', moderation: 'Moderation notice', appeal: 'Appeal update',
  account: 'Account update',
};
function href(n) {
  if (n.type === 'follow') return n.actor ? `/u/${n.actor.username}` : null;
  if (n.target_type === 'story' && n.target_id) return `/stories/${n.target_id}`;
  if (n.type === 'comment') return '/feed/learn';
  if (n.type === 'moderation' || n.type === 'appeal') return '/settings?tab=moderation';
  return null;
}
export default function Notifications() {
  const { user } = useAuth();
  const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('notifications').select('id,type,target_type,target_id,preview,read_at,created_at,actor:profiles!notifications_actor_id_fkey(username,name,avatar_url)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) setErr(error.message); setRows(data || []);
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  async function readAll() {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).eq('user_id', user.id);
    window.dispatchEvent(new Event('hh:notifications')); load();
  }
  async function read(n) {
    if (n.read_at) return;
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    window.dispatchEvent(new Event('hh:notifications'));
  }
  const unread = (rows || []).filter((n) => !n.read_at).length;
  return (
    <>
      <div className="row between"><h1>Notifications</h1>{unread > 0 && <button onClick={readAll}>Mark all as read</button>}</div>
      {err && <div className="err">{err}</div>}
      {rows === null ? <p className="small">Loading…</p> : !rows.length ? <p className="empty">You’re all caught up.</p> : rows.map((n) => {
        const h = href(n);
        const body = (
          <div className="li" style={{ background: n.read_at ? undefined : 'var(--ac2)' }} onClick={() => read(n)}>
            {n.actor ? <Avatar p={n.actor} size={36} /> : <span className="av" style={{ width: 36, height: 36 }}>!</span>}
            <div style={{ flex: 1 }}>
              <div>{n.actor && <b>{n.actor.name} </b>}{TEXT[n.type]}</div>
              {n.preview && <div className="small">“{n.preview}”</div>}
              <div className="small">{ago(n.created_at)}</div>
            </div>
            {!n.read_at && <span className="badge" aria-label="unread">new</span>}
          </div>
        );
        return h ? <Link key={n.id} href={h} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : <div key={n.id}>{body}</div>;
      })}
    </>
  );
}
