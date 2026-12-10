'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth';

export default function MyProfile() {
  const { profile } = useAuth();
  const router = useRouter();
  useEffect(() => { if (profile) router.replace('/u/' + profile.username); }, [profile, router]);
  return <div className="loading">Loading…</div>;
}
