// Primary navigation (order is the product's information architecture).
// `account: true` marks pages that only make sense with an account; visitors don't see them in the menu.
export const NAV = [
  { href: '/', label: 'Home', icon: 'home', exact: true },
  { href: '/feed/learn', label: 'Learn', icon: 'learn' },
  { href: '/explore', label: 'Explore', icon: 'explore' },
  { href: '/notes', label: 'Notes', icon: 'notes' },
  { href: '/stories', label: 'Stories', icon: 'stories' },
  { href: '/write', label: 'Write', icon: 'write', account: true },
  { href: '/chat', label: 'Messages', icon: 'messages', account: true },
  { href: '/groups', label: 'Study Groups', icon: 'groups' },
  { href: '/feed/env', label: 'Protect Environment', icon: 'env' },
  { href: '/feed/talk', label: 'Discussions', icon: 'discuss' },
  { href: '/notifications', label: 'Notifications', icon: 'bell', account: true },
  { href: '/profile', label: 'Profile', icon: 'user', account: true },
  { href: '/help', label: 'Help & Support', icon: 'help' },
];
// Mobile bottom bar: the five most frequent destinations (members, and visitors who are reading).
export const QUICK = ['/', '/stories', '/write', '/chat', '/notifications'];
export const QUICK_GUEST = ['/', '/feed/learn', '/notes', '/stories', '/explore'];

// Reading is open to everyone: every page renders for visitors except these, which are about the
// signed-in person's own account (their drafts, inbox, settings, library) or staff tools.
// Visitors who open one see a short "join or log in" card in place of the page — never a forced redirect.
const ACCOUNT_EXACT = ['/write', '/chat', '/notifications', '/settings', '/profile', '/stories/library'];
const ACCOUNT_PREFIX = ['/write/', '/admin'];
export const needsAccount = (p) => ACCOUNT_EXACT.includes(p) || ACCOUNT_PREFIX.some((x) => p === x || p.startsWith(x.endsWith('/') ? x : x + '/'));

// What the join card says on each account page.
export const ACCOUNT_COPY = {
  '/write': ['Write a story', 'Log in or join to write and publish stories. Reading stories is open to everyone.'],
  '/chat': ['Messages', 'Log in or join to message classmates and study groups. Conversations are private to the people in them.'],
  '/notifications': ['Notifications', 'Log in or join to get replies, follows and mentions in one place.'],
  '/settings': ['Settings', 'Log in to manage your account, privacy and security.'],
  '/profile': ['Your profile', 'Log in or join to set up your profile.'],
  '/stories/library': ['Your library', 'Log in or join to save stories and pick up where you left off.'],
  '/admin': ['Control Centre', 'Staff only. Log in with a staff account that has two-factor authentication.'],
};
export const accountCopy = (p) => ACCOUNT_COPY[p] || ACCOUNT_COPY[Object.keys(ACCOUNT_COPY).find((k) => p.startsWith(k + '/'))] || ['Members only', 'Log in or join to continue.'];

// Auth flow pages that render without the app chrome.
export const BARE = ['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback', '/verify-email', '/mfa', '/onboarding'];

// Account pages that only approved members can use. An account waiting for approval sees why instead of
// an empty tool (the database refuses its writes either way).
const APPROVED_EXACT = ['/write', '/chat'];
const APPROVED_PREFIX = ['/write/'];
export function needsApproval(p) {
  return APPROVED_EXACT.includes(p) || APPROVED_PREFIX.some((x) => p.startsWith(x));
}
export const approvalAction = (p) => (p.startsWith('/write') ? 'write stories' : 'send messages');
