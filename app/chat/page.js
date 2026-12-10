'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase, logEvent } from '../../lib/supabase';
import { stripImageMetadata } from '../../lib/images';
import { useAuth } from '../../lib/auth';
import { ago, clean, fmtBytes } from '../../lib/config';
import Avatar from '../../components/Avatar';
import Icon from '../../components/Icon';

// Messages: direct messages and study-group rooms. Text and attachments are readable only by the
// conversation's members (row-level security on messages, and a private storage bucket whose
// policy checks membership). Files are shown through signed links that expire after an hour.
const MAX_MB = 25;
const VOICE_MAX_S = 300;
const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,audio/mpeg,audio/mp4,audio/webm,audio/ogg,application/pdf,text/plain,.doc,.docx,.ppt,.pptx,.xls,.xlsx';
const mentions = (s) => s.split(/(@\w+)/g).map((x, i) => (x[0] === '@' && x.length > 1 ? <b key={i} style={{ color: 'var(--ac)' }}>{x}</b> : x));
const baseType = (t) => (t || '').split(';')[0].trim();

export default function Chat() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const [convs, setConvs] = useState(null); const [cur, setCur] = useState(null);
  const [msgs, setMsgs] = useState([]); const [urls, setUrls] = useState({});
  const [txt, setTxt] = useState(''); const [file, setFile] = useState(null); const [busy, setBusy] = useState(false);
  const [q, setQ] = useState(''); const [found, setFound] = useState([]); const [err, setErr] = useState('');
  const end = useRef(null); const fileRef = useRef(null);

  const loadConvs = useCallback(async () => {
    const { data: mine, error } = await supabase.from('members').select('conversation_id, conversations(id,name,is_group)').eq('user_id', user.id);
    if (error) { setErr(error.message); setConvs([]); return; }
    const dmIds = (mine || []).filter((m) => !m.conversations.is_group).map((m) => m.conversation_id);
    const peers = {};
    if (dmIds.length) {
      const { data: o } = await supabase.from('members').select('conversation_id, profiles!members_user_id_fkey(username,name,avatar_url)').in('conversation_id', dmIds).neq('user_id', user.id);
      (o || []).forEach((x) => { peers[x.conversation_id] = x.profiles; });
    }
    const list = (mine || []).map((m) => ({ id: m.conversation_id, group: m.conversations.is_group,
      title: m.conversations.is_group ? m.conversations.name : peers[m.conversation_id]?.name || 'Former member', peer: peers[m.conversation_id] }));
    list.sort((a, b) => (b.group - a.group) || a.title.localeCompare(b.title));
    setConvs(list);
    const c = new URLSearchParams(location.search).get('c');
    if (c) setCur((old) => old || list.find((x) => x.id === c) || null);
  }, [user]);
  useEffect(() => { if (user) loadConvs(); }, [user, loadConvs]);

  const loadMsgs = useCallback(async () => {
    if (!cur) return;
    const { data, error } = await supabase.from('messages')
      .select('id,user_id,body,edited,created_at,attachment_path,attachment_type,attachment_name,attachment_size,profiles!messages_user_id_fkey(username,name,avatar_url)')
      .eq('conversation_id', cur.id).order('created_at', { ascending: false }).limit(100);
    if (error) return setErr(error.message);
    const rows = (data || []).reverse();
    setMsgs(rows);
    // Sign links for attachments not signed yet (one request for all of them).
    setUrls((have) => {
      const need = rows.map((m) => m.attachment_path).filter((p) => p && !have[p]);
      if (need.length) {
        supabase.storage.from('chat').createSignedUrls(need, 3600).then(({ data: signed }) => {
          if (signed) setUrls((u) => ({ ...u, ...Object.fromEntries(signed.filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])) }));
        });
      }
      return have;
    });
  }, [cur]);
  useEffect(() => {
    if (!cur) return;
    setMsgs([]); loadMsgs();
    // Realtime cannot filter DELETE events (they carry only the deleted row's id), so deletes are
    // matched against the messages on screen.
    const ch = supabase.channel('m-' + cur.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + cur.id }, () => loadMsgs())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + cur.id }, () => loadMsgs())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (p) => {
        const id = p.old?.id;
        if (id) setMsgs((ms) => (ms.some((m) => m.id === id) ? ms.filter((m) => m.id !== id) : ms));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [cur, loadMsgs]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => {
    const s = clean(q);
    if (s.length < 2) { setFound([]); return; }
    const t = setTimeout(() => supabase.from('profiles').select('id,username,name,avatar_url').or(`username.ilike.%${s}%,name.ilike.%${s}%`)
      .neq('id', user.id).limit(10).then(({ data }) => setFound(data || [])), 200);
    return () => clearTimeout(t);
  }, [q, user]);

  const open = (c) => { setErr(''); setTxt(''); setFile(null); setCur(c); router.replace('/chat?c=' + c.id); };
  const close = () => { setCur(null); setMsgs([]); setFile(null); setErr(''); router.replace('/chat'); };

  async function startDm(id) {
    setErr('');
    const { data, error } = await supabase.rpc('start_dm', { other: id });
    if (error) return setErr(error.message);
    setQ('');
    const { data: pr } = await supabase.from('profiles').select('username,name,avatar_url').eq('id', id).single();
    await loadConvs();
    open({ id: data, group: false, title: pr?.name || 'Chat', peer: pr });
  }

  function pick(f) {
    setErr('');
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) return setErr(`Files must be under ${MAX_MB} MB.`);
    setFile(f);
  }

  async function send(e) {
    e?.preventDefault();
    const body = txt.trim();
    if ((!body && !file) || !cur || busy) return;
    setBusy(true); setErr('');
    let path = null;
    try {
      const row = { conversation_id: cur.id, user_id: user.id, body };
      if (file) {
        const up = await stripImageMetadata(file);   // photos lose GPS/device metadata before leaving the device
        if (up.size > MAX_MB * 1024 * 1024) throw new Error(`Files must be under ${MAX_MB} MB.`);
        const safe = up.name.replace(/[^\w.-]/g, '_').slice(-80) || 'file';
        path = `${cur.id}/${user.id}/${crypto.randomUUID()}-${safe}`;
        const type = baseType(up.type) || 'application/octet-stream';
        const { error: upErr } = await supabase.storage.from('chat').upload(path, up, { contentType: type });
        if (upErr) { logEvent('upload_failed', 'chat: ' + upErr.message); throw new Error(upErr.message); }
        Object.assign(row, { attachment_path: path, attachment_type: type, attachment_name: up.name.slice(0, 200), attachment_size: up.size });
      }
      const { error } = await supabase.from('messages').insert(row);
      if (error) throw error;
      path = null; setTxt(''); setFile(null); await loadMsgs();
    } catch (x) {
      setErr(x.message);
      if (path) supabase.storage.from('chat').remove([path]).then(() => {}, () => {});   // don't leave an orphaned file
    }
    setBusy(false);
  }
  const edit = async (m) => {
    const v = prompt('Edit message', m.body);
    if (v === null || (!v.trim() && !m.attachment_path)) return;
    const { error } = await supabase.from('messages').update({ body: v.trim().slice(0, 1000), edited: true }).eq('id', m.id);
    if (error) setErr(error.message); else loadMsgs();
  };
  const del = async (m) => {
    if (!confirm('Delete this message for everyone?')) return;
    if (m.attachment_path) await supabase.storage.from('chat').remove([m.attachment_path]);
    const { error } = await supabase.from('messages').delete().eq('id', m.id);
    if (error) setErr(error.message); else loadMsgs();
  };

  if (!user || convs === null) return <div className="loading">Loading…</div>;
  const canWrite = profile?.status === 'active';

  if (!cur) return (
    <>
      <h1>Messages</h1>
      <label htmlFor="who">Start a conversation</label>
      <input id="who" type="search" placeholder="Search people by name or username…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {err && <div className="err" role="alert">{err}</div>}
      {q ? (
        clean(q).length < 2 ? <p className="small">Type at least 2 characters.</p>
          : found.length ? <ul className="plain">{found.map((x) => (
            <li key={x.id}><button className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => startDm(x.id)} aria-label={`Message ${x.name} (@${x.username})`}>
              <Avatar p={x} size={40} /><span><b>{x.name}</b><span className="small" style={{ display: 'block' }}>@{x.username}</span></span></button></li>))}</ul>
          : <p className="small">No people found.</p>
      ) : (
        <>
          <h2 className="small" style={{ marginTop: 18 }}>STUDY GROUPS</h2>
          {convs.some((c) => c.group) ? <ul className="plain">{convs.filter((c) => c.group).map((c) => (
            <li key={c.id}><button className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => open(c)}><span className="av" style={{ width: 40, height: 40 }} aria-hidden="true">#</span><b>{c.title}</b></button></li>))}</ul>
            : <p className="small">You haven’t joined a group yet. <Link href="/groups">Browse study groups</Link></p>}
          <h2 className="small" style={{ marginTop: 18 }}>DIRECT MESSAGES</h2>
          {convs.some((c) => !c.group) ? <ul className="plain">{convs.filter((c) => !c.group).map((c) => (
            <li key={c.id}><button className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => open(c)}><Avatar p={c.peer} size={40} /><b>{c.title}</b></button></li>))}</ul>
            : <p className="small">No direct messages yet. Search for a person above to start one.</p>}
        </>
      )}
      <p className="field-hint" style={{ marginTop: 18 }}>Messages and files are visible only to the people in the conversation — HumindHub staff cannot read them. They are not end-to-end encrypted. <Link href="/privacy">Privacy policy</Link></p>
    </>
  );

  return (
    <>
      <div className="row">
        <button className="icon-btn" onClick={close} aria-label="Back to conversations">←</button>
        {!cur.group && <Avatar p={cur.peer} size={32} />}
        <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{cur.group ? '# ' : ''}{cur.title}</h1>
      </div>
      <div className="msgs" role="log" aria-live="polite" aria-label={`Messages in ${cur.title}`}>
        {msgs.length ? msgs.map((m) => (
          <div key={m.id} className={'m' + (m.user_id === user.id ? ' me' : '')}>
            <div className="small">{m.profiles?.name || 'Former member'} · <time dateTime={m.created_at}>{ago(m.created_at)}</time>{m.edited ? ' (edited)' : ''}</div>
            {m.attachment_path && <Attachment m={m} url={urls[m.attachment_path]} />}
            {m.body && <div>{mentions(m.body)}</div>}
            {m.user_id === user.id && (
              <div className="row small" style={{ gap: 4 }}>
                <button className="ghost small" onClick={() => edit(m)} aria-label="Edit message">Edit</button>
                <button className="ghost small" onClick={() => del(m)} aria-label="Delete message">Delete</button>
              </div>)}
          </div>)) : <p className="small">No messages yet. Say hello!</p>}
        <div ref={end} />
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      {canWrite ? (
        <form onSubmit={send}>
          {file && (
            <div className="row small" style={{ margin: '6px 0' }}>
              <span className="tag">{file.type.startsWith('audio/') ? '🎙 Voice note' : '📎 ' + file.name} · {fmtBytes(file.size)}</span>
              {file.type.startsWith('audio/') && <AudioPreview file={file} />}
              <button type="button" className="ghost small" onClick={() => setFile(null)}>Remove</button>
            </div>)}
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach a file" title="Attach a file" disabled={busy}><Icon name="clip" /></button>
            <Recorder onDone={pick} disabled={busy || !!file} onError={setErr} />
            <label htmlFor="msg" className="sr">Message</label>
            <input id="msg" value={txt} maxLength={1000} placeholder="Message… use @name to mention" onChange={(e) => setTxt(e.target.value)} style={{ flex: 1, margin: 0 }} autoComplete="off" />
            <button className="pri" disabled={busy || (!txt.trim() && !file)}>{busy ? 'Sending…' : 'Send'}</button>
          </div>
          <input ref={fileRef} type="file" accept={ACCEPT} hidden data-testid="chat-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pick(f); }} />
        </form>
      ) : <p className="small">Your account can’t send messages right now.</p>}
    </>
  );
}

