// Primary navigation (order is the product's information architecture).
export const NAV = [
  { href: '/', label: 'Home', icon: 'home', exact: true },
  { href: '/feed/learn', label: 'Learn', icon: 'learn' },
  { href: '/explore', label: 'Explore', icon: 'explore' },
  { href: '/notes', label: 'Notes', icon: 'notes' },
  { href: '/stories', label: 'Stories', icon: 'stories' },
  { href: '/write', label: 'Write', icon: 'write' },
  { href: '/chat', label: 'Messages', icon: 'messages' },
  { href: '/groups', label: 'Study Groups', icon: 'groups' },
  { href: '/feed/env', label: 'Protect Environment', icon: 'env' },
  { href: '/feed/talk', label: 'Discussions', icon: 'discuss' },
  { href: '/notifications', label: 'Notifications', icon: 'bell' },
  { href: '/profile', label: 'Profile', icon: 'user' },
  { href: '/help', label: 'Help & Support', icon: 'help' },
];
// Mobile bottom bar: the five most frequent destinations.
export const QUICK = ['/', '/stories', '/write', '/chat', '/notifications'];

// Pages anyone can open without signing in.
const PUBLIC_EXACT = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback', '/verify-email',
  '/help', '/about', '/privacy', '/terms', '/guidelines', '/copyright', '/stories'];
// Profiles are public pages; the database decides whether a profile is visible (public vs members-only).
const PUBLIC_PREFIX = ['/stories/', '/u/'];
export const isPublicPath = (p) => PUBLIC_EXACT.includes(p) || PUBLIC_PREFIX.some((x) => p.startsWith(x));
// Auth flow pages that render without the app chrome.
export const BARE = ['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback', '/verify-email', '/mfa', '/onboarding'];
