'use client';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '../lib/auth';

// Reading is open to everyone. Actions that write (post, reply, like, follow, join a group, message) need
// an approved account. Instead of throwing visitors onto a login page, those actions open a dialog that
// links to log in / join and returns them to the page they were on. A signed-in account that cannot write
// yet (waiting for approval, not approved, deactivated or read-only) gets a dialog that says why, instead
// of a database error. The database refuses the write either way; this only explains it.
const Ctx = createContext({ ask: () => {} });
export const useJoinPrompt = () => useContext(Ctx);

// Where to send someone after they log in or join: the page they were reading (path + query only).
function here(path) {
  const q = typeof location !== 'undefined' ? location.search : '';
  return encodeURIComponent(path + q);
}

// Why a signed-in account cannot write.
function blockedKind(profile) {
  const s = profile?.status;
  return s === 'pending' || s === 'rejected' || s === 'deactivated' ? s : 'readonly';
}

export function JoinPromptProvider({ children }) {
  const [req, setReq] = useState(null);
  const path = usePathname() || '/';
  const { user, profile } = useAuth();
  // ask('like posts') → "Join HumindHub to like posts". { report: true } adds the no-account route for reporting.
  const ask = useCallback((why, opts = {}) => setReq({ reason: why || 'take part', report: !!opts.report }), []);
  useEffect(() => { setReq(null); }, [path]);
  const value = useMemo(() => ({ ask }), [ask]);
  const close = () => setReq(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      {req && (user
        ? <StatusDialog kind={blockedKind(profile)} reason={req.reason} onClose={close} />
        : <JoinDialog reason={req.reason} report={req.report} path={path} onClose={close} />)}
    </Ctx.Provider>
  );
}

// Focus moves into the dialog and back to the opener on close; Escape closes; Tab stays inside.
function Modal({ labelledBy, describedBy, onClose, children }) {
  const box = useRef(null);
  const opener = useRef(null);
  useEffect(() => {
    opener.current = document.activeElement;
    box.current?.querySelector('a, button')?.focus();
    return () => { if (opener.current && opener.current.focus) opener.current.focus(); };
  }, []);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...box.current.querySelectorAll('a, button')];
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy}
      onKeyDown={onKey} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal join" ref={box}>{children}</div>
    </div>
  );
}

function JoinDialog({ reason, report, path, onClose }) {
  const next = here(path);
  return (
    <Modal labelledBy="join-title" describedBy="join-text" onClose={onClose}>
      <h3 id="join-title">Join HumindHub to {reason}</h3>
      <p id="join-text" className="muted">Reading is open to everyone. An account lets you post, reply, save and message — it’s free. The HumindHub team checks each new account before it can post.</p>
      {report && <p className="small">No account? You can still report harmful content through the <Link href="/help#contact" onClick={onClose}>Help page contact form</Link>.</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <Link className="btn pri" href={`/signup?next=${next}`} onClick={onClose}>Join — free</Link>
        <Link className="btn" href={`/login?next=${next}`} onClick={onClose}>Log in</Link>
        <button type="button" className="ghost" onClick={onClose}>Not now</button>
      </div>
    </Modal>
  );
}

const STATUS_DIALOG = {
  pending: {
    title: () => 'Your account is waiting for approval',
    text: (r) => `The HumindHub team checks every new account before it can ${r}. You’ll get a notification when you’re approved. Meanwhile you can read everything.`,
  },
  rejected: {
    title: () => 'Your account wasn’t approved',
    text: (r) => `Accounts that weren’t approved can’t ${r}, but you can still read everything. If you think this is a mistake, contact us.`,
  },
  deactivated: {
    title: () => 'Your account is deactivated',
    text: (r) => `Reactivate it with the button at the top of the page to ${r}.`,
  },
  readonly: {
    title: (r) => `You can’t ${r} right now`,
    text: () => 'Your account is read-only at the moment.',
  },
};

function StatusDialog({ kind, reason, onClose }) {
  const s = STATUS_DIALOG[kind];
  return (
    <Modal labelledBy="status-title" describedBy="status-text" onClose={onClose}>
      <h3 id="status-title">{s.title(reason)}</h3>
      <p id="status-text" className="muted">{s.text(reason)}</p>
      <div className="row" style={{ marginTop: 14 }}>
        {kind === 'rejected' && <Link className="btn" href="/help#contact" onClick={onClose}>Contact us</Link>}
        {kind === 'readonly' && <Link className="btn" href="/settings?tab=moderation" onClick={onClose}>See why</Link>}
        <button type="button" className="pri" onClick={onClose}>OK</button>
      </div>
    </Modal>
  );
}

const STATUS_CARD = {
  pending: ['Waiting for approval', (a) => `The HumindHub team checks every new account. You can ${a} once yours is approved — you’ll get a notification.`],
  rejected: ['Your account wasn’t approved', (a) => `You can still read everything, but you can’t ${a}.`],
  deactivated: ['Your account is deactivated', (a) => `Reactivate it with the button at the top of the page to ${a}.`],
  readonly: ['Your account is read-only', (a) => `You can’t ${a} right now.`],
};

// Inline version for places where a form would be (composer, account-only pages). `title`/`text` are for
// visitors; `action` finishes the sentence for signed-in accounts that cannot write ("You can post once…").
export function JoinCard({ title, text, compact, action = 'take part' }) {
  const { user, profile } = useAuth();
  const path = usePathname() || '/';
  const H = compact ? 'h3' : 'h2';
  if (user) {
    const kind = blockedKind(profile);
    const [heading, body] = STATUS_CARD[kind];
    return (
      <div className={'card join-card' + (compact ? ' compact' : '')} data-testid="status-card">
        <div><H>{heading}</H><p className="muted">{body(action)}</p></div>
        {kind === 'rejected' && <div className="row"><Link className="btn" href="/help#contact">Contact us</Link></div>}
      </div>
    );
  }
  const next = here(path);
  return (
    <div className={'card join-card' + (compact ? ' compact' : '')}>
      {title && <H>{title}</H>}
      {text && <p className="muted">{text}</p>}
      <div className="row">
        <Link className="btn pri" href={`/signup?next=${next}`}>Join — free</Link>
        <Link className="btn" href={`/login?next=${next}`}>Log in</Link>
      </div>
    </div>
  );
}

// One-line version, e.g. under comments: "Log in or join free to reply."
export function JoinLine({ what }) {
  const { user, profile } = useAuth();
  const path = usePathname() || '/';
  if (user) {
    const kind = blockedKind(profile);
    const msg = kind === 'pending' ? `You can ${what} once your account is approved.`
      : kind === 'rejected' ? `Your account wasn’t approved, so you can’t ${what}.`
      : kind === 'deactivated' ? `Reactivate your account to ${what}.`
      : `Your account is read-only, so you can’t ${what} right now.`;
    return <p className="small join-line">{msg}</p>;
  }
  const next = here(path);
  return <p className="small join-line"><Link href={`/login?next=${next}`}>Log in</Link> or <Link href={`/signup?next=${next}`}>join free</Link> to {what}.</p>;
}
