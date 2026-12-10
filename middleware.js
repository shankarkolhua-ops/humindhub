// Per-request Content-Security-Policy with a fresh nonce.
//
// Next.js reads the nonce from the request's CSP header and stamps it on its own inline and framework
// scripts; the root layout stamps it on the theme script. 'strict-dynamic' lets those trusted scripts
// load the app's chunks. Nothing else runs: no injected <script>, no inline event handlers, no
// javascript: URLs, no eval (outside `next dev`). Images, media and API calls may only go to this site
// and the Supabase project, so user content cannot pull in third-party trackers; the page cannot be
// framed (clickjacking). Static headers that need no nonce live in next.config.js.
import { NextResponse } from 'next/server';

const SUPABASE = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321').origin;
const SUPABASE_WS = SUPABASE.replace(/^http/, 'ws');
const DEV = process.env.NODE_ENV === 'development';
const HTTPS = (process.env.NEXT_PUBLIC_SITE_URL || '').startsWith('https://');

function contentSecurityPolicy(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${DEV ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'", // React style attributes; styles cannot run script
    `img-src 'self' data: blob: ${SUPABASE}`,
    `media-src 'self' blob: ${SUPABASE}`,
    `connect-src 'self' ${SUPABASE} ${SUPABASE_WS}`,
    'frame-src https://www.youtube-nocookie.com',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(HTTPS ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function middleware(request) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const policy = contentSecurityPolicy(nonce);
  // Overwrite (never trust) any incoming values of these request headers.
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [{
    // Pages only: API routes return JSON, static files carry no inline script.
    source: '/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)',
    missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }],
  }],
};
