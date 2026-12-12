'use client';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

// Reading is open to everyone. Actions that write (post, reply, like, save, follow, report, join a group,
// message) need an account. Instead of throwing visitors onto a login page, those actions open this dialog,
// which links to log in / join and returns them to the page they were on.
const Ctx = createContext({ ask: () => {} });
export const useJoinPrompt = () => useContext(Ctx);

// Where to send someone after they log in or join: the page they were reading (path + query only).
function here(path) {
  const q = typeof location !== 'undefined' ? location.search : '';
  return encodeURIComponent(path + q);
}

export function JoinPromptProvider({ children }) {
  const [req, setReq] = useState(null);
  const path = usePathname() || '/';
  // ask('like posts') → "Join HumindHub to like posts". { report: true } adds the no-account route for reporting.
  const ask = useCallback((why, opts = {}) => setReq({ reason: why || 'take part', report: !!opts.report }), []);
  useEffect(() => { setReq(null); }, [path]);
  const value = useMemo(() => ({ ask }), [ask]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {req && <JoinDialog reason={req.reason} report={req.report} path={path} onClose={() => setReq(null)} />}
    </Ctx.Provider>
  );
}

function JoinDialog({ reason, report, path, onClose }) {
  const box = useRef(null);
  const opener = useRef(null);
  useEffect(() => {
    opener.current = document.activeElement;
    box.current?.querySelector('a, button')?.focus();
    return () => { if (opener.current && opener.current.focus) opener.current.focus(); };
  }, []);
  // Escape closes; Tab stays inside the dialog.
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...box.current.querySelectorAll('a, button')];
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const next = here(path);
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="join-title" aria-describedby="join-text"
      onKeyDown={onKey} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal join" ref={box}>
        <h3 id="join-title">Join HumindHub to {reason}</h3>
        <p id="join-text" className="muted">Reading is open to everyone. An account lets you post, reply, save and message — it’s free.</p>
        {report && <p className="small">No account? You can still report harmful content through the <Link href="/help#contact" onClick={onClose}>Help page contact form</Link>.</p>}
        <div className="row" style={{ marginTop: 14 }}>
          <Link className="btn pri" href={`/signup?next=${next}`} onClick={onClose}>Join — free</Link>
          <Link className="btn" href={`/login?next=${next}`} onClick={onClose}>Log in</Link>
          <button type="button" className="ghost" onClick={onClose}>Not now</button>
        </div>
      </div>
    </div>
  );
}

// Inline version for places where a form would be (composer, reply box, account-only pages).
export function JoinCard({ title, text, compact }) {
  const path = usePathname() || '/';
  const next = here(path);
  return (
    <div className={'card join-card' + (compact ? ' compact' : '')}>
      {title && (compact ? <h3>{title}</h3> : <h2>{title}</h2>)}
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
  const path = usePathname() || '/';
  const next = here(path);
  return <p className="small join-line"><Link href={`/login?next=${next}`}>Log in</Link> or <Link href={`/signup?next=${next}`}>join free</Link> to {what}.</p>;
}
