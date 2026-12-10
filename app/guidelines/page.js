import Link from 'next/link';
export const metadata = { title: 'Community guidelines' };
export default function Guidelines() {
  return (
    <article className="article">
      <h1>Community guidelines</h1>
      <p className="muted">HumindHub is for learning, sharing knowledge and improving society. Keep it respectful, informative and constructive.</p>
      <h2>Do</h2>
      <ul><li>Share accurate, useful knowledge and cite sources.</li><li>Disagree with ideas, not people.</li><li>Credit others’ work.</li><li>Report problems instead of escalating them.</li></ul>
      <h2>Don’t</h2>
      <ul>
        <li><b>Political campaigning</b> or party promotion. Discussing policy and civic issues respectfully is fine; telling people how to vote is not.</li>
        <li><b>Hate speech</b>, harassment, bullying, threats or personal attacks.</li>
        <li><b>Misinformation</b> presented as fact, particularly about health, science or safety.</li>
        <li><b>Plagiarism</b> or copyright infringement.</li>
        <li><b>Spam</b>, scams, advertising or irrelevant entertainment.</li>
        <li><b>Sexual or graphic violent content</b>, or anything that endangers minors.</li>
        <li><b>Private information</b>: never share anyone’s exact home location, phone number, documents or private messages.</li>
      </ul>
      <h2>Enforcement</h2>
      <p>Moderators review reports and may remove content, make accounts read-only for a period (suspension) or ban accounts. Every action is logged with a reason and you are notified. You can appeal from <Link href="/settings?tab=moderation">Settings → Moderation &amp; appeals</Link>; appeals are reviewed by a different staff member. Banned members can appeal through <Link href="/help">Help &amp; Support</Link>.</p>
      <h2>Staff conduct</h2>
      <p>Staff act only through audited tools, cannot moderate their own content, cannot act on staff of equal or higher role, and cannot read private messages.</p>
    </article>
  );
}
