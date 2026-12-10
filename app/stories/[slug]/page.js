import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverClient } from '../../../lib/supabase';
import { StoryBody, safeImg } from '../../../lib/storyRender';
import { CARD_COLS, AI_LABEL, authorName } from '../../../lib/stories';
import { fmtDate } from '../../../lib/config';
import Avatar from '../../../components/Avatar';
import StoryCard from '../../../components/story/StoryCard';
import StoryActions from '../../../components/story/StoryActions';
import StoryComments from '../../../components/story/StoryComments';
import ReadTracker from '../../../components/story/ReadTracker';

export const dynamic = 'force-dynamic';

async function getStory(slug) {
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) return null;
  const { data } = await serverClient().from('stories')
    .select('id,slug,title,subtitle,cover_url,content,reading_minutes,word_count,published_at,updated_at,category,tags,seo_title,seo_description,excerpt,ai_disclosure,canonical_url,allow_comments,recommends,comments_count,featured_at,user_id,author:profiles!stories_user_id_fkey(username,name,avatar_url,role,bio),cat:story_categories(name)')
    .eq('slug', slug).eq('status', 'published').maybeSingle();
  return data;
}

export async function generateMetadata({ params }) {
  const s = await getStory(params.slug);
  if (!s) return { title: 'Story not found' };
  const title = s.seo_title || s.title;
  const description = s.seo_description || s.subtitle || s.excerpt.slice(0, 160);
  const img = safeImg(s.cover_url);
  return {
    title, description,
    alternates: { canonical: s.canonical_url || `/stories/${s.slug}` },
    openGraph: { type: 'article', title, description, publishedTime: s.published_at, images: img ? [img] : undefined },
    twitter: { card: img ? 'summary_large_image' : 'summary', title, description },
  };
}

export default async function StoryPage({ params }) {
  const s = await getStory(params.slug);
  if (!s) notFound();
  const { data: related } = await serverClient().rpc('related_stories', { p_story: s.id, p_limit: 4 }).select(CARD_COLS);
  const cover = safeImg(s.cover_url);
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: s.title, description: s.subtitle || s.excerpt.slice(0, 160),
    datePublished: s.published_at, dateModified: s.updated_at, wordCount: s.word_count, image: cover || undefined,
    author: { '@type': 'Person', name: authorName(s.author) } };
  return (
    <article className="article">
      <ReadTracker storyId={s.id} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <header>
        <div className="row">
          {s.cat && <Link href={`/stories/c/${s.category}`} className="tag">{s.cat.name}</Link>}
          {s.featured_at && <span className="tag vi">Editor’s pick</span>}
        </div>
        <h1>{s.title}</h1>
        {s.subtitle && <p className="sub">{s.subtitle}</p>}
        <div className="byline">
          <Avatar p={s.author} size={40} />
          <div>
            {s.author ? <Link href={`/u/${s.author.username}`}>{authorName(s.author)}</Link> : <span>{authorName(null)}</span>}
            {s.author?.role === 'contributor' && <span className="tag" style={{ marginLeft: 6 }}>✓ Verified contributor</span>}
            <div className="small">{fmtDate(s.published_at)} · {s.reading_minutes} min read</div>
          </div>
        </div>
      </header>
      <StoryActions story={{ id: s.id, slug: s.slug, title: s.title, user_id: s.user_id, recommends: s.recommends, featured: !!s.featured_at }} />
      {cover && <img className="cover-img" src={cover} alt="" />}
      {AI_LABEL[s.ai_disclosure] && <div className="disclosure">ⓘ Author disclosure: {AI_LABEL[s.ai_disclosure]}.</div>}
      <StoryBody doc={s.content} />
      {s.canonical_url && <p className="small">Originally published at <a href={s.canonical_url} rel="noopener noreferrer nofollow" target="_blank">{new URL(s.canonical_url).hostname}</a>.</p>}
      {s.tags?.length > 0 && <div className="row" style={{ margin: '20px 0' }}>{s.tags.map((t) => <Link key={t} href={`/stories/tag/${t}`} className="tag vi">#{t}</Link>)}</div>}
      <StoryActions story={{ id: s.id, slug: s.slug, title: s.title, user_id: s.user_id, recommends: s.recommends, featured: !!s.featured_at }} compact />
      {s.author && (
        <div className="box row" style={{ alignItems: 'flex-start' }}>
          <Avatar p={s.author} size={56} />
          <div style={{ flex: 1 }}><div className="small">Written by</div><Link href={`/u/${s.author.username}`}><b>{authorName(s.author)}</b></Link><p className="small">{s.author.bio}</p></div>
        </div>
      )}
      <StoryComments storyId={s.id} authorId={s.user_id} allow={s.allow_comments} />
      {related?.length > 0 && <section aria-labelledby="rel"><h2 id="rel">More to read</h2>{related.map((r) => <StoryCard key={r.id} s={r} />)}</section>}
    </article>
  );
}
