// Helpers for passwordless one-time-code login (email or SMS) via Supabase Auth.
// Codes are generated, sent, rate-limited and verified by Supabase's servers, never in the browser.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const RESEND_SECONDS = 60; // Supabase's default minimum gap between codes for one user
export const CODE_RE = /^\d{6,10}$/; // Supabase OTP length is 6 by default, configurable up to 10

// Turn "+91 98765-43210" into E.164 "+919876543210". Returns null if it is not a valid international number.
export function normalizePhone(raw) {
  const s = String(raw || '').replace(/[\s().-]/g, '');
  const e164 = s.startsWith('00') ? '+' + s.slice(2) : s;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

export function maskTarget(channel, value) {
  if (channel === 'phone') return value.slice(0, 3) + ' •••• ' + value.slice(-3);
  const [user, domain] = value.split('@');
  return (user.length <= 2 ? user[0] + '•' : user.slice(0, 2) + '•••') + '@' + domain;
}

// "Signups not allowed for otp" means: no account for this email/phone on the log-in tab.
export const isNoAccount = (e) => !!e && /signups? not allowed|user not found/i.test(e.message);
export const isRateLimited = (e) => !!e && (e.status === 429 || /rate limit|too many|for security purposes/i.test(e.message));

export function friendly(error) {
  const m = error?.message || 'Something went wrong. Please try again.';
  if (isRateLimited(error)) return 'Too many attempts. Please wait a minute and try again.';
  if (/expired|invalid|token/i.test(m) && /otp|token|code/i.test(m)) return 'That code is wrong or has expired. Check it, or send a new one.';
  if (/sms|phone provider|unsupported phone/i.test(m)) return 'We could not send a text to that number. Check it, or use email instead.';
  if (/database error/i.test(m)) return 'That username was just taken. Please pick another.';
  return m;
}
