'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import Avatar from '../../../components/Avatar';
import PostCard from '../../../components/PostCard';

export default function Profile() {
  const { username } = useParams();
  const router = useRouter();
  const { user, profile: me, refresh } = useAuth();
  const [p, setP] = useState(undefined);
  const [posts, setPosts] = useState([]); const [marks, setMarks] = useState([]); const [saved, setSaved] = useState([]);
  const [counts, setCounts] = useState({ followers: 0, following: 0 }); const [following, setFollowing] = useState(false);
  const [edit, setEdit] = useState(false); const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    const { data: prof } = await supabase.from('profiles').select('*').eq('username', username).maybeSingle();
    setP(prof);
    if (!prof) return;
    const sel = '*, profiles(username,name,avatar_url), likes(user_id), comments(count)';
    const [a, b, c, d, e] = await Promise.all([
      supabase.from('posts').select(sel).eq('user_id', prof.id).order('created_at', { ascending: false }),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', prof.id),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', prof.id),
      supabase.from('follows').select('follower_id').eq('follower_id', user.id).eq('following_id', prof.id),
      supabase.from('bookmarks').select('post_id').eq('user_id', user.id),
    ]);
    setPosts(a.data || []); setCounts({ followers: b.count || 0, following: c.count || 0 }); setFollowing((d.data || []).length > 0);
    const ids = (e.data || []).map((x) => x.post_id); setMarks(ids);
    if (prof.id === user.id && ids.length) { const { data } = await supabase.from('posts').select(sel).in('id', ids); setSaved(data || []); } else setSaved([]);
  }, [user, username]);
  useEffect(() => { load(); }, [load]);

  async function follow() {
    const q = following ? supabase.from('follows').delete().match({ follower_id: user.id, following_id: p.id }) : supabase.from('follows').insert({ follower_id: user.id, following_id: p.id });
    const { error } = await q; if (error) setErr(error.message); else load();
  }
  async function message() {
    const { data, error } = await supabase.rpc('start_dm', { other: p.id });
    if (error) setErr(error.message); else router.push('/chat?c=' + data);
  }
  async function save(e) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget), file = f.get('avatar');
    const upd = { name: f.get('name').trim(), username: f.get('username').trim().toLowerCase(), bio: f.get('bio').trim() };
    if (!/^[a-z0-9_]{3,20}$/.test(upd.username)) return setErr('Username: 3 to 20 letters, numbers or _.');
    if (file && file.size) {
      if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) return setErr('Choose an image under 5 MB.');
      const path = `${user.id}/avatar-${Date.now()}`;
      const { error: ue } = await supabase.storage.from('media').upload(path, file, { contentType: file.type });
      if (ue) return setErr(ue.message);
      upd.avatar_url = supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
    }
    const { error } = await supabase.from('profiles').update(upd).eq('id', user.id);
    if (error) return setErr(error.code === '23505' ? 'That username is taken.' : error.message);
    await refresh(); setEdit(false);
    if (upd.username !== username) router.replace('/u/' + upd.username); else load();
  }
  if (p === undefined) return <p>Loading…</p>;
  if (p === null) return <p>Profile not found.</p>;
  const own = p.id === user.id;
  const St = ({ n, l }) => <div><b>{n}</b><div className="small">{l}</div></div>;
  const list = (arr) => arr.map((x) => <PostCard key={x.id} post={x} user={user} profile={me} marked={marks.includes(x.id)} onChange={load} />);
  return (
    <>
      <div className="box">
        <div className="row"><Avatar p={p} size={84} /><div className="stats"><St n={posts.length} l="posts" /><St n={counts.followers} l="followers" /><St n={counts.following} l="following" /></div></div>
        <h3>{p.name}</h3><div className="small">@{p.username}</div><p>{p.bio}</p>
        {err && <div className="err">{err}</div>}
        {own ? <button onClick={() => setEdit(!edit)}>Edit profile</button>
          : <div className="row"><button className={following ? '' : 'pri'} onClick={follow}>{following ? 'Following' : 'Follow'}</button><button onClick={message}>Message</button></div>}
        {own && edit && <form onSubmit={save}>
          <input name="name" defaultValue={p.name} maxLength={40} required placeholder="Name" />
          <input name="username" defaultValue={p.username} maxLength={20} required placeholder="Username" autoCapitalize="none" />
          <textarea name="bio" defaultValue={p.bio} maxLength={200} rows={3} placeholder="Education and interests" />
          <div className="small">Profile photo</div><input name="avatar" type="file" accept="image/*" />
          <button className="pri">Save</button></form>}
      </div>
      <h3>Posts</h3>{posts.length ? list(posts) : <p className="small">No posts yet.</p>}
      {own && <><h3>Saved</h3>{saved.length ? list(saved) : <p className="small">Nothing saved yet.</p>}</>}
    </>
  );
}
