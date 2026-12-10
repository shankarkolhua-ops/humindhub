// URL allow-lists for anything user-supplied that ends up in an href or src. Server- and client-safe.

// Links: http(s), mailto and same-site paths only (never javascript:, data:, protocol-relative //host).
export function safeHref(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (/^(https?:\/\/|mailto:)/i.test(s)) return s.slice(0, 2000);
  if (/^\/(?!\/)/.test(s)) return s.slice(0, 2000);
  return null;
}

// Media (avatars, covers, attachments, story images): only files in this project's public `media`
// bucket, inside a user folder. Anything else is dropped, so a URL written straight to the API can
// neither run script nor make readers' browsers call a third-party server (tracking pixels).
// Mirrors the database constraints in 20260102001100_media_url_hardening.sql, plus the host check
// the database cannot do. The Content-Security-Policy (middleware.js) enforces the same in the browser.
const BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321').replace(/\/+$/, '');
export const MEDIA_PREFIX = `${BASE}/storage/v1/object/public/media/`;
const MEDIA_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}){1,4}$/i;

export function mediaUrl(u) {
  if (typeof u !== 'string' || u.length > 600 || !u.startsWith(MEDIA_PREFIX)) return null;
  return MEDIA_PATH.test(u.slice(MEDIA_PREFIX.length)) ? u : null;
}

export function youtubeId(src) {
  if (typeof src !== 'string') return null;
  const m = src.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
