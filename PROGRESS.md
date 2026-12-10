# HumindHub — progress checklist

Branch `claude/tender-davinci-vxqrjs`, 2026-12-10. A feature is marked done only when it is built
**and** an automated test exercises it.

| Mark | Meaning |
|---|---|
| ✅ E2E | Built; a Playwright test drives it through the real UI against the real backend |
| ✅ DB | Built; enforced in Postgres and proven by pgTAP (`supabase/tests/`) |
| 🟡 | Built, but no automated test asserts it (manual check only, or none) |
| ❌ | Not built |

## Verification (last full run)

| Check | Result |
|---|---|
| `npm run db:reset` — all 13 migrations from an empty database | applies cleanly |
| `npm run test:db` — pgTAP | **103 / 103 pass** |
| `npm run test:e2e` — Playwright, production build | **22 / 22 pass** (19 desktop, 3 Pixel 7) |
| Content-Security-Policy | every e2e test also fails on any CSP violation in any page it opens |
| `next build` | compiles; every route dynamic (per-request CSP nonce) |
| `next dev` under the CSP | pages hydrate, login works, no violations (manual smoke script) |

## Phase 1 — Setup and design system
- ✅ E2E Next.js 14 App Router + Supabase local stack (`npm run db:start`), env template, scripts.
- ✅ E2E Design tokens, dark theme, responsive layout: no sideways scrolling on 11 public and 18
  member routes on a Pixel 7 and on 5 public routes at 360 px; 44 px tap targets in the bottom bar; accessible drawer (focus moves in and
  back, Escape closes, hidden from the accessibility tree when closed).
- 🟡 Light/dark toggle (stored in localStorage, applied before first paint) — not asserted.

## Phase 2 — Homepage and 3D interface
- ✅ E2E Homepage renders for visitors and members (mobile + desktop runs).
- 🟡 Canvas globe (decorative 3D; pauses off-screen or in a hidden tab; one static frame under
  reduced motion) — no visual regression test.
- 🟡 Public stats on the homepage come from a live database function (`public_stats()`), not sample
  numbers — the values are not asserted by a test.

## Phase 3 — Authentication and profiles
- ✅ E2E Sign-up → verification email (Mailpit) → unverified login refused → link → login → logout.
- ✅ E2E Username availability check while typing; reserved names refused (✅ DB).
- ✅ E2E Wrong password: one generic message, no hint which field was wrong.
- ✅ E2E Forgot password → email link → new password works, old one fails.
- ✅ E2E Protected pages redirect to login and back.
- ✅ E2E TOTP 2FA: enrol, login then requires a code, aal1 sessions bounced to `/mfa`.
- ✅ DB Once 2FA is on, a password-only (aal1) session reads and writes nothing of that user.
- ✅ E2E Active sessions listed; ✅ E2E data export (JSON download).
- ✅ E2E Deactivate (hidden from everyone else) → reactivate; delete account removes it.
- ✅ E2E Profile visibility: public (visitors too) vs members-only.
- 🟡 Onboarding page (profile setup after a username collision or Google sign-up).
- 🟡 Google login — code path behind `NEXT_PUBLIC_GOOGLE_AUTH`; no provider configured locally, untested.
- 🟡 Email change; "Sign out all other devices".
- ❌ MFA recovery codes (a lost authenticator needs a support-assisted reset).

## Phase 4 — Database and backend
- ✅ DB Row Level Security on every table; column-level grants hide private columns (`last_seen_at`…).
- ✅ DB RBAC: 5 roles, permission matrix, `has_perm()` false without an aal2 session; rank rules
  (a moderator cannot suspend an admin or a peer, an admin cannot create admins, nobody changes their
  own role, moderators cannot ban or suspend beyond 30 days).
- ✅ DB Append-only audit log (update/delete/truncate refused) — also checked through the UI (✅ E2E).
- ✅ DB Suspension = read-only account; ban also blocks sign-in at the auth layer.
- ✅ DB Visitors (anon role) cannot read messages, memberships, notifications, reports, the audit log
  or reading history, nor call personal recommendations (9 more private tables are revoked the same
  way in migration 1000 without a dedicated assertion).
- ✅ DB User-supplied media URLs must be files in the owner's folder of the `media` bucket.
- 🟡 Per-user rate limits (posts, comments, messages, stories, reports) — triggers exist, not tested.

## Phase 5 — Learning and notes sharing
- ✅ E2E Notes require a file (PDF), stored in the author's folder and linked from the post.
- ✅ E2E Learn posts: like, save, reply; the author gets a notification; saved posts on own profile.
- 🟡 Explore/search — the page renders on mobile; search results are not asserted.

## Phase 6 — Stories and publishing editor (Medium-style)
- ✅ E2E Editor: H2–H4, bold, italic, quote, bullet/numbered lists, link, code block, table, YouTube
  embed, inline image with alt text, cover image; toolbar keeps focus (no lost keystrokes).
- ✅ E2E Word count and reading time: editor and database agree (66 words).
- ✅ E2E Autosave survives reload; a second tab cannot silently overwrite (conflict shown).
- ✅ E2E Preview uses the same allow-list renderer as readers get.
- ✅ E2E Publish validates the originality confirmation, category, tags, SEO fields, AI disclosure.
- ✅ E2E Drafts are private: other members cannot open or detect them; unpublished slugs 404.
- ✅ E2E Readers: anonymous read; a view on open, a read only at the end; recommend, save, follow,
  respond; author reply labelled; library (saved + reading history).
