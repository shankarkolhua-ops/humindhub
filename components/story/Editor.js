'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import Youtube from '@tiptap/extension-youtube';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { supabase, uploadMedia, logEvent } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { StoryBody, safeHref, youtubeId } from '../../lib/storyRender';
import { mediaUrl } from '../../lib/urls';
import Icon from '../Icon';

const META = ['category', 'tags', 'seo_title', 'seo_description', 'ai_disclosure', 'original_confirmed', 'canonical_url', 'allow_comments', 'cover_url'];
const COLS = 'id,user_id,slug,title,subtitle,content,status,updated_at,word_count,' + META.join(',');
const AUTOSAVE_MS = 1500;
// Pasted HTML can carry pictures hosted elsewhere. They would never be published (lib/urls.js) and the
// CSP blocks them anyway, so drop them on paste rather than show a broken image. Upload is the way in.
const StoryImage = Image.extend({
  parseHTML() { return [{ tag: 'img[src]', getAttrs: (el) => (mediaUrl(el.getAttribute('src')) ? null : false) }]; },
});

export default function Editor({ id }) {
  const { user } = useAuth();
  const router = useRouter();
  const [story, setStory] = useState(null);       // last server copy
  const [title, setTitle] = useState(''); const [subtitle, setSubtitle] = useState('');
  const [meta, setMeta] = useState({});
  const [cats, setCats] = useState([]);
  const [save, setSave] = useState({ state: 'saved', at: null, msg: '' });
  const [preview, setPreview] = useState(false); const [panel, setPanel] = useState(false);
  const [recovered, setRecovered] = useState(null); const [err, setErr] = useState(''); const [loadErr, setLoadErr] = useState('');
  const [, force] = useState(0);
  const version = useRef(null); const dirty = useRef(false); const saving = useRef(false); const timer = useRef(null);
  const latest = useRef({}); const statusRef = useRef('draft'); const skipNext = useRef(false);
  const backupKey = 'hh:draft:' + id;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], defaultProtocol: 'https',
          isAllowedUri: (url) => !!safeHref(url) },
      }),
      StoryImage.configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
      Youtube.configure({ nocookie: true, controls: true, modestBranding: true }),
      Placeholder.configure({ placeholder: 'Tell your story…' }),
      CharacterCount,
    ],
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Story content', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: () => { markDirty(); force((n) => n + 1); },
    onSelectionUpdate: () => force((n) => n + 1),
  });

  // ---------- load ----------
  useEffect(() => {
    if (!user || !editor) return;
    let off = false;
    (async () => {
      const [{ data, error }, c] = await Promise.all([
        supabase.from('stories').select(COLS).eq('id', id).maybeSingle(),
        supabase.from('story_categories').select('slug,name').eq('active', true).order('sort'),
      ]);
      if (off) return;
      setCats(c.data || []);
      if (error || !data || data.user_id !== user.id) { setLoadErr(error?.message || 'Story not found.'); return; }
      skipNext.current = true;
      setStory(data); version.current = data.updated_at; statusRef.current = data.status;
      setTitle(data.title); setSubtitle(data.subtitle);
      setMeta(Object.fromEntries(META.map((k) => [k, data[k]])));
      editor.commands.setContent(data.content, { emitUpdate: false });
      try {
        const b = JSON.parse(localStorage.getItem(backupKey) || 'null');
        if (b && b.at > Date.parse(data.updated_at) && JSON.stringify(b.content) !== JSON.stringify(data.content)) setRecovered(b);
        else localStorage.removeItem(backupKey);
      } catch { localStorage.removeItem(backupKey); }
      setSave({ state: 'saved', at: data.updated_at, msg: '' });
    })();
    return () => { off = true; };
  }, [user, editor, id, backupKey]);

  // ---------- saving ----------
  const fields = useCallback(() => ({
    title: latest.current.title ?? '', subtitle: latest.current.subtitle ?? '',
    content: editor ? editor.getJSON() : undefined, ...latest.current.meta,
  }), [editor]);
  useEffect(() => { latest.current = { title, subtitle, meta }; }, [title, subtitle, meta]);

  const doSave = useCallback(async ({ force: f } = {}) => {
    if (!editor || !version.current) return false;
    if (statusRef.current === 'published' && !f) { setSave((s) => ({ ...s, state: 'local', msg: 'Changes kept on this device. Publish to update the live story.' })); return false; }
    if (saving.current) { dirty.current = true; return false; }
    saving.current = true; dirty.current = false;
    setSave((s) => ({ ...s, state: 'saving', msg: '' }));
    const body = fields();
    body.tags = Array.isArray(body.tags) ? body.tags : [];
    body.canonical_url = body.canonical_url?.trim() || null;
    body.cover_url = body.cover_url || null;
    const { data, error } = await supabase.from('stories').update(body).eq('id', id).eq('updated_at', version.current).select('updated_at,word_count,status');
    saving.current = false;
    if (error) {
      dirty.current = true;
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setSave((s) => ({ ...s, state: 'error', msg: offline ? 'Offline — will retry when you reconnect.' : error.message }));
      if (!offline) logEvent('api_error', 'story autosave: ' + error.message);
      return false;
    }
    if (!data?.length) { setSave((s) => ({ ...s, state: 'conflict', msg: 'This story was changed in another tab or device. Reload to get the latest version (your text is backed up on this device).' })); return false; }
    version.current = data[0].updated_at;
    setStory((s) => ({ ...s, ...body, updated_at: data[0].updated_at, word_count: data[0].word_count, status: data[0].status }));
    localStorage.removeItem(backupKey);
    setSave({ state: 'saved', at: data[0].updated_at, msg: '' });
    if (dirty.current) { clearTimeout(timer.current); timer.current = setTimeout(() => doSave(), AUTOSAVE_MS); }
    return true;
  }, [editor, fields, id, backupKey]);

  const markDirty = useCallback(() => {
    if (!version.current) return;
    dirty.current = true;
    try { localStorage.setItem(backupKey, JSON.stringify({ ...latest.current, content: editor?.getJSON(), at: Date.now() })); } catch { /* quota */ }
    setSave((s) => (s.state === 'conflict' ? s : { ...s, state: 'pending' }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => doSave(), AUTOSAVE_MS);
  }, [backupKey, doSave, editor]);

  useEffect(() => {
    if (!story) return;
    if (skipNext.current) { skipNext.current = false; return; }
    markDirty();
  }, [title, subtitle, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const flush = () => { if (dirty.current && document.visibilityState === 'hidden') doSave(); };
    const warn = (e) => { if (dirty.current && statusRef.current !== 'published') { e.preventDefault(); e.returnValue = ''; } };
    const online = () => { if (dirty.current) doSave(); };
    const key = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); doSave(); } };
    document.addEventListener('visibilitychange', flush); window.addEventListener('beforeunload', warn);
    window.addEventListener('online', online); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', online); window.removeEventListener('keydown', key); clearTimeout(timer.current); };
  }, [doSave]);

  // ---------- toolbar actions ----------
  const fileRef = useRef(null); const coverRef = useRef(null);
  async function insertImage(file) {
    setErr('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
      const up = await uploadMedia(user.id, file, 'stories', 10);
      const alt = (prompt('Describe the image for screen readers (alt text):') || '').slice(0, 300);
      editor.chain().focus().setImage({ src: up.url, alt }).run();
    } catch (x) { setErr(x.message); }
  }
  async function setCover(file) {
    setErr('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
      const up = await uploadMedia(user.id, file, 'stories', 10);
      setMeta((m) => ({ ...m, cover_url: up.url }));
    } catch (x) { setErr(x.message); }
  }
  function link() {
    const prev = editor.getAttributes('link').href || '';
    const url = prompt('Link URL (https://…). Leave empty to remove.', prev);
    if (url === null) return;
    if (!url.trim()) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
    const href = safeHref(/^[\w.-]+\.[a-z]{2,}/i.test(url.trim()) ? 'https://' + url.trim() : url.trim());
    if (!href) return setErr('Links must start with https://, http:// or mailto:');
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
  }
  function video() {
    const url = prompt('Paste a YouTube link:');
    if (!url) return;
    if (!youtubeId(url)) return setErr('Only YouTube links can be embedded.');
    editor.commands.setYoutubeVideo({ src: url.trim() });
  }

  // ---------- publish ----------
  async function publish() {
    setErr('');
    if (!meta.original_confirmed) return setErr('Confirm that you own the rights to this work.');
    while (saving.current) await new Promise((r) => setTimeout(r, 100));
    clearTimeout(timer.current);
    const ok = await doSave({ force: true });
    if (!ok) return setErr('Your latest changes could not be saved, so nothing was published. Resolve the message above and try again.');
    const { data: slug, error } = await supabase.rpc('publish_story', { p_id: id });
    if (error) return setErr(error.message);
    localStorage.removeItem(backupKey); dirty.current = false;
    router.push('/stories/' + slug);
  }
  async function unpublish() {
    if (!confirm('Unpublish this story? It will return to your drafts and disappear from Stories.')) return;
    const { error } = await supabase.rpc('unpublish_story', { p_id: id });
    if (error) return setErr(error.message);
    statusRef.current = 'draft'; setStory((s) => ({ ...s, status: 'draft' }));
    const { data } = await supabase.from('stories').select('updated_at').eq('id', id).single();
    version.current = data?.updated_at || version.current;
  }

  if (loadErr) return <div className="empty"><p>{loadErr}</p><Link href="/write" className="btn">Back to your stories</Link></div>;
  if (!story || !editor) return <div className="loading">Loading editor…</div>;

  const words = editor.storage.characterCount.words();
  const status = story.status;
  // preventDefault on mousedown keeps focus and selection in the editor, so typing continues where it was
  // (otherwise the button takes focus and the first keystrokes after a click are lost).
  const B = ({ on, cmd, label, icon, children, disabled }) => (
    <button type="button" className={on ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={cmd} aria-label={label} title={label} aria-pressed={on} disabled={disabled}>{icon ? <Icon name={icon} size={16} /> : children}</button>
  );
  const inTable = editor.isActive('table');
  const saveLabel = { saved: save.at ? `Saved ${new Date(save.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved',
    pending: 'Unsaved changes…', saving: 'Saving…', error: 'Not saved', conflict: 'Conflict', local: 'Saved on this device' }[save.state];

  return (
    <div className="article">
      <div className="editor-top">
        <Link href="/write" className="btn ghost">← Stories</Link>
        <span className={'tag' + (status === 'draft' ? ' warn' : status === 'removed' ? ' dg' : '')}>{status}</span>
        <span className={'save-state' + (['error', 'conflict'].includes(save.state) ? ' bad' : '')} role="status" aria-live="polite">{saveLabel}</span>
        <span className="sp" />
        <span className="small">{words} words · {Math.max(1, Math.ceil(words / 230))} min read</span>
        <button onClick={() => setPreview(!preview)} aria-pressed={preview}><Icon name="eye" size={16} /> {preview ? 'Edit' : 'Preview'}</button>
        {status !== 'removed' && <button className="pri" onClick={() => setPanel(true)}>{status === 'published' ? 'Publish changes' : 'Publish'}</button>}
      </div>
      {save.msg && <div className={'banner' + (save.state === 'local' ? '' : ' err')}>{save.msg}{save.state === 'conflict' && <button onClick={() => location.reload()}>Reload</button>}{save.state === 'error' && <button onClick={() => doSave()}>Retry</button>}</div>}
      {status === 'removed' && <div className="banner err">Moderators removed this story. You can edit it, but it cannot be republished unless an appeal succeeds. <Link href="/settings?tab=moderation">Appeal</Link></div>}
      {recovered && (
        <div className="banner warn">Found unsaved changes from {new Date(recovered.at).toLocaleString()} on this device.
          <span className="row"><button className="pri" onClick={() => { setTitle(recovered.title || ''); setSubtitle(recovered.subtitle || ''); if (recovered.meta) setMeta(recovered.meta); editor.commands.setContent(recovered.content); setRecovered(null); markDirty(); }}>Restore</button>
            <button onClick={() => { localStorage.removeItem(backupKey); setRecovered(null); }}>Discard</button></span></div>
      )}
      {err && <div className="banner err" role="alert">{err}<button className="ghost" onClick={() => setErr('')} aria-label="Dismiss">✕</button></div>}

      {preview ? (
        <div>
          <span className="tag">Preview</span>
          <h1 style={{ fontFamily: 'var(--serif)' }}>{title || 'Untitled'}</h1>
          {subtitle && <p className="sub muted" style={{ fontFamily: 'var(--serif)', fontSize: '1.25rem' }}>{subtitle}</p>}
          {mediaUrl(meta.cover_url) && <img className="cover-img" src={mediaUrl(meta.cover_url)} alt="" />}
          <StoryBody doc={editor.getJSON()} />
        </div>
      ) : (
        <>
          <textarea className="title-input" value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))} maxLength={150} rows={1} placeholder="Title" aria-label="Title" />
          <textarea className="subtitle-input" value={subtitle} onChange={(e) => setSubtitle(e.target.value.replace(/\n/g, ''))} maxLength={250} rows={1} placeholder="Subtitle (optional)" aria-label="Subtitle" />
          <div className="toolbar" role="toolbar" aria-label="Formatting">
            <B label="Heading" on={editor.isActive('heading', { level: 2 })} cmd={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>H2</B>
            <B label="Subheading" on={editor.isActive('heading', { level: 3 })} cmd={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>H3</B>
            <span className="sep" />
            <B label="Bold" on={editor.isActive('bold')} cmd={() => editor.chain().focus().toggleBold().run()}><b>B</b></B>
            <B label="Italic" on={editor.isActive('italic')} cmd={() => editor.chain().focus().toggleItalic().run()}><i>I</i></B>
            <B label="Underline" on={editor.isActive('underline')} cmd={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></B>
            <B label="Strikethrough" on={editor.isActive('strike')} cmd={() => editor.chain().focus().toggleStrike().run()}><s>S</s></B>
            <B label="Inline code" on={editor.isActive('code')} cmd={() => editor.chain().focus().toggleCode().run()} icon="code" />
            <B label="Link" on={editor.isActive('link')} cmd={link} icon="link" />
            <span className="sep" />
            <B label="Quote" on={editor.isActive('blockquote')} cmd={() => editor.chain().focus().toggleBlockquote().run()} icon="quote" />
            <B label="Bullet list" on={editor.isActive('bulletList')} cmd={() => editor.chain().focus().toggleBulletList().run()} icon="list" />
            <B label="Numbered list" on={editor.isActive('orderedList')} cmd={() => editor.chain().focus().toggleOrderedList().run()} icon="olist" />
            <B label="Code block" on={editor.isActive('codeBlock')} cmd={() => editor.chain().focus().toggleCodeBlock().run()}>{'{ }'}</B>
            <B label="Divider" cmd={() => editor.chain().focus().setHorizontalRule().run()}>―</B>
            <span className="sep" />
            <B label="Insert image" cmd={() => fileRef.current?.click()} icon="image" />
            <B label="Embed YouTube video" cmd={video} icon="video" />
            <B label="Insert table" cmd={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} icon="table" />
            {inTable && <>
              <B label="Add row" cmd={() => editor.chain().focus().addRowAfter().run()}>+Row</B>
              <B label="Add column" cmd={() => editor.chain().focus().addColumnAfter().run()}>+Col</B>
              <B label="Delete row" cmd={() => editor.chain().focus().deleteRow().run()}>−Row</B>
              <B label="Delete column" cmd={() => editor.chain().focus().deleteColumn().run()}>−Col</B>
              <B label="Delete table" cmd={() => editor.chain().focus().deleteTable().run()}>✕Table</B>
            </>}
            <span className="sep" />
            <B label="Undo" cmd={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>↶</B>
            <B label="Redo" cmd={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>↷</B>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) insertImage(f); }} />
          </div>
          <EditorContent editor={editor} />
        </>
      )}

      {panel && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="pub-title" onClick={(e) => e.target === e.currentTarget && setPanel(false)}>
          <div className="modal" style={{ width: 'min(640px, 100%)' }}>
            <h2 id="pub-title">{status === 'published' ? 'Update published story' : 'Ready to publish?'}</h2>
            <label>Cover image</label>
            {mediaUrl(meta.cover_url) && <img src={mediaUrl(meta.cover_url)} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 10 }} />}
            <div className="row"><button type="button" onClick={() => coverRef.current?.click()}><Icon name="image" size={16} /> {meta.cover_url ? 'Change cover' : 'Upload cover'}</button>
              {meta.cover_url && <button type="button" className="ghost" onClick={() => setMeta((m) => ({ ...m, cover_url: null }))}>Remove</button>}</div>
            <input ref={coverRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setCover(f); }} />
            <label htmlFor="cat">Category</label>
            <select id="cat" value={meta.category || ''} onChange={(e) => setMeta((m) => ({ ...m, category: e.target.value || null }))}>
              <option value="">Choose a category…</option>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
            <label htmlFor="tags">Tags (up to 5, comma separated)</label>
            <TagInput value={meta.tags || []} onChange={(tags) => setMeta((m) => ({ ...m, tags }))} />
            <label htmlFor="seot">SEO title <span className="small">({(meta.seo_title || '').length}/70)</span></label>
            <input id="seot" maxLength={70} value={meta.seo_title || ''} onChange={(e) => setMeta((m) => ({ ...m, seo_title: e.target.value }))} placeholder={title} />
            <label htmlFor="seod">SEO description <span className="small">({(meta.seo_description || '').length}/170)</span></label>
            <textarea id="seod" rows={2} maxLength={170} value={meta.seo_description || ''} onChange={(e) => setMeta((m) => ({ ...m, seo_description: e.target.value }))} placeholder={subtitle} />
            <fieldset style={{ border: 0, padding: 0, margin: '10px 0 0' }}>
              <legend className="small">How was AI involved?</legend>
              {[['none', 'No AI used'], ['assisted', 'AI-assisted (editing, outlining, research)'], ['generated', 'Substantially AI-generated']].map(([k, l]) => (
                <label key={k} className="inline"><input type="radio" name="ai" checked={meta.ai_disclosure === k} onChange={() => setMeta((m) => ({ ...m, ai_disclosure: k }))} />{l}</label>
              ))}
            </fieldset>
            <label htmlFor="canon">Originally published elsewhere? Canonical URL (optional)</label>
            <input id="canon" type="url" value={meta.canonical_url || ''} onChange={(e) => setMeta((m) => ({ ...m, canonical_url: e.target.value }))} placeholder="https://" />
            <label className="inline"><input type="checkbox" checked={!!meta.allow_comments} onChange={(e) => setMeta((m) => ({ ...m, allow_comments: e.target.checked }))} />Allow responses</label>
            <label className="inline"><input type="checkbox" checked={!!meta.original_confirmed} onChange={(e) => setMeta((m) => ({ ...m, original_confirmed: e.target.checked }))} />
              <span>I wrote this or have permission to publish it, and it follows the <Link href="/stories/guidelines" target="_blank">publishing guidelines</Link>. I keep ownership of my work.</span></label>
            {err && <div className="err" role="alert">{err}</div>}
            <div className="row" style={{ marginTop: 14 }}>
              <button className="pri" onClick={publish}>{status === 'published' ? 'Publish changes' : 'Publish now'}</button>
              <button className="ghost" onClick={() => setPanel(false)}>Keep editing</button>
              {status === 'published' && <button className="dg" onClick={unpublish}>Unpublish</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TagInput({ value, onChange }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => { setText(value.join(', ')); }, [value]);
  const commit = () => onChange(text.split(',').map((t) => t.trim().toLowerCase().replace(/\s+/g, '-')).filter((t) => /^[a-z0-9][a-z0-9-]{0,29}$/.test(t)).filter((t, i, a) => a.indexOf(t) === i).slice(0, 5));
  return <input id="tags" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} placeholder="e.g. biology, exam-tips" />;
}
