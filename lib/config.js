export const KINDS = {
  learn: { name: 'Learn', hint: 'Share notes, a question or a study resource', cats: ['Notes', 'Question', 'Resource', 'Exam update'] },
  env: { name: 'Protect Environment', hint: 'Describe the problem and suggest a practical solution', cats: ['Garbage', 'Plastic', 'Roads', 'Water', 'Trees', 'Drainage', 'Other'] },
  talk: { name: 'Discussions', hint: 'Start a useful, respectful discussion', cats: ['Education', 'Science & tech', 'AI', 'Environment', 'Career', 'Research'] },
};
export const STATUS = { open: 'Open', in_progress: 'In progress', solved: 'Solved' };
export const REPORT_CATEGORIES = [
  ['spam', 'Spam or scam'], ['abuse', 'Abuse'], ['harassment', 'Harassment or bullying'], ['hate', 'Hate speech'],
  ['misinformation', 'Misinformation'], ['plagiarism', 'Plagiarism'], ['copyright', 'Copyright infringement'],
  ['political', 'Political campaigning'], ['sexual', 'Sexual content'], ['violence', 'Violence or threats'],
  ['privacy', 'Shares private information'], ['other', 'Something else'],
];
export const clean = (s) => (s || '').replace(/[^\w ]/g, '').trim();
export const ago = (t) => {
  const m = Math.max(0, (Date.now() - new Date(t)) / 6e4 | 0);
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? (m / 60 | 0) + ' h ago' : m < 43200 ? (m / 1440 | 0) + ' d ago' : fmtDate(t);
};
export const fmtDate = (t) => new Date(t).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
export const fmtNum = (n) => (n == null ? '—' : Number(n).toLocaleString('en'));
export const fmtBytes = (b) => {
  if (b == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = Number(b);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
};
