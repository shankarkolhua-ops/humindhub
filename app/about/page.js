import Link from 'next/link';
export const metadata = { title: 'About' };
export default function About() {
  return (
    <article className="article">
      <h1>About HumindHub</h1>
      <p>HumindHub is a student-first platform built on three ideas: <b>learn together, share knowledge, improve society</b>. We help people study, publish what they know, discuss useful ideas and take practical action on local environmental problems. It is not an entertainment or political platform.</p>
      <h2>Our principles</h2>
      <ul>
        <li><b>Privacy first.</b> Minimal data, no ads, no trackers, private messages that staff cannot open.</li>
        <li><b>Accountable moderation.</b> Clear rules, reasons for every decision, independent appeals, and an audit log of every staff action.</li>
        <li><b>Authors own their work.</b> Original writing, honest AI disclosure, and respect for copyright.</li>
        <li><b>Accessible to all.</b> Fast on low-end phones, keyboard and screen-reader friendly, light and dark modes.</li>
      </ul>
      <p><Link href="/guidelines">Community guidelines</Link> · <Link href="/privacy">Privacy policy</Link> · <Link href="/terms">Terms of use</Link> · <Link href="/copyright">Copyright</Link></p>
    </article>
  );
}
