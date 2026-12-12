export const metadata = { title: 'Privacy policy' };
export default function Privacy() {
  return (
    <article className="article">
      <h1>Privacy policy</h1>
      <p className="muted">Plain-language summary of what HumindHub collects, why, and your choices. Last updated: December 2026.</p>
      <h2>What we collect</h2>
      <ul>
        <li><b>Account:</b> email address, password (stored only as a salted hash by our authentication provider), and sign-in method.</li>
        <li><b>Profile:</b> name, username, optional bio and photo, and your profile visibility setting.</li>
        <li><b>Content you create:</b> posts, notes, uploads, stories, comments, reports, appeals and messages.</li>
        <li><b>Security data:</b> active sign-in sessions with a device description and network address, kept by our authentication provider to protect your account. You see a coarse version of this in Settings → Security.</li>
        <li><b>Account review:</b> whether your account has been approved, who approved or declined it and when, and the reason for a decline. This is kept in our audit log.</li>
        <li><b>Activity:</b> the hour you were last active (not exact times), which stories you read and how far (only to power your reading history and recommendations), and aggregate daily view and read counts per story.</li>
      </ul>
      <h2>What we do not do</h2>
      <ul>
        <li>We do not sell personal data or show third-party advertising.</li>
        <li>We do not track you across other websites, and we use no third-party analytics or tracking cookies. We use your browser’s storage only to keep you signed in, remember your theme, and back up unsaved story drafts on your device.</li>
        <li>We never publish your email, last-active time, sessions or reading history to other members. Authors only see aggregate view and read counts, never who read their story.</li>
        <li>We do not ask for or store your precise location. Environmental reports take an optional neighbourhood or city, never an exact address.</li>
      </ul>
      <h2>Private messages</h2>
      <p>Direct messages and group messages are visible only to members of that conversation. The application has no screen or database permission that lets moderators or administrators read them. Messages are encrypted in transit and at rest by our hosting provider, but they are <b>not end-to-end encrypted</b>: like most services, the infrastructure operator could technically access stored data. Access outside the app happens only when legally required, through a documented two-person approval process that is permanently logged.</p>
      <h2>Who can see what</h2>
      <p>HumindHub is open to read: published stories, posts, notes, comments, the study-group directory and public profiles can be read by anyone on the web, including people who are not signed in. Saving posts needs an account. Posting, replying, liking, following, joining groups and messaging need an account that the HumindHub team has approved. We check every new account before it can take part. Until it is approved, other people cannot see it.</p>
      <p>If your profile is <b>members-only</b>, people who are not approved members cannot open it. That means visitors and accounts still waiting for approval. Your posts, comments and stories are shown to them without your name or photo. Approved members can still see your profile. Drafts are visible only to you. Group messages and direct messages are never public. Profile pages ask search engines not to list them.</p>
      <p>Staff see what they need to run the service: moderators see reported content and moderation history; administrators can also see account emails and aggregate statistics, and they review each new account’s name, username, bio and email before approving it. Opening any member’s account record is written to an audit log that cannot be edited or deleted.</p>
      <h2>Your choices and rights</h2>
      <ul>
        <li><b>Export:</b> download all your data as JSON from Settings → Your data.</li>
        <li><b>Correct:</b> edit your profile and content at any time.</li>
        <li><b>Delete:</b> delete individual content, clear your reading history, or permanently delete your account (Settings → Account). Deletion removes your profile, content, messages you sent and uploaded files. Moderation records retained for safety keep no personal details.</li>
        <li><b>Deactivate:</b> hide your profile without deleting anything.</li>
        <li><b>Visibility:</b> choose a public or members-only profile.</li>
        <li><b>Account review:</b> if your account is declined, you can still read everything or delete your account. You can ask us for the reason through <a href="/help#contact">Help &amp; Support</a>.</li>
      </ul>
      <h2>Retention</h2>
      <p>We keep your data while your account exists. This includes accounts that were not approved, until you delete them. Client error reports are deleted after 30 days. Expired sessions are removed by our authentication provider.</p>
      <h2>Processors</h2>
      <p>HumindHub runs on Supabase (database, authentication, file storage) and Vercel (web hosting). They process data on our behalf under their data-processing terms.</p>
      <h2>Children</h2>
      <p>HumindHub is intended for users aged 13 and over. If you are under the age of digital consent in your country, use HumindHub only with a parent’s or guardian’s permission.</p>
      <h2>Contact</h2>
      <p>Questions or requests: <a href="/help">Help &amp; Support</a> or supporthumindhub@gmail.com.</p>
    </article>
  );
}
