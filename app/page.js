'use client';
import Link from 'next/link';
import { useAuth } from '../lib/auth';

export default function Home() {
  const { user } = useAuth();
  const cards = [['/feed/learn', '📚 Learn', 'Share notes, PDFs and questions.'], ['/feed/env', '🌱 Protect Our Environment', 'Report local problems and propose solutions.'], ['/feed/talk', '💬 Discuss', 'Education, science, AI, careers and ideas.'], ['/chat', '✉️ Chat', 'Study rooms and private messages.']];
  return (
    <>
      <div className="box"><h2>Learn together. Share knowledge. Improve society.</h2>
        <p>A student-first community for notes, study groups, real conversations and local environmental action.</p>
        {!user && <Link href="/login"><button className="pri">Join HumindHub</button></Link>}</div>
      <div className="grid">{cards.map(([h, t, d]) => <div className="card" key={h}><h3>{t}</h3><p>{d}</p><Link href={h}><button>Open</button></Link></div>)}</div>
      <div className="box"><h3>Community rules</h3><p>No political campaigning, hate speech, harassment, misinformation, spam or irrelevant entertainment. Be respectful, informative and constructive. Never share exact home locations or private details.</p></div>
    </>
  );
}
