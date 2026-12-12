import Link from 'next/link';
export const metadata = { title: 'Terms of use' };
export default function Terms() {
  return (
    <article className="article">
      <h1>Terms of use</h1>
      <p className="muted">By creating an account or using HumindHub you agree to these terms. Last updated: December 2026.</p>
      <h2>Your account</h2>
      <p>Provide accurate information, keep your password secret and turn on two-factor authentication. You are responsible for activity on your account. One person, one account; don’t impersonate others.</p>
      <p>The HumindHub team reviews every new account before it can post, reply, like, follow, message or join groups, and may decline an account. While you wait, or if your account is declined, you can still read everything and you can delete your account at any time.</p>
      <h2>Your content</h2>
      <p>You own what you create. You grant HumindHub a worldwide, non-exclusive, royalty-free licence to host, display and distribute your content on HumindHub so the service can work. This licence ends when you delete the content, except for copies others have legitimately shared or that we must keep by law. Only upload material you have the right to share.</p>
      <h2>Acceptable use</h2>
      <p>Follow the <Link href="/guidelines">Community Guidelines</Link> and the <Link href="/stories/guidelines">Stories publishing guidelines</Link>. Do not break the law, attack the service, scrape it at scale, send spam, or try to access accounts or data that are not yours.</p>
      <h2>Moderation</h2>
      <p>We may remove content or restrict accounts that break these terms. You will be told why, and you can appeal within 60 days. Suspensions make an account read-only for a period; bans end access. Serious illegal content may be reported to the authorities.</p>
      <h2>Copyright</h2>
      <p>We respond to valid notices of infringement. See the <Link href="/copyright">copyright policy</Link>. Repeat infringers lose their accounts.</p>
      <h2>Service changes and availability</h2>
      <p>HumindHub is provided “as is”. We work hard to keep it available and secure but cannot guarantee uninterrupted service. We may change features; we will announce material changes to these terms in advance.</p>
      <h2>Ending your account</h2>
      <p>You can delete your account at any time from Settings. We may close accounts that seriously or repeatedly violate these terms.</p>
      <h2>Contact</h2>
      <p><Link href="/help">Help &amp; Support</Link> · supporthumindhub@gmail.com</p>
    </article>
  );
}
