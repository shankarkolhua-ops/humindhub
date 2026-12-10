import Link from 'next/link';
import Avatar from '../Avatar';
import { fmtDate } from '../../lib/config';
import { authorName } from '../../lib/stories';
import { mediaUrl } from '../../lib/urls';

export default function StoryCard({ s, cats = {} }) {
  const cover = mediaUrl(s.cover_url);
  return (
    <Link href={`/stories/${s.slug}`} className={'story-card' + (cover ? '' : ' no-cover')}>
      <div>
        <div className="byline">
          <Avatar p={s.author} size={20} /><span>{authorName(s.author)}</span>
          {s.author?.role === 'contributor' && <span className="tag" title="Verified contributor">✓ Verified</span>}
          {s.featured_at && <span className="tag vi">Editor’s pick</span>}
        </div>
        <h3>{s.title}</h3>
        <p>{s.subtitle || s.excerpt}</p>
        <div className="meta">{s.published_at ? fmtDate(s.published_at) : 'Draft'} · {s.reading_minutes} min read{cats[s.category] ? ` · ${cats[s.category]}` : ''}{s.recommends ? ` · ♥ ${s.recommends}` : ''}{s.comments_count ? ` · 💬 ${s.comments_count}` : ''}</div>
      </div>
      {cover && <img className="cover" src={cover} alt="" loading="lazy" />}
    </Link>
  );
}
