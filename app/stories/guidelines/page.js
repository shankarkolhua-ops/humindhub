import Link from 'next/link';
export const metadata = { title: 'Publishing guidelines' };
export default function Guidelines() {
  return (
    <article className="article">
      <h1>Stories publishing guidelines</h1>
      <p className="muted">HumindHub Stories exists for original, meaningful and educational writing. These rules apply to every story and response.</p>
      <h2>What belongs here</h2>
      <p>Educational articles, research summaries, science and technology explainers, environmental stories, essays, career experiences, personal reflections, short stories and other creative writing, and constructive opinions.</p>
      <h2>Not allowed</h2>
      <ul>
        <li>Political campaigning or party promotion, and content that tells people how to vote.</li>
        <li>Hate speech, harassment, threats, or attacks on people or groups.</li>
        <li>Misinformation presented as fact — especially about health, science, safety or elections.</li>
        <li>Plagiarism: copying someone else’s work, in whole or part, without permission and credit.</li>
        <li>Spam, advertising, link farms and engagement bait.</li>
        <li>Sexual content, graphic violence, or content that endangers minors.</li>
        <li>Private information about other people (addresses, phone numbers, documents).</li>
      </ul>
      <h2>Ownership and copyright</h2>
      <p>You keep full ownership of what you publish. By publishing you grant HumindHub a non-exclusive licence to display and distribute your story on the platform. Before publishing you must confirm that the work is yours, or that you have permission to publish it. If you republish something that first appeared elsewhere, add the original link as the canonical URL.</p>
      <p>Quote sparingly, attribute every quote, and link your sources. Only use images you created, have licensed, or that are openly licensed with attribution.</p>
      <h2>AI disclosure</h2>
      <p>Tell readers how AI was involved. Choose “Written with AI assistance” if you used AI for editing, outlining or research, and “Substantially AI-generated” if AI produced much of the text. The label appears on your story. Undisclosed AI-generated content may be removed. You remain responsible for accuracy.</p>
      <h2>Reporting, review and removal</h2>
      <p>Anyone can report a story or response. Moderators review reports against these guidelines and may remove content. When something of yours is removed, you are notified with the reason, and you can appeal within 60 days from <Link href="/settings?tab=moderation">Settings → Moderation &amp; appeals</Link>. Appeals are reviewed by a different staff member. Repeated or serious violations can lead to suspension or a ban.</p>
      <p>Rights holders can report plagiarism or copyright infringement using the Report button or the <Link href="/copyright">copyright notice form</Link>.</p>
      <h2>Editor’s picks</h2>
      <p>Moderators and editors feature stories that are original, well-sourced, clearly written and useful. Verified Contributors are members recognised for consistently high-quality work.</p>
    </article>
  );
}
