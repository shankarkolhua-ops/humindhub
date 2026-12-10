'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { useAuth, ROLES } from '../../../lib/auth';
import { CARD_COLS } from '../../../lib/stories';
import { fmtDate } from '../../../lib/config';
import Avatar from '../../../components/Avatar';
import PostCard from '../../../components/PostCard';
import StoryCard from '../../../components/story/StoryCard';
import ReportDialog from '../../../components/ReportDialog';

const PCOLS = 'id,username,name,bio,avatar_url,role,status,visibility,created_at';
// Explicit FK: likes and bookmarks also link posts to profiles (many-to-many), which makes a bare embed ambiguous.
const POST_SEL = '*, profiles!posts_user_id_fkey(username,name,avatar_url), likes(user_id), comments(count)';

export default function Profile() {
  const { username } = useParams();
  const router = useRouter();
  const { user, profile: me, loading } = useAuth();
  const [p, setP] = useState(undefined); const [tab, setTab] = useState('stories');
  const [posts, setPosts] = useState([]); const [stories, setStories] = useState([]); const [marks, setMarks] = useState([]); const [saved, setSaved] = useState([]);
  const [counts, setCounts] = useState({ followers: 0, following: 0 }); const [following, setFollowing] = useState(false);
  const [err, setErr] = useState(''); const [report, setReport] = useState(false);

  // Visitors who are not signed in see public profiles (header and published stories). Members-only
  // profiles, posts and actions need an account; the database enforces visibility either way.
  const load = useCallback(async () => {
    const { data: prof } = await supabase.from('profiles').select(PCOLS).eq('username', String(username).toLowerCase()).maybeSingle();
    setP(prof);
    if (!prof) return;
    const none = Promise.resolve({ data: [], count: 0 });
    const [a, b, c, d, e, f] = await Promise.all([
      user ? supabase.from('posts').select(POST_SEL).eq('user_id', prof.id).order('created_at', { ascending: false }).limit(50) : none,
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', prof.id),
      supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', prof.id),
      user ? supabase.from('follows').select('follower_id').eq('follower_id', user.id).eq('following_id', prof.id) : none,
      user ? supabase.from('bookmarks').select('post_id').eq('user_id', user.id) : none,
      supabase.from('stories').select(CARD_COLS).eq('user_id', prof.id).eq('status', 'published').order('published_at', { ascending: false }).limit(50),
    ]);
    setPosts(a.data || []); setStories(f.data || []); setCounts({ followers: b.count || 0, following: c.count || 0 }); setFollowing((d.data || []).length > 0);
    const ids = (e.data || []).map((x) => x.post_id); setMarks(ids);
    if (user && prof.id === user.id && ids.length) { const { data } = await supabase.from('posts').select(POST_SEL).in('id', ids); setSaved(data || []); } else setSaved([]);
  }, [user, username]);
  useEffect(() => { if (!loading) load(); }, [load, loading]);
  const needLogin = () => router.push('/login?next=' + encodeURIComponent('/u/' + username));

  async function follow() {
    if (!user) return needLogin();
    const q = following ? supabase.from('follows').delete().match({ follower_id: user.id, following_id: p.id }) : supabase.from('follows').insert({ follower_id: user.id, following_id: p.id });
    const { error } = await q; if (error) setErr(error.message); else load();
  }
  async function message() {
    if (!user) return needLogin();
    const { data, error } = await supabase.rpc('start_dm', { other: p.id });
    if (error) setErr(error.message); else router.push('/chat?c=' + data);
  }
  if (p === undefined) return <div className="loading">Loading…</div>;
  if (p === null) return (
    <div className="empty"><p>This profile doesn’t exist or isn’t available{user ? '' : ' to visitors. Its owner made it visible to members only'}.</p>
      {!user && <Link className="btn pri" href={'/login?next=' + encodeURIComponent('/u/' + username)}>Log in</Link>}</div>
  );
  const own = !!user && p.id === user.id;
  const St = ({ n, l }) => <div><b>{n}</b><div className="small">{l}</div></div>;
  const list = (arr) => arr.map((x) => <PostCard key={x.id} post={x} user={user} profile={me} marked={marks.includes(x.id)} onChange={load} />);
  return (
    <>
      <div className="box">
        <div className="row" style={{ gap: 18 }}><Avatar p={p} size={88} />
          <div className="stats"><St n={stories.length} l="stories" />{user && <St n={posts.length} l="posts" />}<St n={counts.followers} l="followers" /><St n={counts.following} l="following" /></div></div>
        <h2 style={{ marginBottom: 0 }}>{p.name} {p.role !== 'user' && <span className={'tag' + (p.role === 'contributor' ? '' : ' vi')}>{p.role === 'contributor' ? '✓ ' : ''}{ROLES[p.role]?.label}</span>}</h2>
        <div className="small">@{p.username} · joined {fmtDate(p.created_at)}{p.status === 'deactivated' ? ' · deactivated' : ''}</div>
        {p.bio && <p>{p.bio}</p>}
        {err && <div className="err">{err}</div>}
        {own ? <div className="row"><Link className="btn" href="/settings">Edit profile</Link><Link className="btn" href="/write">Your stories</Link></div>
          : <div className="row"><button className={following ? '' : 'pri'} onClick={follow}>{following ? 'Following' : 'Follow'}</button><button onClick={message}>Message</button><button className="ghost" onClick={() => (user ? setReport(true) : needLogin())}>Report</button></div>}
      </div>
      <div className="tabs"><button className={tab === 'stories' ? 'on' : ''} onClick={() => setTab('stories')}>Stories</button><button className={tab === 'posts' ? 'on' : ''} onClick={() => setTab('posts')}>Posts</button>
        {own && <button className={tab === 'saved' ? 'on' : ''} onClick={() => setTab('saved')}>Saved posts</button>}</div>
      {tab === 'stories' && (stories.length ? stories.map((s) => <StoryCard key={s.id} s={s} />) : <p className="empty">No published stories yet.</p>)}
      {tab === 'posts' && (!user ? <p className="empty"><Link href={'/login?next=' + encodeURIComponent('/u/' + username)}>Log in</Link> to see posts.</p>
        : posts.length ? list(posts) : <p className="empty">No posts yet.</p>)}
      {tab === 'saved' && own && (saved.length ? list(saved) : <p className="empty">Nothing saved yet.</p>)}
      {report && <ReportDialog type="profile" id={p.id} userId={user.id} onClose={() => setReport(false)} />}
    </>
  );
}
