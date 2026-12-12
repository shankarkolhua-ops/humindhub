# HumindHub — progress checklist

Branch `claude/tender-davinci-vxqrjs`, 2026-12-12. A feature is marked done only when it is built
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
| `npm run db:reset` — all 15 migrations from an empty database | applies cleanly |
| `npm run test:db` — pgTAP | **175 / 175 pass** (111 + 64 for account approval) |
| `npm run test:e2e` — Playwright, production build | **30 / 30 pass** (27 desktop, 3 Pixel 7) |
| Content-Security-Policy | every e2e test also fails on any CSP violation in any page it opens |
| `next build` | compiles; every route dynamic (per-request CSP nonce) |
| Deliberate breakage (approval) | dropping the upload rule failed exactly the upload test; letting waiting accounts write, or removing the live unlock, failed the approval browser tests |
| `next dev` under the CSP | pages hydrate, login works, no violations (manual smoke script) |

## Phase 1 — Setup and design system
- ✅ E2E Next.js 14 App Router + Supabase local stack (`npm run db:start`), env template, scripts.
- ✅ E2E Design tokens, dark theme, responsive layout: no sideways scrolling on 16 visitor and 18
  member routes on a Pixel 7 and on 5 public routes at 360 px; 44 px tap targets in the bottom bar; accessible drawer (focus moves in and
  back, Escape closes, hidden from the accessibility tree when closed).
- 🟡 Light/dark toggle (stored in localStorage, applied before first paint) — not asserted.

## Open reading — no login wall (2026-12-12)
- ✅ E2E Visitors read Home, Learn, Notes, Environment, Discussions, Stories and story pages, Study
  Groups, Explore search and public profiles (stories and posts) without an account, and are never
  sent to the login page.
- ✅ E2E Like, save, report, reply, follow, recommend, join or create a group: visitors get a "Join
  HumindHub to …" dialog (focus kept inside, Escape closes and returns focus) and nothing is written.
  Logging in from the dialog returns to the same page, where the action then works.
- ✅ E2E Account pages (write, editor, messages, notifications, settings, profile, library, Control
  Centre) show a join card in place and make no requests for private data.
- ✅ E2E The menu and the phone bar show visitors reading sections only (Write, Messages,
  Notifications, Profile appear after logging in).
- ✅ E2E Members-only authors appear to visitors as "A member" / "HumindHub member", with no name,
  photo or profile link; signed-in members still see them.
- ✅ E2E + DB The API gives visitors public content only: removed posts, drafts and members-only
  profiles return nothing; the group directory (`group_directory()`, now open to visitors, migration
  1200) lists public groups without member details; writes are refused.