function Attachment({ m, url }) {
  const t = m.attachment_type || '';
  if (!url) return <div className="small">📎 {m.attachment_name} · loading…</div>;
  if (t.startsWith('image/')) return <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={m.attachment_name} style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 10, display: 'block' }} loading="lazy" /></a>;
  if (t.startsWith('audio/')) return <audio controls preload="metadata" src={url} aria-label={`Voice note or audio: ${m.attachment_name}`} style={{ maxWidth: '100%' }} />;
  if (t.startsWith('video/')) return <video controls preload="metadata" src={url} style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 10 }} />;
  return <a href={url} target="_blank" rel="noopener noreferrer" download={m.attachment_name}>📎 {m.attachment_name} <span className="small">({fmtBytes(m.attachment_size)})</span></a>;
}

function AudioPreview({ file }) {
  const [src, setSrc] = useState('');
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u); }, [file]);
  return src ? <audio controls src={src} style={{ height: 32 }} aria-label="Preview voice note" /> : null;
}

// Voice notes with the browser's MediaRecorder; the recording stays on the device until you press Send.
function Recorder({ onDone, onError, disabled }) {
  const [rec, setRec] = useState(null); const [secs, setSecs] = useState(0);
  const stopRef = useRef(null);
  useEffect(() => () => stopRef.current?.(true), []);
  async function start() {
    onError('');
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return onError('Voice notes are not supported in this browser.');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return onError('Microphone access was blocked. Allow it in your browser settings to record a voice note.'); }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = []; let cancelled = false; let n = 0;
    const timer = setInterval(() => { n += 1; setSecs(n); if (n >= VOICE_MAX_S) mr.stop(); }, 1000);
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); setRec(null); setSecs(0);
      if (cancelled || !chunks.length) return;
      const mime = baseType(mr.mimeType || type) || 'audio/webm';
      const ext = mime === 'audio/mp4' ? 'm4a' : mime === 'audio/ogg' ? 'ogg' : 'webm';
      onDone(new File(chunks, `voice-note-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`, { type: mime }));
    };
    stopRef.current = (cancel) => { cancelled = !!cancel; if (mr.state !== 'inactive') mr.stop(); };
    mr.start(); setRec(mr);
  }
  if (rec) return (
    <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
      <span className="tag dg" role="status">● {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
      <button type="button" className="icon-btn" onClick={() => stopRef.current?.(false)} aria-label="Stop recording" title="Stop recording"><Icon name="stop" /></button>
      <button type="button" className="ghost small" onClick={() => stopRef.current?.(true)}>Cancel</button>
    </span>
  );
  return <button type="button" className="icon-btn" onClick={start} disabled={disabled} aria-label="Record a voice note" title="Record a voice note"><Icon name="mic" /></button>;
}
