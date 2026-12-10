'use client';
import Link from 'next/link';
import { useAuth } from '../lib/auth';

export default function HomeCta() {
  const { user, profile } = useAuth();
  return (
    <div className="row" style={{ marginTop: 16 }}>
      {user ? <>
        <Link href="/stories" className="btn pri">Read stories</Link>
        <Link href="/write" className="btn">Write</Link>
        {profile && <Link href={`/u/${profile.username}`} className="btn ghost">My profile</Link>}
      </> : <>
        <Link href="/signup" className="btn pri">Join HumindHub — free</Link>
        <Link href="/stories" className="btn">Read stories</Link>
      </>}
    </div>
  );
}
