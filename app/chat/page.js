'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ago, clean } from '../../lib/config';
import Avatar from '../../components/Avatar';

const mentions = (s) => s.split(/(@\w+)/g).map((x, i) => (x[0] === '@' && x.length > 1 ? <b key={i} style={{ color: 'var(--ac)' }}>{x}</b> : x));

export default function Chat() {
  const { user } = useAuth();
  const router = useRouter();
  const [convs, setConvs] = useState([]); const [cur, setCur] = useState(null);
  const [msgs, setMsgs] = useState([]); const [txt, setTxt] = useState('');
  const [q, setQ] = useState(''); const [found, setFound] = useState([]); const [err, setErr] = useState('');
  const end = useRef(null);

  const loadConvs = useCallback(async () => {
    const { data: mine } = await supabase.from('members').select('conversation_id, conversations(id,name,is_group)').eq('user_id', user.id);
    const dmIds = (mine || []).filter((m) => !m.conversations.is_group).map((m) => m.conversation_id);
    const peers = {};
    if (dmIds.length) {
      const { data: o } = await supabase.from('members').select('conversation_id, profiles(username,name,avatar_url)').in('conversation_id', dmIds).neq('user_id', user.id);
      (o || []).forEach((x) => { peers[x.conversation_id] = x.profiles; });
    }
    const list = (mine || []).map((m) => ({ id: m.conversation_id, group: m.conversations.is_group, title: m.conversations.is_group ? m.conversations.name : peers[m.conversation_id]?.name || 'Chat', peer: peers[m.conversation_id] }));
    list.sort((a, b) => (b.group - a.group) || a.title.localeCompare(b.title));
    setConvs(list);
    const c = new URLSearchParams(location.search).get('c');
    if (c) setCur((old) => old || list.find((x) => x.id === c) || null);
  }, [user]);
  useEffect(() => { if (user) loadConvs(); }, [user, loadConvs]);

  const loadMsgs = useCallback(async () => {
    if (!cur) return;
    const { data } = await supabase.from('messages').select('*, profiles(username,name,avatar_url)').eq('conversation_id', cur.id).order('created_at', { ascending: false }).limit(100);
    setMsgs((data || []).reverse());
  }, [cur]);
  useEffect(() => {
    if (!cur) return;
    loadMsgs();
    const ch = supabase.channel('m-' + cur.id).on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + cur.id }, () => loadMsgs()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [cur, loadMsgs]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => {
    const s = clean(q);
    if (s.length < 2) { setFound([]); return; }
    supabase.from('profiles').select('id,username,name,avatar_url').or(`username.ilike.%${s}%,name.ilike.%${s}%`).neq('id', user.id).limit(10).then(({ data }) => setFound(data || []));
  }, [q, user]);

  async function startDm(id) {
    const { data, error } = await supabase.rpc('start_dm', { other: id });
    if (error) return setErr(error.message);
    setQ(''); await loadConvs(); router.replace('/chat?c=' + data);
    const { data: pr } = await supabase.from('profiles').select('username,name,avatar_url').eq('id', id).single();
    setCur({ id: data, group: false, title: pr?.name || 'Chat', peer: pr });
  }
  async function send() {
    const body = txt.trim(); if (!body || !cur) return;
    const { error } = await supabase.from('messages').insert({ conversation_id: cur.id, user_id: user.id, body });
    if (error) return setErr(error.message);
    setTxt(''); setErr(''); loadMsgs();
  }
  const edit = async (m) => { const v = prompt('Edit message', m.body); if (v && v.trim()) { await supabase.from('messages').update({ body: v.trim().slice(0, 1000), edited: true }).eq('id', m.id); loadMsgs(); } };
  const del = async (m) => { await supabase.from('messages').delete().eq('id', m.id); loadMsgs(); };

  if (!cur) return (
    <>
      <h2>Chat</h2>
      <input placeholder="Search people to message…" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <div className="err">{err}</div>}
      {q ? (found.length ? found.map((x) => <div className="li" key={x.id} onClick={() => startDm(x.id)}><Avatar p={x} size={40} /><div><b>{x.name}</b><div className="small">@{x.username}</div></div></div>) : <p className="small">No people found.</p>)
        : <>
            <div className="small">GROUPS</div>
            {convs.filter((c) => c.group).map((c) => <div className="li" key={c.id} onClick={() => setCur(c)}><span className="av" style={{ width: 40, height: 40 }}>#</span><b>{c.title}</b></div>)}
            <div className="small">DIRECT MESSAGES</div>
            {convs.filter((c) => !c.group).map((c) => <div className="li" key={c.id} onClick={() => setCur(c)}><Avatar p={c.peer} size={40} /><b>{c.title}</b></div>)}
            {!convs.some((c) => !c.group) && <p className="small">No direct messages yet. Search for a person above to start one.</p>}
          </>}
    </>
  );
  return (
    <>
      <div className="row"><button onClick={() => { setCur(null); setMsgs([]); router.replace('/chat'); }}>←</button>{!cur.group && <Avatar p={cur.peer} size={32} />}<b>{cur.group ? '# ' : ''}{cur.title}</b></div>
      <div className="msgs">
        {msgs.length ? msgs.map((m) => (
          <div key={m.id} className={'m' + (m.user_id === user.id ? ' me' : '')}>
            <div className="small">{m.profiles?.name} · {ago(m.created_at)}{m.edited ? ' (edited)' : ''}</div>
            <div>{mentions(m.body)}</div>
            {m.user_id === user.id && <div className="small"><a href="#" onClick={(e) => { e.preventDefault(); edit(m); }}>edit</a> · <a href="#" onClick={(e) => { e.preventDefault(); del(m); }}>delete</a></div>}
          </div>)) : <p className="small">No messages yet. Say hello!</p>}
        <div ref={end} />
      </div>
      {err && <div className="err">{err}</div>}
      <div className="row"><input value={txt} maxLength={1000} placeholder="Message… use @name to mention" onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} /><button className="pri" onClick={send}>Send</button></div>
    </>
  );
}
