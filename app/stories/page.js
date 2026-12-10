import Link from 'next/link';
import { serverClient } from '../../lib/supabase';
import { CARD_COLS, authorName } from '../../lib/stories';
import StoryCard from '../../components/story/StoryCard';
import ForYou from '../../components/story/ForYou';
import StorySearch from '../../components/story/StorySearch';
import { mediaUrl } from '../../lib/urls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Stories', description: 'Original articles, essays, research and creative writing by the HumindHub community.' };

export default async function Stories() {
  const sb = serverClient();
  const [cats, picks, trending, latest] = await Promise.all([
    sb.from('story_categories').select('slug,name').eq('active', true).order('sort'),
    sb.from('stories').select(CARD_COLS).eq('status', 'published').not('featured_at', 'is', null).order('featured_at', { ascending: false }).limit(3),
    sb.rpc('trending_stories', { p_limit: 6 }).select(CARD_COLS),
    sb.from('stories').select(CARD_COLS).eq('status', 'published').order('published_at', { ascending: false }).limit(20),
  ]);
  const catMap = Object.fromEntries((cats.data || []).map((c) => [c.slug, c.name]));
  const failed = [cats, picks, trending, latest].find((r) => r.error);
  return (
    <>
      <div className="row between">
        <div><h1 style={{ marginBottom: 0 }}>HumindHub <span className="gradient-text">Stories</span></h1>
          <p className="muted">Original, meaningful writing from students, teachers and researchers.</p></div>
        <div className="row"><Link href="/stories/library" className="btn">Library</Link><Link href="/write" className="btn pri">Write a story</Link></div>
      </div>
      <nav className="cat-pills" aria-label="Story categories">
        <Link href="/stories" className="on">All</Link>
        {(cats.data || []).map((c) => <Link key={c.slug} href={`/stories/c/${c.slug}`}>{c.name}</Link>)}
      </nav>
      <StorySearch />
      {failed && <div className="banner err">Could not load stories: {failed.error.message}</div>}

      {picks.data?.length > 0 && (
        <section aria-labelledby="picks"><h2 id="picks">Editor’s picks</h2>
          <div className="grid">{picks.data.map((s) => (
            <Link key={s.id} href={`/stories/${s.slug}`} className="pick">
              {mediaUrl(s.cover_url) ? <img src={mediaUrl(s.cover_url)} alt="" loading="lazy" /> : <div style={{ aspectRatio: '16/9', background: 'var(--grad)', opacity: .35 }} />}
              <div className="in"><span className="tag vi">{catMap[s.category]}</span><h3>{s.title}</h3><div className="small">{authorName(s.author)} · {s.reading_minutes} min read</div></div>
            </Link>))}</div>
        </section>
      )}

      <ForYou catMap={catMap} />

      <div className="grid2" style={{ alignItems: 'start' }}>
        <section aria-labelledby="latest"><h2 id="latest">Latest</h2>
          {latest.data?.length ? latest.data.map((s) => <StoryCard key={s.id} s={s} cats={catMap} />)
            : <div className="empty">No stories yet. <Link href="/write">Be the first to publish one.</Link></div>}
        </section>
        <section aria-labelledby="trending"><h2 id="trending">Trending</h2>
          {trending.data?.length ? trending.data.map((s, i) => (
            <Link key={s.id} href={`/stories/${s.slug}`} className="li" style={{ alignItems: 'flex-start' }}>
              <span className="gradient-text" style={{ fontSize: '1.6rem', fontWeight: 800, minWidth: 34 }}>{String(i + 1).padStart(2, '0')}</span>
              <div><div className="small">{authorName(s.author)}</div><b>{s.title}</b><div className="small">{s.reading_minutes} min read · ♥ {s.recommends}</div></div>
            </Link>)) : <p className="small">Trending appears once stories get reads and recommendations.</p>}
          <div className="box small"><b>Write with integrity.</b> Original work only, cite your sources, and disclose AI assistance. <Link href="/stories/guidelines">Publishing guidelines</Link></div>
        </section>
      </div>
    </>
  );
}
