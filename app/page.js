import Link from 'next/link';
import { serverClient } from '../lib/supabase';
import { CARD_COLS } from '../lib/stories';
import Globe from '../components/Globe';
import Tilt from '../components/Tilt';
import Icon from '../components/Icon';
import StoryCard from '../components/story/StoryCard';
import HomeCta from '../components/HomeCta';

export const dynamic = 'force-dynamic';

const FEATURES = [
  ['/feed/learn', 'learn', 'Learn', 'Ask questions, share study resources and exam updates with students like you.'],
  ['/notes', 'notes', 'Notes', 'Upload and discover notes, PDFs and slides, organised by subject.'],
  ['/stories', 'stories', 'Stories', 'Publish essays, research and creative writing in a distraction-free editor.'],
  ['/chat', 'messages', 'Messages', 'Private 1-to-1 conversations and study rooms that stay private.'],
  ['/groups', 'groups', 'Study Groups', 'Join subject rooms to plan, revise and solve problems together.'],
  ['/feed/env', 'env', 'Protect Environment', 'Report local problems, propose solutions and track them to “solved”.'],
  ['/feed/talk', 'discuss', 'Discussions', 'Respectful conversations on education, science, AI and careers.'],
  ['/explore', 'explore', 'Explore', 'Find people, notes, discussions and stories across HumindHub.'],
];

export default async function Home() {
  const sb = serverClient();
  const [{ data: stats }, { data: latest }] = await Promise.all([
    sb.rpc('public_stats'),
    sb.from('stories').select(CARD_COLS).eq('status', 'published').order('published_at', { ascending: false }).limit(4),
  ]);
  const s = stats || {};
  const figures = [['members', 'members'], ['stories', 'stories published'], ['learning_posts', 'learning posts'], ['environment_solved', 'environment issues solved']]
    .filter(([k]) => s[k] > 0);
  return (
    <>
      <section className="hero">
        <div>
          <span className="tag vi">Student-first · Privacy-first</span>
          <h1>Learn together.<br /><span className="gradient-text">Share knowledge.</span><br />Improve society.</h1>
          <p className="lead">HumindHub is where students learn, publish what they know, talk in private, and take real action for the environment — without ads, algorithms that farm outrage, or staff reading your messages.</p>
          <HomeCta />
          {figures.length > 0 && (
            <div className="row" style={{ gap: 24, marginTop: 22 }}>
              {figures.map(([k, l]) => <div key={k}><div style={{ fontSize: '1.6rem', fontWeight: 650 }}>{Number(s[k]).toLocaleString('en')}</div><div className="small">{l}</div></div>)}
            </div>
          )}
        </div>
        <Globe points={460} lit={Math.min(s.members || 0, 460)} />
      </section>

      <section aria-labelledby="what"><h2 id="what">Everything you need to learn and contribute</h2>
        <div className="grid">
          {FEATURES.map(([href, icon, title, desc]) => (
            <Tilt key={href} as="div" className="card feature">
              <div className="ic-big"><Icon name={icon} size={22} /></div>
              <h3>{title}</h3><p className="small">{desc}</p>
              <Link href={href} className="btn" style={{ marginTop: 6 }}>Open {title}</Link>
            </Tilt>
          ))}
        </div>
      </section>

      {latest?.length > 0 && (
        <section aria-labelledby="ls" className="box"><div className="row between"><h2 id="ls">Latest stories</h2><Link href="/stories">All stories →</Link></div>
          {latest.map((x) => <StoryCard key={x.id} s={x} />)}</section>
      )}

      <section aria-labelledby="trust" className="grid2">
        <div className="box"><h2 id="trust"><Icon name="lock" /> Built on trust</h2>
          <ul className="small" style={{ lineHeight: 1.9 }}>
            <li>Private messages are visible only to the people in the conversation — no staff role can open them.</li>
            <li>Two-factor authentication available to every member, and required for staff.</li>
            <li>Every administrative action is permanently recorded in an audit log.</li>
            <li>Download all your data or delete your account at any time.</li>
            <li>We never show your email, location or activity times to other members.</li>
          </ul>
          <Link href="/privacy">Read our privacy policy</Link></div>
        <div className="box"><h2>Community rules</h2>
          <p className="small">No political campaigning, hate speech, harassment, misinformation, plagiarism, spam or irrelevant entertainment. Be respectful, informative and constructive. Never share exact home locations or private details.</p>
          <Link href="/guidelines">Community guidelines</Link></div>
      </section>
    </>
  );
}
