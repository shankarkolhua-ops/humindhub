'use client';
import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '../lib/supabase';
import { useAuth, canWrite } from '../lib/auth';
import { STATUS, ago } from '../lib/config';
import { mediaUrl } from '../lib/urls';
import Avatar from './Avatar';
import ReportDialog from './ReportDialog';
import { useJoinPrompt, JoinLine } from './JoinPrompt';

export default function PostCard({ post, user, marked, onChange }) {
  const { can, profile } = useAuth();
  const { ask } = useJoinPrompt();
  const me = user?.id || null; // null for visitors: they can read everything here, and actions ask them to join
  const writer = !!me && canWrite(profile); // approved and not suspended: may like and reply (saving and reporting need only an account)
  const [open, setOpen] = useState(false);
  const [cs, setCs] = useState(null);
  const [txt, setTxt] = useState('');
  const [err, setErr] = useState('');
  const [report, setReport] = useState(null);
  const liked = !!me && post.likes.some((l) => l.user_id === me);
  const own = !!me && post.user_id === me;
  const author = post.profiles; // null when the author's profile is members-only (for visitors), deactivated or banned
  const run = async (p) => { const { error } = await p; if (error) setErr(error.message); else { setErr(''); onChange(); } };

  const loadComments = async () => {
    const { data } = await supabase.from('comments').select('*, profiles!comments_user_id_fkey(username,name,avatar_url)').eq('post_id', post.id).order('created_at');
    setCs(data || []);
  };
  const toggleComments = () => { const o = !open; setOpen(o); if (o) loadComments(); };
  const send = async () => {
    const body = txt.trim(); if (!body) return;
    const { error } = await supabase.from('comments').insert({ post_id: post.id, user_id: me, body });
    if (error) return setErr(error.message);
    setTxt(''); setErr(''); loadComments(); onChange();
  };
  const moderate = async (type, id, hide) => {
    const reason = prompt(hide ? 'Reason for removing (shown to the author):' : 'Reason for restoring:');
    if (!reason || reason.trim().length < 5) return;
    const { error } = await supabase.rpc('mod_set_content', { p_type: type, p_id: id, p_hide: hide, p_reason: reason.trim() });
    if (error) setErr(error.message); else { onChange(); if (type === 'comment') loadComments(); }
  };
  const t = post.media_type || '';
  const media = mediaUrl(post.media_url); // never a raw API value: see lib/urls.js
  return (
    <article className="card">
      <div className="meta row">
        <span className="tag">{post.category}</span>
        <Avatar p={author} size={20} />
        {author ? <Link href={`/u/${author.username}`}>{author.name}</Link> : <span>A member</span>}
        <span>· {ago(post.created_at)}{post.area ? ` · 📍 ${post.area}` : ''}</span>
        {post.hidden && <span className="tag dg">Removed by moderators</span>}
        {post.kind === 'env' && (own
          ? <select style={{ width: 'auto', margin: 0 }} value={post.status} aria-label="Report status" onChange={(e) => run(supabase.from('posts').update({ status: e.target.value }).eq('id', post.id))}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          : <span className="tag">{STATUS[post.status]}</span>)}
      </div>
      <h3>{post.title}</h3><p>{post.body}</p>
      {media && (t.startsWith('image/') ? <img className="pic" src={media} alt={post.media_name || ''} loading="lazy" />
        : t.startsWith('video/') ? <video className="pic" src={media} controls preload="metadata" />
        : t.startsWith('audio/') ? <audio src={media} controls preload="metadata" />
        : <a href={media} target="_blank" rel="noopener noreferrer">📎 {post.media_name || 'Download file'}</a>)}
      <div className="row">
        <button aria-pressed={liked} onClick={() => (!writer && !liked ? ask('like posts') : run(liked ? supabase.from('likes').delete().match({ post_id: post.id, user_id: me }) : supabase.from('likes').insert({ post_id: post.id, user_id: me })))}>{liked ? '♥' : '♡'} {post.likes.length}</button>
        <button onClick={toggleComments} aria-expanded={open}>💬 {post.comments?.[0]?.count ?? 0}</button>
        <button aria-pressed={!!me && marked} onClick={() => (!me ? ask('save posts') : run(marked ? supabase.from('bookmarks').delete().match({ post_id: post.id, user_id: me }) : supabase.from('bookmarks').insert({ post_id: post.id, user_id: me })))}>{me && marked ? '★ Saved' : '☆ Save'}</button>
        {!own && <button className="ghost" onClick={() => (!me ? ask('report this post', { report: true }) : setReport({ type: 'post', id: post.id }))}>⚑ Report</button>}
        {own && <button className="dg" onClick={() => confirm('Delete this post?') && run(supabase.from('posts').delete().eq('id', post.id))}>Delete</button>}
        {!own && can('content.moderate') && <button className="dg" onClick={() => moderate('post', post.id, !post.hidden)}>{post.hidden ? 'Restore' : 'Remove'}</button>}
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      {open && <div>
        {cs === null ? <p className="small">Loading…</p> : cs.map((c) => (
          <div className="cm" key={c.id}><span className="small">{c.profiles?.name || 'A member'} · {ago(c.created_at)}{c.hidden ? ' · removed by moderators' : ''}</span><p>{c.body}</p>
            {me && <div className="row">
              {c.user_id === me && <button className="ghost dg" onClick={async () => { await supabase.from('comments').delete().eq('id', c.id); loadComments(); onChange(); }}>Delete</button>}
              {c.user_id !== me && <button className="ghost" onClick={() => setReport({ type: 'comment', id: c.id })}>Report</button>}
              {c.user_id !== me && can('content.moderate') && !c.hidden && <button className="ghost dg" onClick={() => moderate('comment', c.id, true)}>Remove</button>}
            </div>}</div>))}
        {cs && !cs.length && !me && <p className="small">No replies yet.</p>}
        {writer ? <div className="row"><input value={txt} maxLength={500} aria-label="Write a reply" placeholder={post.kind === 'env' ? 'Suggest a solution or ask a question…' : 'Write a reply…'} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} style={{ flex: 1 }} /><button className="pri" onClick={send}>Reply</button></div>
          : <JoinLine what="reply" />}
      </div>}
      {report && me && <ReportDialog type={report.type} id={report.id} userId={me} onClose={() => setReport(null)} />}
    </article>
  );
}
