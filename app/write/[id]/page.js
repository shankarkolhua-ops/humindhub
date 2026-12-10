'use client';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';

// The editor bundle (TipTap/ProseMirror) loads only on this route.
const Editor = dynamic(() => import('../../../components/story/Editor'), { ssr: false, loading: () => <div className="loading">Loading editor…</div> });

export default function EditStory() {
  const { id } = useParams();
  if (!/^[0-9a-f-]{36}$/.test(id)) return <div className="empty">Story not found.</div>;
  return <Editor id={id} />;
}
