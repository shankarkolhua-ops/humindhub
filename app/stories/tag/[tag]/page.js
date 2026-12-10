import Link from 'next/link';
import { serverClient } from '../../../../lib/supabase';
import { CARD_COLS } from '../../../../lib/stories';
import StoryCard from '../../../../components/story/StoryCard';

export const dynamic = 'force-dynamic';
export function generateMetadata({ params }) { return { title: `#${params.tag}` }; }
export default async function Tag({ params }) {
  const tag = decodeURIComponent(params.tag).toLowerCase();
  const valid = /^[a-z0-9][a-z0-9-]{0,29}$/.test(tag);
  const { data } = valid ? await serverClient().from('stories').select(CARD_COLS).eq('status', 'published').contains('tags', [tag])
    .order('published_at', { ascending: false }).limit(50) : { data: [] };
  return (
    <>
      <h1>#{tag}</h1>
      {data?.length ? data.map((s) => <StoryCard key={s.id} s={s} />) : <div className="empty">No stories tagged #{tag}. <Link href="/stories">Browse all stories</Link></div>}
    </>
  );
}