- ✅ E2E Author dashboard shows exactly the recorded views/reads/recommends and per-day series.
- ✅ E2E Uploads: non-images refused in the UI; storage itself refuses HTML/SVG and other folders.
- 🟡 Share button, related stories ("More to read"), Latest / Trending / Editor's picks /
  Recommended for you lists, category and tag pages — implemented, content not asserted.
- Visibility is draft (private) or published (public); there is no "followers only" mode.

## Phase 7 — Real-time chat and media sharing
- ✅ E2E Direct messages delivered live (no reload) both ways.
- ✅ E2E Image attachments in the private `chat` bucket, shown through 1-hour signed links; no public
  URL; an outsider can neither read the messages nor sign the file (also ✅ DB, 10 assertions).
- ✅ E2E Voice notes: record (fake microphone), preview, send, the other member gets a player.
- ✅ E2E Deleting a message deletes its file.
- ✅ E2E Study groups: create public/private, join from the directory, live messages; private groups hidden.
- ✅ E2E No staff role can read message content: not via REST, RPC or the Control Centre HTML.
- 🟡 Editing a message.
- ❌ End-to-end encryption. Messages are encrypted in transit and at rest by the host; no database
  policy lets staff read them, but the database operator technically can.

## Phase 8 — Environmental reporting
- ✅ E2E Report with an optional, coarse area (free text, ≤ 80 chars); only the author can change status.
- ✅ E2E Category filter on the feed.
- ✅ E2E Photos lose EXIF/GPS before upload (also avatars, covers, story and chat images).
- ❌ Map view; ❌ routing reports to authorities.

## Phase 9 — Admin dashboard and analytics (Control Centre)
- ✅ E2E Members and staff without 2FA are refused (the database says no, not just the UI).
- ✅ E2E Every overview figure equals the database's own count (no sample data anywhere).
- ✅ E2E Report → remove content with a reason → gone for the public → author notified.
- ✅ E2E User record view is itself audited; role change; 7-day suspension (not a ban); restore.
- ✅ E2E System tab shows live service checks (`/api/health`).
- ✅ DB Moderation report queue (a broken query was found and fixed by this test).
- ✅ DB Appeals reviewed by a different staff member; overturn restores content.
- ✅ DB Sensitive-data requests need a second staff approver.
- 🟡 Appeals, Support tickets, Privacy requests and Content (editor's picks) tabs — UI not driven by a test.
- Charts are 2D SVG with a data table; the 3D is decorative only (3D charts would hurt accuracy).

## Phase 10 — Legal pages, security and moderation
- ✅ E2E Terms, Privacy, Guidelines, Story guidelines, Copyright, About, Help render (mobile runs).
- ✅ E2E Security headers and a per-response CSP nonce on every script; injected markup cannot run
  script, use `javascript:` links, load third-party images, or frame the site.
- ✅ E2E + DB `javascript:` / third-party media URLs refused by the database and never rendered.
- ✅ E2E Report dialog (12 categories incl. plagiarism, copyright, privacy).
- ❌ CAPTCHA on sign-up/reset (configure Turnstile/hCaptcha in Supabase Auth before a public launch).
- The legal texts are drafts written for this product, **not legal advice** — have them reviewed.

## Phase 11 — Testing, debugging and deployment
- ✅ pgTAP + Playwright suites, `npm run test:db` / `npm run test:e2e`, CSP guard on every e2e test.
- 🟡 Deployment to Vercel + hosted Supabase documented in the README; not performed from here (needs
  your accounts). No CI workflow yet.

## Bugs found by the tests and fixed
1. Moderation report queue failed on every call (ambiguous column) → staff could not see reports.
2. Every feed, profile post list and Explore broke once likes/bookmarks existed (ambiguous embeds).
3. The editor dropped keystrokes after a toolbar click.
4. Database word counts split words at bold/italic boundaries.
5. Sign-out raced the route guard and bounced users to `/login?next=…`.
6. Closed mobile drawer stayed in the tab order; header overflowed at 360 px; 34 px tap targets.
7. Stored-XSS primitive and tracking pixels via user-supplied media URLs (see migration 1100).
8. Photos published their GPS position and device details.

## Known gaps and risks (most important first)
1. No end-to-end encryption for messages (see Phase 7). This is the largest gap against a
   privacy-first promise and needs its own design (key management, multi-device, recovery).
2. Revoked sessions keep working until their access token expires (≤ 1 h).
3. No CAPTCHA; per-user rate limits only. No MFA recovery codes.
4. Anonymous story views can be inflated (de-duplication for visitors is per browser session).
5. Signed chat links are bearer links for an hour.
6. Storage checks the declared MIME type, not the file's content.
7. Videos and documents keep their metadata (phone videos can contain GPS).
8. Realtime delete events reveal deleted message IDs (not content) to conversation members.
9. Profile pages are client-rendered (weak SEO); post categories are hard-coded.
10. Every page is rendered per request (cost of the nonce CSP); no CDN caching of HTML.
11. No background jobs (e.g. purge of deleted media, digest emails), no backups visible in-app.
