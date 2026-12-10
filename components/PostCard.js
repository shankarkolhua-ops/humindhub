'use client';
import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '../lib/supabase';
import { STATUS, ago } from '../lib/config';
import Avatar from './Avatar';

export default function PostCard({ post, user, profile, marked, onChange }) {
  const [open, setOpen] = useState(false);
  const [cs, setCs] = useState(null);
  const [txt, setTxt] = useState('');
  const [err, setErr] = useState('');
  const liked = post.likes.some((l) => l.user_id === user.id);
  const can = post.user_id === user.id || profile?.role === 'admin';
  const run = async (p) => { const { error } = await p; if (error) setErr(error.message); else { setErr(''); onChange(); } };

  const loadComments = async () => {
    const { data } = await supabase.from('comments').select('*, profiles(username,name,avatar_url)').eq('post_id', post.id).order('created_at');
    setCs(data || []);
  };
  const toggleComments = () => { const o = !open; setOpen(o); if (o) loadComments(); };
  const send = async () => {
    const body = txt.trim(); if (!body) return;
    const { error } = await supabase.from('comments').insert({ post_id: post.id, user_id: user.id, body });
    if (error) return setErr(error.message);
    setTxt(''); setErr(''); loadComments(); onChange();
  };
  const report = async () => {
    const reason = prompt('Why are you reporting this? (spam, abuse, copyright, misinformation…)');
    if (!reason || reason.trim().length < 3) return;
    const { error } = await supabase.from('reports').insert({ reporter_id: user.id, post_id: post.id, reason: reason.trim().slice(0, 300) });
    alert(error ? error.message : 'Thanks. Our moderators will review it.');
  };
  const t = post.media_type || '';
  return (
    <article className="card">
      <div className="meta row">
        <span className="tag">{post.category}</span>
        <Avatar p={post.profiles} size={20} />
        <Link href={`/u/${post.profiles?.username}`}>{post.profiles?.name}</Link>
        <span>· {ago(post.created_at)}{post.area ? ` · 📍 ${post.area}` : ''}</span>
        {post.kind === 'env' && (can
          ? <select style={{ width: 'auto', margin: 0 }} value={post.status} onChange={(e) => run(supabase.from('posts').update({ status: e.target.value }).eq('id', post.id))}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          : <span className="tag">{STATUS[post.status]}</span>)}
      </div>
      <h3>{post.title}</h3><p>{post.body}</p>
      {post.media_url && (t.startsWith('image/') ? <img className="pic" src={post.media_url} alt={post.media_name || ''} loading="lazy" />
        : t.startsWith('video/') ? <video className="pic" src={post.media_url} controls />
        : t.startsWith('audio/') ? <audio src={post.media_url} controls />
        : <a href={post.media_url} target="_blank" rel="noopener noreferrer">📎 {post.media_name || 'Download file'}</a>)}
      <div className="row">
        <button onClick={() => run(liked ? supabase.from('likes').delete().match({ post_id: post.id, user_id: user.id }) : supabase.from('likes').insert({ post_id: post.id, user_id: user.id }))}>{liked ? '♥' : '♡'} {post.likes.length}</button>
        <button onClick={toggleComments}>💬 {post.comments?.[0]?.count ?? 0}</button>
        <button onClick={() => run(marked ? supabase.from('bookmarks').delete().match({ post_id: post.id, user_id: user.id }) : supabase.from('bookmarks').insert({ post_id: post.id, user_id: user.id }))}>{marked ? '★ Saved' : '☆ Save'}</button>
        <button onClick={report}>⚑ Report</button>
        {can && <button className="dg" onClick={() => confirm('Delete this post?') && run(supabase.from('posts').delete().eq('id', post.id))}>Delete</button>}
      </div>
      {err && <div className="err">{err}</div>}
      {open && <div>
        {cs === null ? <p className="small">Loading…</p> : cs.map((c) => (
          <div className="cm" key={c.id}><span className="small">{c.profiles?.name} · {ago(c.created_at)}</span><p>{c.body}</p>
            {(c.user_id === user.id || profile?.role === 'admin') && <button className="dg" onClick={async () => { await supabase.from('comments').delete().eq('id', c.id); loadComments(); onChange(); }}>Delete</button>}</div>))}
        <div className="row"><input value={txt} maxLength={500} placeholder={post.kind === 'env' ? 'Suggest a solution or ask a question…' : 'Write a reply…'} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} /><button className="pri" onClick={send}>Reply</button></div>
      </div>}
    </article>
  );
}
