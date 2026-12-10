import Link from 'next/link';
export default function NotFound() {
  return <div className="empty"><h2>Story not found</h2><p>It may have been unpublished, removed, or the link is wrong.</p><Link href="/stories" className="btn pri">Browse stories</Link></div>;
}
