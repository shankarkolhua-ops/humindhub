// Shared story query fragments and helpers (server + client).
export const CARD_COLS = 'id,slug,title,subtitle,excerpt,cover_url,reading_minutes,published_at,category,tags,recommends,comments_count,featured_at,ai_disclosure,user_id,author:profiles!stories_user_id_fkey(username,name,avatar_url,role)';
export const AI_LABEL = { none: null, assisted: 'Written with AI assistance', generated: 'Substantially AI-generated' };
export const storyUrl = (s) => `/stories/${s.slug}`;
export function authorName(a) { return a?.name || 'HumindHub member'; }
