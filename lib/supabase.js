import { createClient } from '@supabase/supabase-js';
import { stripImageMetadata } from './images';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321';
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'missing-anon-key';

// Browser client. PKCE flow: email links and OAuth return a one-time ?code= that is exchanged
// for a session, so tokens never appear in URLs or browser history.
export const supabase = createClient(url, key, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Stateless server client (anon role) for server components: public data only, RLS applies.
export function serverClient() {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  });
}

export const configured = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH === 'true';
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

// Report a client-side failure to the Control Centre (signed-in users only, rate limited server-side).
export function logEvent(kind, message, path) {
  supabase.rpc('log_app_event', {
    p_kind: kind, p_message: String(message || '').slice(0, 300),
    p_path: (path || (typeof location !== 'undefined' ? location.pathname : '')).slice(0, 200),
  }).then(() => {}, () => {});
}

// Upload into the caller's own folder of the public media bucket. Photos lose their metadata
// (GPS, device) first: everything in this bucket is publicly readable.
export async function uploadMedia(userId, original, folder = 'files', maxMb = 25) {
  if (!original || !original.size) throw new Error('Choose a file.');
  if (original.size > maxMb * 1024 * 1024) throw new Error(`File must be under ${maxMb} MB.`);
  const file = await stripImageMetadata(original);
  if (file.size > maxMb * 1024 * 1024) throw new Error(`File must be under ${maxMb} MB.`);
  const safe = file.name.replace(/[^\w.-]/g, '_').slice(-80);
  const path = `${userId}/${folder}/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from('media').upload(path, file, { contentType: file.type || undefined });
  if (error) { logEvent('upload_failed', error.message); throw new Error(error.message); }
  return { url: supabase.storage.from('media').getPublicUrl(path).data.publicUrl, path, type: file.type, name: file.name };
}
