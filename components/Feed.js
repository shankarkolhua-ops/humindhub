'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase, uploadMedia } from '../lib/supabase';
import { useAuth, canWrite } from '../lib/auth';
import { KINDS } from '../lib/config';
import PostCard from './PostCard';
import { JoinCard } from './JoinPrompt';

const DOC = /^(application\/|text\/plain)/;

// Shared feed for Learn, Notes (Learn posts that are notes or carry a document), Environment, Discussions.
export default function Feed({ kind, notes = false, title, intro }) {
  const K = KINDS[kind];
  const { user, profile, loading } = useAuth();
  const [posts, setPosts] = useState(null);
  const [marks, setMarks] = useState([]);
  const [q, setQ] = useState(''); const [cat, setCat] = useState(notes ? '' : '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    // Open to visitors. Wait for auth so members get one load that includes their own items.
    if (!K || loading) return;
    let query = supabase.from('posts').select('*, profiles!posts_user_id_fkey(username,name,avatar_url), likes(user_id), comments(count)').eq('kind', kind);
    if (notes) query = query.or('category.eq.Notes,media_type.like.application/*,media_type.eq.text/plain');
    const { data, error } = await query.order('created_at', { ascending: false }).limit(100);
    if (error) setErr(error.message); else setPosts(data);
    if (!user) { setMarks([]); return; }
    const { data: b } = await supabase.from('bookmarks').select('post_id').eq('user_id', user.id);
    setMarks((b || []).map((x) => x.post_id));
  }, [K, kind, notes, user, loading]);
  useEffect(() => { load(); }, [load]);

  async function publish(e) {
    e.preventDefault(); setErr('');
    const form = e.currentTarget, f = new FormData(form);
    const t = String(f.get('title')).trim(), body = String(f.get('body')).trim(), file = f.get('file');
    if (t.length < 3 || body.length < 10) return setErr('Add a title (3+ characters) and details (10+ characters).');
    if (notes && !(file && file.size)) return setErr('Attach the notes file (PDF, document, slides or image).');
    setBusy(true);
    try {
      let media = {};
      if (file && file.size) {
        const up = await uploadMedia(user.id, file, 'files', 25);
        media = { media_url: up.url, media_type: up.type, media_name: up.name };
      }
      const { error } = await supabase.from('posts').insert({ user_id: user.id, kind, category: notes ? 'Notes' : f.get('category'), title: t, body, area: (f.get('area') || '').trim() || null, ...media });
      if (error) throw error;
      form.reset(); setFormOpen(false); await load();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  if (!K) return <div className="empty">Page not found.</div>;
  const shown = (posts || []).filter((p) => (!cat || p.category === cat) && (!q || `${p.title} ${p.body} ${p.area || ''} ${p.media_name || ''}`.toLowerCase().includes(q.toLowerCase())));
  const canPost = canWrite(profile);
  return (
    <>
      <h1>{title || K.name}</h1>
      {intro && <p className="muted">{intro}</p>}
      {canPost ? (
        <details open={formOpen} onToggle={(e) => setFormOpen(e.currentTarget.open)}><summary>＋ {notes ? 'Share notes' : kind === 'env' ? 'New report' : 'New post'}</summary>
          <form onSubmit={publish}>
            <label htmlFor="ft">Title</label><input id="ft" name="title" maxLength={120} required placeholder={notes ? 'e.g. Organic chemistry — reaction mechanisms summary' : ''} />
            {!notes && <><label htmlFor="fc">Category</label><select id="fc" name="category">{K.cats.map((c) => <option key={c}>{c}</option>)}</select></>}
            {kind === 'env' && <><label htmlFor="fa">Area (optional)</label><input id="fa" name="area" placeholder="Neighbourhood or city — never an exact home address" maxLength={80} /></>}
            <label htmlFor="fb">{notes ? 'What do these notes cover?' : 'Details'}</label>
            <textarea id="fb" name="body" rows={4} maxLength={3000} placeholder={notes ? 'Subject, level, topics covered, source…' : K.hint} required />
            <label htmlFor="ff">{notes ? 'Notes file' : 'Attachment (optional)'}</label>
            <input id="ff" name="file" type="file" accept="image/*,video/mp4,video/webm,audio/*,application/pdf,.doc,.docx,.txt,.ppt,.pptx,.xls,.xlsx" />
            <p className="field-hint">Max 25 MB. Only share material you have the right to share.</p>
            {err && <div className="err" role="alert">{err}</div>}
            <button className="pri" disabled={busy}>{busy ? 'Publishing…' : 'Publish'}</button>
          </form>
        </details>
      ) : (profile || (!user && !loading)) && <JoinCard compact action={notes ? 'share notes' : kind === 'env' ? 'report problems' : 'post'} title={notes ? 'Share your notes' : kind === 'env' ? 'Report a problem near you' : 'Post a question or resource'} text="Reading is open to everyone. Join free or log in to post." />}
      <div className="row"><input placeholder="Filter this page…" aria-label="Filter posts" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 2, minWidth: 200 }} />
        {!notes && <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter by category" style={{ flex: 1, minWidth: 160 }}><option value="">All categories</option>{K.cats.map((c) => <option key={c}>{c}</option>)}</select>}</div>
      {err && !formOpen && <div className="err">{err}</div>}
      {posts === null ? <p className="small">Loading…</p>
        : shown.length ? shown.map((p) => <PostCard key={p.id} post={p} user={user} marked={marks.includes(p.id)} onChange={load} />)
        : <p className="empty">{posts.length ? 'Nothing matches.' : 'Nothing here yet. Be the first to share something useful.'}</p>}
    </>
  );
}
