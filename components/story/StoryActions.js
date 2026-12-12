'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { useAuth, canWrite } from '../../lib/auth';
import Icon from '../Icon';
import ReportDialog from '../ReportDialog';
import { useJoinPrompt } from '../JoinPrompt';

export default function StoryActions({ story, compact }) {
  const { user, profile, can } = useAuth();
  const router = useRouter();
  const { ask } = useJoinPrompt();
  const [st, setSt] = useState({ rec: false, saved: false, following: false, count: story.recommends });
  const [report, setReport] = useState(false); const [msg, setMsg] = useState(''); const [featured, setFeatured] = useState(story.featured);
  const own = user && user.id === story.user_id;

  useEffect(() => {
    if (!user) return;
    Promise.all([
      supabase.from('story_recommends').select('story_id').eq('story_id', story.id).eq('user_id', user.id),
      supabase.from('story_bookmarks').select('story_id').eq('story_id', story.id).eq('user_id', user.id),
      supabase.from('follows').select('following_id').eq('follower_id', user.id).eq('following_id', story.user_id),
    ]).then(([a, b, c]) => setSt((s) => ({ ...s, rec: !!a.data?.length, saved: !!b.data?.length, following: !!c.data?.length })));
  }, [user, story.id, story.user_id]);

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 2500); };
  async function toggle(table, key, col, extra) {
    const on = st[key];
    // Saving needs only an account; recommending needs an approved one (undoing is always allowed).
    if (!user || (key === 'rec' && !on && !canWrite(profile))) return ask(key === 'rec' ? 'recommend stories' : 'save stories');
    const q = on ? supabase.from(table).delete().match({ [col]: extra[col], user_id: user.id }) : supabase.from(table).insert({ ...extra, user_id: user.id });
    const { error } = await q;
    if (error) return flash(error.message);
    setSt((s) => ({ ...s, [key]: !on, ...(key === 'rec' ? { count: s.count + (on ? -1 : 1) } : {}) }));
  }
  async function follow() {
    if (!canWrite(profile) && !st.following) return ask('follow writers');
    const q = st.following ? supabase.from('follows').delete().match({ follower_id: user.id, following_id: story.user_id })
      : supabase.from('follows').insert({ follower_id: user.id, following_id: story.user_id });
    const { error } = await q; if (error) return flash(error.message);
    setSt((s) => ({ ...s, following: !s.following }));
  }
  async function share() {
    const url = location.origin + '/stories/' + story.slug;
    try { if (navigator.share) await navigator.share({ title: story.title, url }); else { await navigator.clipboard.writeText(url); flash('Link copied'); } } catch { /* user cancelled */ }
  }
  async function feature() {
    const { error } = await supabase.rpc('admin_feature_story', { p_story: story.id, p_featured: !featured });
    if (error) flash(error.message); else { setFeatured(!featured); flash(featured ? 'Removed from Editor’s picks' : 'Added to Editor’s picks'); }
  }
  async function remove() {
    const reason = prompt('Reason for removing this story (shown to the author):');
    if (!reason || reason.trim().length < 5) return;
    const { error } = await supabase.rpc('mod_set_content', { p_type: 'story', p_id: story.id, p_hide: true, p_reason: reason.trim() });
    if (error) flash(error.message); else router.replace('/stories');
  }
  return (
    <div className="action-bar">
      <button className={st.rec ? 'on' : ''} onClick={() => toggle('story_recommends', 'rec', 'story_id', { story_id: story.id })} aria-pressed={st.rec} disabled={own} title={own ? 'You cannot recommend your own story' : 'Recommend'}>
        <Icon name="heart" size={18} /> {st.count} <span className="sr">recommendations</span>{!compact && ' Recommend'}
      </button>
      <button className={st.saved ? 'on' : ''} onClick={() => toggle('story_bookmarks', 'saved', 'story_id', { story_id: story.id })} aria-pressed={st.saved}>
        <Icon name="bookmark" size={18} /> {st.saved ? 'Saved' : 'Save'}
      </button>
      <button onClick={share}><Icon name="share" size={18} /> Share</button>
      {!own && <button className={st.following ? '' : 'pri'} onClick={follow}>{st.following ? 'Following author' : 'Follow author'}</button>}
      <span className="sp" />
      {own && <Link className="btn" href={`/write/${story.id}`}><Icon name="write" size={16} /> Edit</Link>}
      {!own && <button className="ghost" onClick={() => (user ? setReport(true) : ask('report this story', { report: true }))}><Icon name="flag" size={16} /> Report</button>}
      {!compact && can('stories.feature') && <button onClick={feature}><Icon name="star" size={16} /> {featured ? 'Unfeature' : 'Feature'}</button>}
      {!compact && can('content.moderate') && !own && <button className="dg" onClick={remove}>Remove</button>}
      {msg && <span className="small" role="status">{msg}</span>}
      {report && user && <ReportDialog type="story" id={story.id} userId={user.id} onClose={() => setReport(false)} />}
    </div>
  );
}
