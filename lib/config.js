export const KINDS = {
  learn: { name: 'Learn', hint: 'Share notes, a question or a study resource', cats: ['Notes', 'Question', 'Resource', 'Exam update'] },
  env: { name: 'Protect Our Environment', hint: 'Describe the problem and suggest a practical solution', cats: ['Garbage', 'Plastic', 'Roads', 'Water', 'Trees', 'Drainage', 'Other'] },
  talk: { name: 'Discuss', hint: 'Start a useful, respectful discussion', cats: ['Education', 'Science & tech', 'AI', 'Environment', 'Career', 'Research'] },
};
export const STATUS = { open: 'Open', in_progress: 'In progress', solved: 'Solved' };
export const clean = (s) => (s || '').replace(/[^\w ]/g, '').trim();
export const ago = (t) => { const m = Math.max(0, (Date.now() - new Date(t)) / 6e4 | 0); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? (m / 60 | 0) + ' h ago' : (m / 1440 | 0) + ' d ago'; };
