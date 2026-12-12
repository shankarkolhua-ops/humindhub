'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ago } from '../../lib/config';
import Avatar from '../Avatar';
import ReportDialog from '../ReportDialog';
import { JoinLine } from '../JoinPrompt';

export default function StoryComments({ storyId, authorId, allow }) {
  const { user, profile, can } = useAuth();
  const [rows, setRows] = useState(null); const [text, setText] = useState(''); const [reply, setReply] = useState(null);
  const [err, setErr] = useState(''); const [report, setReport] = useState(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('story_comments').select('id,parent_id,body,hidden,created_at,edited_at,user_id,profiles!story_comments_user_id_fkey(username,name,avatar_url,role)')
      .eq('story_id', storyId).order('created_at').limit(500);
    if (error) setErr(error.message); setRows(data || []);
  }, [storyId]);
  useEffect(() => { load(); }, [load]);

  async function send(e) {
    e.preventDefault(); setErr('');
    const body = text.trim(); if (!body) return;
    setBusy(true);
    const { error } = await supabase.from('story_comments').insert({ story_id: storyId, user_id: user.id, body, parent_id: reply?.id || null });
    setBusy(false);
    if (error) return setErr(error.message);
    setText(''); setReply(null); load();
  }
  const del = async (c) => { if (!confirm('Delete this comment?')) return; await supabase.from('story_comments').delete().eq('id', c.id); load(); };
  const hide = async (c) => {
    const reason = prompt('Reason for hiding this comment:'); if (!reason || reason.trim().length < 5) return;
    const { error } = await supabase.rpc('mod_set_content', { p_type: 'story_comment', p_id: c.id, p_hide: true, p_reason: reason.trim() });
    if (error) setErr(error.message); load();
  };
  const top = (rows || []).filter((c) => !c.parent_id);
  const replies = (id) => (rows || []).filter((c) => c.parent_id === id);
  const C = ({ c, isReply }) => (
    <div className={isReply ? 'cm' : ''} style={{ marginTop: 12 }}>
      <div className="byline"><Avatar p={c.profiles} size={24} />{c.profiles ? <Link href={`/u/${c.profiles.username}`}>{c.profiles.name}</Link> : <span>A member</span>}
        {c.user_id === authorId && <span className="tag">Author</span>}<span className="small">{ago(c.created_at)}{c.edited_at ? ' · edited' : ''}</span>
        {c.hidden && <span className="tag dg">Hidden by moderators</span>}</div>
      <p style={{ whiteSpace: 'pre-wrap', margin: '4px 0 2px 34px' }}>{c.body}</p>
      <div className="row small" style={{ marginLeft: 30 }}>
        {user && allow && !isReply && <button className="ghost small" onClick={() => setReply(c)}>Reply</button>}
        {user && c.user_id === user.id && <button className="ghost small" onClick={() => del(c)}>Delete</button>}
        {user && c.user_id !== user.id && <button className="ghost small" onClick={() => setReport(c.id)}>Report</button>}
        {can('content.moderate') && c.user_id !== user?.id && !c.hidden && <button className="ghost small dg" onClick={() => hide(c)}>Hide</button>}
      </div>
    </div>
  );
  return (
    <section aria-labelledby="comments" style={{ marginTop: 24 }}>
      <h2 id="comments">Responses {rows ? `(${rows.length})` : ''}</h2>
      {!allow ? <p className="small">The author has turned off responses.</p> : user ? (
        profile?.status === 'active' ? (
          <form onSubmit={send}>
            {reply && <div className="small">Replying to {reply.profiles?.name} · <button type="button" className="ghost small" onClick={() => setReply(null)}>cancel</button></div>}
            <textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Share a thoughtful response…" aria-label="Your response" />
            <button className="pri" disabled={busy || !text.trim()}>{busy ? 'Posting…' : 'Respond'}</button>
          </form>) : <p className="small">Your account can’t post responses right now.</p>
      ) : <JoinLine what="respond" />}
      {err && <div className="err">{err}</div>}
      {rows === null ? <p className="small">Loading…</p> : top.map((c) => <div key={c.id}><C c={c} />{replies(c.id).map((r) => <C key={r.id} c={r} isReply />)}</div>)}
      {report && user && <ReportDialog type="story_comment" id={report} userId={user.id} onClose={() => setReport(null)} />}
    </section>
  );
}
