import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverClient } from '../../../../lib/supabase';
import { CARD_COLS } from '../../../../lib/stories';
import StoryCard from '../../../../components/story/StoryCard';

export const dynamic = 'force-dynamic';
async function load(slug) {
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return {};
  const sb = serverClient();
  const [{ data: cats }, { data: rows }] = await Promise.all([
    sb.from('story_categories').select('slug,name,description').eq('active', true).order('sort'),
    sb.from('stories').select(CARD_COLS).eq('status', 'published').eq('category', slug).order('published_at', { ascending: false }).limit(50),
  ]);
  return { cats: cats || [], cat: (cats || []).find((c) => c.slug === slug), rows: rows || [] };
}
export async function generateMetadata({ params }) {
  const { cat } = await load(params.category);
  return cat ? { title: `${cat.name} stories`, description: cat.description } : { title: 'Category not found' };
}
export default async function Category({ params }) {
  const { cats, cat, rows } = await load(params.category);
  if (!cat) notFound();
  return (
    <>
      <h1>{cat.name}</h1><p className="muted">{cat.description}</p>
      <nav className="cat-pills" aria-label="Story categories">
        <Link href="/stories">All</Link>
        {cats.map((c) => <Link key={c.slug} href={`/stories/c/${c.slug}`} className={c.slug === cat.slug ? 'on' : ''}>{c.name}</Link>)}
      </nav>
      {rows.length ? rows.map((s) => <StoryCard key={s.id} s={s} />) : <div className="empty">No {cat.name} stories yet. <Link href="/write">Write the first one.</Link></div>}
    </>
  );
}
