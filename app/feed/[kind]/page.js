'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import { KINDS } from '../../../lib/config';
import PostCard from '../../../components/PostCard';

export default function Feed() {
  const { kind } = useParams();
  const K = KINDS[kind];
  const { user, profile } = useAuth();
  const [posts, setPosts] = useState(null);
  const [marks, setMarks] = useState([]);
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!K || !user) return;
    const { data, error } = await supabase.from('posts')
      .select('*, profiles(username,name,avatar_url), likes(user_id), comments(count)')
      .eq('kind', kind).order('created_at', { ascending: false }).limit(100);
    if (error) setErr(error.message); else setPosts(data);
    const { data: b } = await supabase.from('bookmarks').select('post_id').eq('user_id', user.id);
    setMarks((b || []).map((x) => x.post_id));
  }, [K, kind, user]);
  useEffect(() => { load(); }, [load]);

  async function publish(e) {
    e.preventDefault(); setErr('');
    const form = e.currentTarget, f = new FormData(form);
    const title = f.get('title').trim(), body = f.get('body').trim(), file = f.get('file');
    if (title.length < 3 || body.length < 10) return setErr('Add a title (3+ characters) and details (10+ characters).');
    setBusy(true);
    try {
      let media = {};
      if (file && file.size) {
        if (file.size > 25 * 1024 * 1024) throw new Error('File must be under 25 MB.');
        const path = `${user.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
        const { error: ue } = await supabase.storage.from('media').upload(path, file, { contentType: file.type || undefined });
        if (ue) throw ue;
        media = { media_url: supabase.storage.from('media').getPublicUrl(path).data.publicUrl, media_type: file.type, media_name: file.name };
      }
      const { error } = await supabase.from('posts').insert({ user_id: user.id, kind, category: f.get('category'), title, body, area: (f.get('area') || '').trim() || null, ...media });
      if (error) throw error;
      form.reset(); await load();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  if (!K) return <p>Page not found.</p>;
  const shown = (posts || []).filter((p) => (!cat || p.category === cat) && (!q || `${p.title} ${p.body} ${p.area || ''}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <h2>{K.name}</h2>
      <details><summary>＋ New {kind === 'env' ? 'report' : 'post'}</summary>
        <form onSubmit={publish}>
          <input name="title" placeholder="Title" maxLength={120} required />
          <select name="category">{K.cats.map((c) => <option key={c}>{c}</option>)}</select>
          {kind === 'env' && <input name="area" placeholder="Area, e.g. neighbourhood or city (optional, not an exact address)" maxLength={80} />}
          <textarea name="body" rows={4} maxLength={3000} placeholder={K.hint} required />
          <input name="file" type="file" accept="image/*,video/*,audio/*,application/pdf,.doc,.docx,.txt,.ppt,.pptx" />
          {err && <div className="err">{err}</div>}
          <button className="pri" disabled={busy}>{busy ? 'Publishing…' : 'Publish'}</button>
        </form>
      </details>
      <div className="row"><input placeholder="Filter this page…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{K.cats.map((c) => <option key={c}>{c}</option>)}</select></div>
      {posts === null ? <p className="small">Loading…</p>
        : shown.length ? shown.map((p) => <PostCard key={p.id} post={p} user={user} profile={profile} marked={marks.includes(p.id)} onChange={load} />)
        : <p className="small">{posts.length ? 'Nothing matches.' : 'No posts yet. Be the first to share something useful.'}</p>}
    </>
  );
}
