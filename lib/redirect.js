// Only allow same-site relative paths as post-login destinations (prevents open redirects
// such as ?next=https://evil.example or ?next=//evil.example).
export function safeNext(value, fallback = '/feed/learn') {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (value.startsWith('/login') || value.startsWith('/reset')) return fallback;
  return value;
}
