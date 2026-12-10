import Link from 'next/link';
export const metadata = { title: 'Copyright policy' };
export default function Copyright() {
  return (
    <article className="article">
      <h1>Copyright &amp; plagiarism</h1>
      <p>Authors own their original work on HumindHub. We remove content that infringes copyright or plagiarises others when we receive a valid notice.</p>
      <h2>If you are a member</h2>
      <p>Use <b>Report → Copyright infringement</b> or <b>Plagiarism</b> on the story, post or comment, and include a link to the original work.</p>
      <h2>If you are not a member</h2>
      <p>Send a notice through <Link href="/help">Help &amp; Support</Link> with the category “Copyright report”, including:</p>
      <ol>
        <li>Your name and contact email, and whether you are the rights holder or authorised to act for them.</li>
        <li>A link to, or description of, the original work.</li>
        <li>The HumindHub link(s) to the infringing material.</li>
        <li>A statement that you believe in good faith the use is not authorised, and that the information in your notice is accurate.</li>
      </ol>
      <h2>What happens next</h2>
      <p>A moderator reviews the notice. If it is valid we remove the material and notify the member, who can appeal (for example, if they own the work or have a licence). Members who repeatedly infringe lose their accounts. Abusive or knowingly false notices may be ignored.</p>
    </article>
  );
}
