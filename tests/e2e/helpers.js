// Test helpers: local Supabase admin API, SQL, Mailpit and TOTP. Local development stack only.
const { execFileSync } = require('child_process');
const { expect } = require('@playwright/test');
const crypto = require('crypto');

const API = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const MAIL = process.env.MAILPIT_URL || 'http://127.0.0.1:54324';
// Well-known service key of the *local* Supabase CLI stack (never a production secret).
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const uid = () => crypto.randomBytes(4).toString('hex');

// New accounts wait for staff approval. Most tests need ordinary members, so users are approved by default
// (`approved: false` leaves them waiting); approval.spec.js tests the real approval flow.
async function createUser({ username, name, password = 'Passw0rd!x', confirmed = true, approved = true }) {
  const email = `${username}@e2e.test`;
  const r = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: confirmed, user_metadata: { username, name: name || username } }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('createUser failed: ' + JSON.stringify(j));
  if (approved) approve(j.id);
  return { id: j.id, email, password, username };
}
// What admin_approve_user leaves behind: an active account in the starter study rooms.
function approve(id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('not a user id: ' + id);
  sql(`update profiles set status = 'active' where id = '${id}';
       insert into members (conversation_id, user_id) select id, '${id}' from conversations where is_group and auto_join on conflict do nothing`);
}

const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

// A user's own access token (password grant), for calling the APIs directly as that user.
async function userToken({ email, password }) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('login failed: ' + JSON.stringify(j));
  return j.access_token;
}
// Upload straight to the storage API as that user; returns { status, message }.
async function storagePut(token, path, type, body) {
  const r = await fetch(`${API}/storage/v1/object/media/${path}`, {
    method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': type }, body,
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, message: j.message || j.error || '' };
}

function sql(query) {
  return execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atc', query], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// RFC 6238 TOTP (SHA-1, 30 s, 6 digits).
function totp(secretB32, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secretB32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30) + offset));
  const h = crypto.createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}

async function latestEmailLink(to, { subjectIncludes, timeout = 15000 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const r = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent('to:' + to)}`);
    const j = await r.json();
    const m = (j.messages || []).find((x) => !subjectIncludes || x.Subject.includes(subjectIncludes));
    if (m) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      const body = full.HTML || full.Text || '';
      const link = body.match(/href="([^"]+)"/)?.[1] || body.match(/https?:\/\/\S+/)?.[0];
      if (link) return link.replace(/&amp;/g, '&');
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('No email for ' + to);
}
async function latestEmailCode(to, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const j = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent('to:' + to)}`)).json();
    if (j.messages?.length) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${j.messages[0].ID}`)).json();
      const code = (full.Text || full.HTML || '').match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('No code email for ' + to);
}

async function login(page, user, { totpSecret } = {}) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  if (totpSecret) {
    await page.waitForURL(/\/mfa/);
    await page.getByLabel('Code').fill(totp(totpSecret));
    await page.getByRole('button', { name: 'Verify' }).click();
  }
  await page.waitForURL((u) => !/\/(login|mfa)/.test(u.pathname));
}

// Log out ends with a full page load (nothing of the previous user stays in memory); wait for it.
async function logout(page) {
  const loaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Log out' }).click();
  await loaded;
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toBeVisible();
}

// Enrol TOTP through the real Settings UI; returns the secret.
async function enableTotp(page) {
  await page.goto('/settings?tab=security');
  await page.getByRole('button', { name: 'Turn on 2FA' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent()).trim();
  await page.getByLabel('2. Enter the 6-digit code it shows').fill(totp(secret));
  await page.getByRole('button', { name: 'Verify and turn on' }).click();
  await page.getByText('Two-factor authentication is on.').waitFor();
  return secret;
}

// Photos with metadata, to prove uploads lose it. A real JPEG (encoded by the browser) with an EXIF
// segment whose Make tag holds `marker`; and a PNG with a tEXt chunk holding `marker`.
async function jpegWithExif(page, marker) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 16; c.height = 8;
    const x = c.getContext('2d'); x.fillStyle = '#2a7'; x.fillRect(0, 0, 16, 8);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const jpeg = Buffer.from(b64, 'base64');
  const text = Buffer.from(marker + '\0', 'latin1');
  const ifd = Buffer.alloc(18);
  ifd.writeUInt16LE(1, 0);          // one entry
  ifd.writeUInt16LE(0x010f, 2);     // tag: Make
  ifd.writeUInt16LE(2, 4);          // type: ASCII
  ifd.writeUInt32LE(text.length, 6);
  ifd.writeUInt32LE(8 + 18, 10);    // value right after TIFF header + IFD
  ifd.writeUInt32LE(0, 14);         // no next IFD
  const tiff = Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]), ifd, text]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4); head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, payload, jpeg.subarray(2)]);
}
function pngWithText(png, marker) {
  const data = Buffer.from('Comment\0' + marker, 'latin1');
  const type = Buffer.from('tEXt', 'latin1');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(require('zlib').crc32(Buffer.concat([type, data])) >>> 0);
  const iend = png.length - 12;
  return Buffer.concat([png.subarray(0, iend), len, type, data, crc, png.subarray(iend)]);
}

// The app's own alerts (Next.js also renders an empty role="alert" route announcer).
const alertBox = (page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

module.exports = { alertBox, userToken, storagePut, uid, createUser, approve, sql, totp, latestEmailLink, latestEmailCode, login, logout, enableTotp, jpegWithExif, pngWithText };
