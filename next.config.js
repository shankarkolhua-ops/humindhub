// Security headers that are the same on every response. The per-request Content-Security-Policy
// (it carries a nonce) is set in middleware.js.
const HTTPS = (process.env.NEXT_PUBLIC_SITE_URL || '').startsWith('https://');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' }, // older browsers; CSP frame-ancestors covers the rest
  // Nothing about which page a reader was on leaves the site (all auth redirects pass explicit URLs;
  // the YouTube embed sets its own policy on the iframe).
  { key: 'Referrer-Policy', value: 'same-origin' },
  // Microphone for voice notes on this site only; nothing else.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=(), usb=(), browsing-topics=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  // Only once the site is served over HTTPS (browsers ignore it on http anyway). No `preload`:
  // joining the preload list is a deliberate, hard-to-undo decision for the domain owner.
  ...(HTTPS ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

module.exports = {
  eslint: { ignoreDuringBuilds: true },
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};
