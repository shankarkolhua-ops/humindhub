'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '../lib/auth';
import { supabase, configured } from '../lib/supabase';
import Avatar from './Avatar';

const PUBLIC = ['/', '/login', '/reset', '/help', '/about'];
const NAV = [['/feed/learn', 'Learn'], ['/feed/env', 'Environment'], ['/feed/talk', 'Discuss'], ['/chat', 'Chat'], ['/search', 'Search'], ['/help', 'Help']];

export default function Shell({ children }) {
  const { user, profile, loading } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(false);
  const isPublic = PUBLIC.includes(path);
  useEffect(() => {
    const t = localStorage.getItem('theme');
    const d = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    setDark(d); document.documentElement.dataset.theme = d ? 'dark' : 'light';
  }, []);
  useEffect(() => { if (!loading && !user && !isPublic) router.replace('/login?next=' + encodeURIComponent(path)); }, [loading, user, isPublic, path, router]);
  const toggle = () => { const d = !dark; setDark(d); document.documentElement.dataset.theme = d ? 'dark' : 'light'; localStorage.setItem('theme', d ? 'dark' : 'light'); };
  const out = async () => { await supabase.auth.signOut(); router.replace('/'); };
  return (
    <>
      <header>
        <div className="bar">
          <Link href="/" className="logo">🌿 HumindHub</Link><span className="sp" />
          <button onClick={toggle} aria-label="Toggle light or dark mode">{dark ? '☀' : '☾'}</button>
          {user ? <>
            {profile && <Link href={`/u/${profile.username}`} aria-label="My profile"><Avatar p={profile} size={30} /></Link>}
            <button onClick={out}>Log out</button>
          </> : <Link href="/login"><button className="pri">Log in</button></Link>}
        </div>
        <nav>
          {NAV.map(([h, l]) => <Link key={h} href={h} className={path === h ? 'on' : ''}>{l}</Link>)}
          {profile?.role === 'admin' && <Link href="/admin" className={path === '/admin' ? 'on' : ''}>Admin</Link>}
        </nav>
      </header>
      <main>
        {!configured && <div className="box err">Supabase is not configured. Copy .env.example to .env.local and add your project URL and anon key.</div>}
        {!isPublic && !user ? <p>Loading…</p> : children}
      </main>
      <footer><Link href="/about">About, Privacy and Terms</Link> · <Link href="/help">Help</Link> · supporthumindhub@gmail.com</footer>
    </>
  );
}
