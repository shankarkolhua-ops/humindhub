'use client';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';

const FAQ = [
  ['How do I report a problem near me?', 'Open Environment, tap New report, add a photo, title and description. The area is optional; never share an exact home address.'],
  ['Can I share PDFs and notes?', 'Yes. Attach a PDF or document in Learn. Only share material you have the right to share.'],
  ['How do I report abuse or copyright issues?', 'Use ⚑ Report on any post, or send a ticket below with the category “Copyright report”.'],
  ['How do I message someone privately?', 'Open their profile and tap Message, or search for them in Messages. Only the people in a conversation can read it.'],
  ['How do I publish a story?', 'Open Write, start a new story, and press Publish when you are ready. Drafts save automatically.'],
  ['How do I turn on two-factor authentication?', 'Go to Settings → Security → Turn on 2FA and scan the QR code with an authenticator app.'],
  ['I lost my 2FA device. What now?', 'Use another authenticator you enrolled. If you have none, send a ticket below with the category “Account recovery”. We will verify your identity before removing 2FA.'],
  ['How do I appeal a moderation decision?', 'Go to Settings → Moderation & appeals. If your account is banned and you cannot log in, send a ticket below with the category “Ban appeal”.'],
  ['How do I download or delete my data?', 'Settings → Your data lets you download everything. Settings → Account lets you deactivate or permanently delete your account.'],
];
export default function Help() {
  const { user } = useAuth();
  const [err, setErr] = useState(''); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr(''); setOk(false);
    const form = e.currentTarget, f = new FormData(form);
    const row = { user_id: user?.id ?? null, email: f.get('email').trim(), category: f.get('category'), subject: f.get('subject').trim(), message: f.get('message').trim() };
    if (!/^\S+@\S+\.\S+$/.test(row.email)) return setErr('Enter a valid email so we can reply.');
    if (row.subject.length < 3 || row.message.length < 10) return setErr('Please add a subject and a message (10+ characters).');
    setBusy(true);
    const { error } = await supabase.from('support_tickets').insert(row);
    setBusy(false);
    if (error) setErr(error.message); else { setOk(true); form.reset(); }
  }
  return (
    <>
      <h1>Help &amp; Support</h1>
      {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      <div className="box" id="contact"><h3>Contact us</h3>
        <form onSubmit={submit}>
          <select name="category" aria-label="Category">{['Technical issue', 'Report harmful content', 'Account', 'Account recovery (lost 2FA device)', 'Ban appeal', 'Copyright report', 'Privacy request', 'Feature suggestion', 'General feedback'].map((c) => <option key={c}>{c}</option>)}</select>
          <input name="email" type="email" placeholder="Your email" required />
          <input name="subject" placeholder="Subject" maxLength={100} required />
          <textarea name="message" rows={4} maxLength={2000} placeholder="How can we help?" required />
          {err && <div className="err">{err}</div>}{ok && <div className="small">Thanks! Your message has been sent.</div>}
          <button className="pri" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
        </form>
        <p className="small">Or email us at supporthumindhub@gmail.com</p></div>
    </>
  );
}
