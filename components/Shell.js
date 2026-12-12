'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth, isStaffRole, ROLES, awaitingApproval } from '../lib/auth';
import { supabase, configured } from '../lib/supabase';
import { NAV, QUICK, QUICK_GUEST, needsAccount, accountCopy, needsApproval, approvalAction, BARE } from '../lib/nav';
import { fmtDate } from '../lib/config';
import Avatar from './Avatar';
import Icon from './Icon';
import { JoinPromptProvider, JoinCard } from './JoinPrompt';

function useUnread(user) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!user) { setN(0); return; }
    let live = true;
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
      .then(({ count }) => { if (live) setN(count || 0); });
    load();
    const ch = supabase.channel('notif-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + user.id }, load)
      .subscribe();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('hh:notifications', onFocus);
    return () => { live = false; supabase.removeChannel(ch); window.removeEventListener('focus', onFocus); window.removeEventListener('hh:notifications', onFocus); };
  }, [user]);
  return n;
}

export default function Shell({ children }) {
  return <JoinPromptProvider><ShellBody>{children}</ShellBody></JoinPromptProvider>;
}

function ShellBody({ children }) {
  const { user, profile, aal, loading, leaving, refresh, signOut } = useAuth();
  const path = usePathname() || '/';
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [open, setOpen] = useState(false);
  const unread = useUnread(user);
  const accountPage = needsAccount(path);
  const bare = BARE.includes(path);
  const needsMfa = !!(user && aal && aal.next === 'aal2' && aal.current === 'aal1');
  const pending = profile?.status === 'pending';
  // The approval notice arrives as a notification: re-read the profile so the page unlocks without a reload.
  useEffect(() => { if (pending && unread > 0) refresh(); }, [pending, unread, refresh]);

  useEffect(() => { setDark(document.documentElement.dataset.theme !== 'light'); }, []);
  useEffect(() => { setOpen(false); }, [path]);
  // Menu drawer: focus moves into it when opened and back to the menu button when closed.
  const menuRef = useRef(null); const closeRef = useRef(null);
  useEffect(() => { if (open) closeRef.current?.focus(); }, [open]);
  const closeMenu = () => { setOpen(false); menuRef.current?.focus(); };
  useEffect(() => {
    if (loading || leaving) return;
    const next = encodeURIComponent(path + (typeof location !== 'undefined' ? location.search : ''));
    // Visitors are never redirected: reading is open. Signed-in people still finish 2FA and onboarding first.
    if (needsMfa && path !== '/mfa') router.replace('/mfa?next=' + next);
    else if (user && profile && !profile.onboarded && !needsMfa && path !== '/onboarding' && !path.startsWith('/auth')) router.replace('/onboarding');
  }, [loading, leaving, user, profile, needsMfa, path, router]);

  const toggle = () => {
    const d = !dark; setDark(d);
    document.documentElement.dataset.theme = d ? 'dark' : 'light';
    localStorage.setItem('theme', d ? 'dark' : 'light');
  };
  const out = () => signOut('/');
  const reactivate = async () => { await supabase.rpc('reactivate_my_account'); await refresh(); };
  const active = (n) => (n.exact ? path === n.href : path === n.href || path.startsWith(n.href + '/'))
    || (n.href === '/profile' && profile && path === '/u/' + profile.username);
  const staff = profile && isStaffRole(profile.role);
  const suspended = profile?.status === 'suspended' && profile.suspended_until && new Date(profile.suspended_until) > new Date();
  const blocked = needsMfa && path !== '/mfa';
  // Menu for visitors: reading pages only (account pages would only show a join card).
  const nav = NAV.filter((n) => user || !n.account);
  const quick = user ? QUICK : QUICK_GUEST;
  let content = children;
  if (blocked || (accountPage && loading)) content = <div className="loading" aria-busy="true">Loading…</div>;
  else if (accountPage && !user) {
    const [title, text] = accountCopy(path);
    content = <JoinCard title={title} text={text} />;
  } else if (awaitingApproval(profile) && needsApproval(path)) {
    content = <JoinCard action={approvalAction(path)} />;
  }

  if (bare) {
    return (
      <div className="bare">
        <a className="skip" href="#main">Skip to content</a>
        <header className="bare-top">
          <Link href="/" className="logo"><span className="logo-mark" aria-hidden="true" />HumindHub</Link>
          <button className="icon-btn" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}><Icon name={dark ? 'sun' : 'moon'} /></button>
        </header>
        <main id="main">{!configured && <ConfigWarning />}{children}</main>
      </div>
    );
  }

  const navLinks = (
    <>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} className={'nav-item' + (active(n) ? ' on' : '')} aria-current={active(n) ? 'page' : undefined}>
          <Icon name={n.icon} /><span>{n.label}</span>
          {n.href === '/notifications' && unread > 0 && <span className="badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
        </Link>
      ))}
      {staff && (
        <Link href="/admin" className={'nav-item admin' + (path.startsWith('/admin') ? ' on' : '')}>
          <Icon name="shield" /><span>Control Centre</span>
        </Link>
      )}
    </>
  );

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side" aria-label="Main navigation">
        <Link href="/" className="logo"><span className="logo-mark" aria-hidden="true" />HumindHub</Link>
        <nav className="nav">{navLinks}</nav>
        <div className="side-foot">
          <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <Link href="/guidelines">Guidelines</Link>
        </div>
      </aside>

      <div className={'drawer' + (open ? ' open' : '')} onKeyDown={(e) => e.key === 'Escape' && closeMenu()}>
        <div className="drawer-bg" onClick={closeMenu} />
        <nav className="drawer-panel nav" aria-label="Main navigation" id="drawer">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="logo"><span className="logo-mark" aria-hidden="true" />HumindHub</span>
            <button ref={closeRef} className="icon-btn" onClick={closeMenu} aria-label="Close menu"><Icon name="close" /></button>
          </div>
          {navLinks}
          <div className="side-foot"><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <Link href="/guidelines">Guidelines</Link></div>
        </nav>
      </div>

      <div className="main-col">
        <header className="top">
          <button ref={menuRef} className="icon-btn only-mobile" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="drawer"><Icon name="menu" /></button>
          <Link href="/" className="logo only-mobile"><span className="logo-mark" aria-hidden="true" />HumindHub</Link>
          <Link href="/explore" className="top-search only-desktop"><Icon name="search" size={16} /> Search people, notes, stories…</Link>
          <span className="sp" />
          <button className="icon-btn" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}><Icon name={dark ? 'sun' : 'moon'} /></button>
          {user ? (
            <>
              <Link href="/write" className="btn pri only-desktop"><Icon name="write" size={16} /> Write</Link>
              {profile && <Link href={`/u/${profile.username}`} aria-label="My profile" className="top-av"><Avatar p={profile} size={32} /></Link>}
              <Link href="/settings" className="icon-btn" aria-label="Settings"><Icon name="settings" /></Link>
              <button className="icon-btn" onClick={out} aria-label="Log out"><Icon name="logout" /></button>
            </>
          ) : (
            <>
              <Link href="/login" className="btn">Log in</Link>
              <Link href="/signup" className="btn pri">Join</Link>
            </>
          )}
        </header>

        <main id="main" className={path === '/' ? 'wide' : ''}>
          {!configured && <ConfigWarning />}
          {profile?.status === 'deactivated' && (
            <div className="banner warn" role="status">Your account is deactivated and hidden from others.
              <button className="pri" onClick={reactivate}>Reactivate my account</button></div>
          )}
          {pending && (
            <div className="banner warn" role="status" data-testid="approval-banner">
              <span>Your account is waiting for approval. The HumindHub team checks every new account, and you’ll get a notification when you’re approved. Meanwhile you can read everything and finish your profile.</span>
              <button onClick={refresh}>Check again</button></div>
          )}
          {profile?.status === 'rejected' && (
            <div className="banner warn" role="status" data-testid="approval-banner">
              <span>Your request to join wasn’t approved. You can still read everything.</span>
              <Link href="/help#contact">Contact us</Link></div>
          )}
          {suspended && (
            <div className="banner warn" role="status">Your account is read-only until {fmtDate(profile.suspended_until)}.
              <Link href="/settings?tab=moderation">See why or appeal</Link></div>
          )}
          {staff && aal?.current !== 'aal2' && !needsMfa && (
            <div className="banner" role="status">You are {ROLES[profile.role]?.label}. Staff tools require two-factor authentication.
              <Link href="/settings?tab=security">Set up 2FA</Link></div>
          )}
          {content}
        </main>

        <footer className="foot">
          <Link href="/about">About</Link> · <Link href="/guidelines">Community guidelines</Link> · <Link href="/privacy">Privacy</Link> ·{' '}
          <Link href="/terms">Terms</Link> · <Link href="/copyright">Copyright</Link> · <Link href="/help">Help</Link>
        </footer>
      </div>

      <nav className="bottom" aria-label="Quick navigation">
        {quick.map((h) => NAV.find((n) => n.href === h)).map((n) => (
          <Link key={n.href} href={n.href} className={active(n) ? 'on' : ''} aria-label={n.label}>
            <Icon name={n.icon} size={22} />
            {n.href === '/notifications' && unread > 0 && <span className="dot" />}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function ConfigWarning() {
  return <div className="banner err">Supabase is not configured. Copy .env.example to .env.local and set the project URL and anon key.</div>;
}
