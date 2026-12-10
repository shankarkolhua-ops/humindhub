'use client';
import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { REPORT_CATEGORIES } from '../lib/config';

// Report any content type. The database resolves the owner and ignores client-supplied status fields.
export default function ReportDialog({ type, id, userId, onClose }) {
  const [cat, setCat] = useState('spam'); const [reason, setReason] = useState(''); const [url, setUrl] = useState('');
  const [err, setErr] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr('');
    if (reason.trim().length < 3) return setErr('Describe the problem (3+ characters).');
    if (url && !/^https?:\/\//.test(url)) return setErr('Evidence link must start with http:// or https://');
    setBusy(true);
    const { error } = await supabase.from('reports').insert({ reporter_id: userId, target_type: type, target_id: id, category: cat,
      reason: reason.trim().slice(0, 300), evidence_url: url.trim() || null });
    setBusy(false);
    if (error) setErr(error.code === '23505' ? 'You have already reported this.' : error.message); else setDone(true);
  }
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="rep-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3 id="rep-title">Report {type.replace('_', ' ')}</h3>
        {done ? <><p>Thank you. Moderators will review this report. You can see its status in your data export.</p><button className="pri" onClick={onClose}>Close</button></> : (
          <form onSubmit={submit}>
            <label htmlFor="rc">What’s wrong?</label>
            <select id="rc" value={cat} onChange={(e) => setCat(e.target.value)}>{REPORT_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <label htmlFor="rr">Details</label>
            <textarea id="rr" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required />
            {(cat === 'plagiarism' || cat === 'copyright') && <>
              <label htmlFor="ru">Link to the original work</label>
              <input id="ru" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
              <p className="field-hint">Rights holders who are not members can file a notice from the <a href="/copyright">copyright page</a>.</p></>}
            {err && <div className="err" role="alert">{err}</div>}
            <div className="row" style={{ marginTop: 10 }}><button className="pri" disabled={busy}>{busy ? 'Sending…' : 'Submit report'}</button><button type="button" className="ghost" onClick={onClose}>Cancel</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
