// Live health probe used by the Control Centre. Measures real round-trips from this server to
// each backing service. Returns no secrets and no user data.
export const dynamic = 'force-dynamic';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const started = Date.now();

async function probe(path) {
  const t = performance.now();
  try {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`${URL_}${path}`, { headers: { apikey: KEY }, cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    return { ok: r.ok, status: r.status, ms: Math.round(performance.now() - t) };
  } catch (e) {
    return { ok: false, status: 0, ms: Math.round(performance.now() - t), error: e.name === 'AbortError' ? 'timeout' : 'unreachable' };
  }
}

export async function GET() {
  if (!URL_ || !KEY) return Response.json({ ok: false, error: 'not configured' }, { status: 503 });
  const [auth, database_api, storage] = await Promise.all([probe('/auth/v1/health'), probe('/rest/v1/'), probe('/storage/v1/version')]);
  const ok = auth.ok && database_api.ok && storage.ok;
  return Response.json({
    ok, checked_at: new Date().toISOString(),
    app: { instance_uptime_s: Math.round((Date.now() - started) / 1000), node: process.version, region: process.env.VERCEL_REGION || null },
    services: { auth, database_api, storage },
  }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