- ✅ E2E Profile pages tell search engines not to index them (`noindex`); story pages do not.
- 🟡 Visitors can report harmful content through the Help page form (new "Report harmful content"
  category, linked from the join dialog's report variant); the category itself is not asserted.
- No sample content anywhere: a fresh database has no people, posts or stories, only the three
  starter study rooms from the original schema (General, Study help, Environment). Home-page figures
  appear only when they are above zero. The website preview was rebuilt from an empty database.

## Owner approval of new accounts (2026-12-12)
Asked for: people can take part only after the owner allows them. Reading stays open to everyone.
- ✅ DB New accounts start as `pending` (migration 1300). A waiting or declined account cannot post,
  comment, like, follow, write stories, start or join chats, create groups, upload files or change its
  own status. It can edit its profile, save posts, report content and export its data.
- ✅ DB Waiting and declined accounts are hidden from everyone else. Members-only profiles are hidden
  from waiting accounts as well as from visitors (`is_approved()`).
- ✅ DB + E2E Join requests: only Admins and Super Admins with a 2FA session can list, approve or
  decline; moderators and members cannot. Only verified emails are listed. Declining needs a reason,
  kept in the audit log and not shown to the person. Approval adds the starter study rooms. Every
  decision is audited and the person gets an "Account update" notification.
- ✅ DB Staff decide only on accounts below their own role. Waiting accounts cannot be suspended or
  banned (they are declined instead).
- ✅ DB `bootstrap_owner(email)` makes the first Super Admin, once, for a verified email, and only
  from the SQL editor (the website cannot call it).
- ✅ E2E A waiting account sees a banner and plain explanations (dialog, reply note, composer card,
  Write and Messages pages) instead of errors. The database refuses its direct API writes and uploads,
  and nobody else can look it up.
- ✅ E2E Approval unlocks the person's open page without a reload (live notification).
- ✅ E2E The sign-up page says accounts are checked; a declined person sees a neutral notice without
  the reason.
- 🟡 Approve and Reject in the Users tab record view (same database functions, tested through Join
  requests); the count badge on the Join requests tab.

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
- ✅ E2E No login wall: account pages show a join card in place (no redirect); logging in from it
  returns to the page.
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
- ✅ DB Visitors (anon role) cannot read messages, memberships, conversations, notifications, reports,
  the audit log, reading history, saved posts or stories, or support tickets; cannot post, join groups
  or call personal recommendations. ✅ E2E The same through the REST API for 12 private tables.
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
- ✅ GitHub Pages static preview in `docs/` (built by `scripts/preview`). `npm run preview:check` opens
  all 34 pages at three sizes served under `/humindhub/` like GitHub Pages: no errors or blocked
  requests, the join dialog works, forms send nothing, no test data or keys. Changing the page's script
  (its hash no longer matches the security policy) or linking a file from the site root makes it fail.
  This is a preview only; the working app needs a server host (see README, section 2b).

## Bugs found by the tests and fixed
1. Moderation report queue failed on every call (ambiguous column) → staff could not see reports.
2. Every feed, profile post list and Explore broke once likes/bookmarks existed (ambiguous embeds).
3. The editor dropped keystrokes after a toolbar click.
4. Database word counts split words at bold/italic boundaries.
5. Sign-out raced the route guard and bounced users to `/login?next=…`.
6. Closed mobile drawer stayed in the tab order; header overflowed at 360 px; 34 px tap targets.
7. Stored-XSS primitive and tracking pixels via user-supplied media URLs (see migration 1100).
8. Photos published their GPS position and device details.
9. Accounts still waiting for approval could see members-only profiles (being signed in counted as
   being a member). Found while building the approval step; fixed with `is_approved()`.

## Known gaps and risks (most important first)
1. **Launch blocker: email.** Supabase's built-in sender only delivers to the project team's own
   addresses, with a low hourly limit. Until a real email provider (custom SMTP) is set up, other
   people cannot verify their email, so they never reach the Join requests list.
2. No end-to-end encryption for messages (see Phase 7). This is the largest gap against a
   privacy-first promise and needs its own design (key management, multi-device, recovery).
3. Revoked sessions keep working until their access token expires (≤ 1 h).
4. No CAPTCHA; per-user rate limits only. No MFA recovery codes.
5. Anonymous story views can be inflated (de-duplication for visitors is per browser session).
6. Likes and follows are readable by anyone through the API (user IDs, not names). Now that reading
   is open, consider exposing counts only.
7. Visitors report harmful content by the Help form (it arrives as a support ticket), not in the
   moderation queue.
8. Signed chat links are bearer links for an hour.
9. Storage checks the declared MIME type, not the file's content.
10. Videos and documents keep their metadata (phone videos can contain GPS).
11. Realtime delete events reveal deleted message IDs (not content) to conversation members.
12. Profile pages are client-rendered (weak SEO); post categories are hard-coded.
13. Every page is rendered per request (cost of the nonce CSP); no CDN caching of HTML.
14. No background jobs (e.g. purge of deleted media, digest emails), no backups visible in-app.
15. Join requests are in-app only: the owner gets no email when someone signs up (the Control Centre
    tab shows a count). Approval stops spam accounts from posting, not from signing up: without CAPTCHA,
    bots can fill the list.
16. Declined accounts keep their username until the person deletes the account; nothing cleans them
    up automatically.
