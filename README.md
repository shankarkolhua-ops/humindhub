# HumindHub

Learn together. Share knowledge. Improve society.

Next.js 14 (App Router) + Supabase (Postgres, Auth, Realtime, Storage). Hosting: Vercel.
See [`PROGRESS.md`](PROGRESS.md) for what is built, what is tested, and what is not done yet.

## Architecture in one page

```
Browser (Next.js client components, supabase-js with the public anon key)
   │  every request carries the user's JWT (aal1 = password, aal2 = password + 2FA)
   ▼
Supabase
   ├─ Auth (GoTrue): email+password, email verification, reset, Google OAuth, TOTP 2FA, sessions
   ├─ PostgREST → Postgres with Row Level Security on every table   ← the security boundary
   │     • users read/write only what policies allow
   │     • privileged actions = SECURITY DEFINER functions that check a permission
   │       (which requires an aal2 session) and write an append-only audit_log row
   ├─ Realtime (messages, notifications)
   ├─ Storage bucket `media` (public read, owner-folder write, MIME allow-list)
   └─ Storage bucket `chat`  (private: conversation members only, 1-hour signed links)
Next.js server
   ├─ middleware.js — per-request nonce Content-Security-Policy; next.config.js — other security headers
   ├─ Server-rendered public pages (/, /stories, /stories/[slug]) via the anon role — SEO
   └─ /api/health — live latency probe for the Control Centre
```

Key decisions:

- **The database is the authority.** The UI hides buttons, but RLS and permission-checked
  functions decide. The service-role key is never used by the app.
- **Staff power requires 2FA.** `has_perm()` is false unless the session is aal2. Once any user
  enables 2FA, a password-only session can read or write nothing of theirs (restrictive RLS).
- **No private-message access for staff.** No policy or function exposes message bodies to any
  role. Admin analytics are counts only. Sensitive access is a recorded two-person workflow.
- **Reading is open; writing needs an account.** Visitors read every section (feeds, notes, stories,
  public profiles, the study-group directory, search) without logging in. Actions open a "join or
  log in" dialog, and account pages (write, messages, notifications, settings, library, Control
  Centre) show a join card in place; nobody is redirected to the login page. RLS decides what a
  visitor can read: public content only, never messages, memberships or private groups.
- **Moderation is reversible and audited.** Content is hidden/removed, never hard-deleted by
  staff; appeals are reviewed by a different staff member and auto-restore on overturn.
- **Stories are stored as structured JSON** (TipTap/ProseMirror) and rendered by an allow-list
  renderer (`lib/storyRender.js`) — no user HTML is ever stored or injected.
- **User-supplied URLs are allow-listed in three layers.** Avatars, covers, post attachments and
  story images must be files in the owner's own folder of the `media` bucket (database
  constraints), the app renders only this project's storage URLs (`lib/urls.js`), and the CSP
  refuses images/media from any other origin. So content cannot carry `javascript:` links or
  third-party tracking pixels that would report readers' IP addresses to someone else.
- **Strict CSP.** Scripts run only with the per-response nonce (`'strict-dynamic'`, no
  `unsafe-inline`, no `unsafe-eval` in production); API calls, images and media may only go to this
  site and the Supabase project; the site cannot be framed. Consequence: every page is rendered per
  request (a nonce cannot be baked into static HTML).
- **Analytics are real or absent.** Views/reads are counted server-side with per-reader daily
  de-duplication; authors never see who read their work.

## Roles

| Role | Can |
|---|---|
| Super Admin | everything below + assign any role, approve sensitive-data requests |
| Admin | analytics, system health, audit log, user directory with emails, ban, assign moderator/contributor, categories, appeals, support, privacy requests |
| Moderator | report queue, hide/restore content, suspend (≤ 30 days, read-only) users below them, feature stories, moderation history |
| Verified Contributor | verified badge |
| Member | everything a normal user does |

Staff act only on accounts **below** their role, never on their own content, and only with 2FA.

## 1. Backend

**Hosted (production):** create a Supabase project, then apply the migrations in order:

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

In the Supabase dashboard:

1. **Authentication → Providers → Email:** keep *Confirm email* ON. Set minimum password length 8.
2. **Authentication → Multi-Factor:** enable TOTP.
3. **Authentication → URL Configuration:** Site URL = your domain; add `https://YOUR_DOMAIN/auth/callback`
   to Redirect URLs.
4. **Authentication → SMTP:** configure a real email provider (the built-in sender is rate-limited).
5. Optional Google login: add the Google client ID/secret under Providers, then set
   `NEXT_PUBLIC_GOOGLE_AUTH=true`.

**Local:** Docker required.

```bash
npm install
npx supabase start          # Postgres, Auth, Storage, Realtime, Mailpit (emails at http://127.0.0.1:54324)
cp .env.example .env.local  # local URL + anon key are printed by `npx supabase status`
npm run dev                 # http://localhost:3000
```

`npm run db:reset` rebuilds the local database from the migrations (wipes local data).

### First Super Admin

Sign up, verify your email, turn on 2FA in **Settings → Security**, then in the SQL editor:

```sql
update profiles set role = 'super_admin' where username = 'your_username';
```

(The change is recorded in the audit log with actor “system”.) Log out and back in with your 2FA
code; the **Control Centre** appears in the navigation.

## 2. Deploy

1. Push to GitHub and import the repo in Vercel.
2. Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `NEXT_PUBLIC_SITE_URL` (e.g. `https://humindhub.com` — an `https://` value turns on HSTS),
   optional `NEXT_PUBLIC_GOOGLE_AUTH=true`. They are read at build time (the CSP is built from the
   Supabase URL), so redeploy after changing them.
3. Domain: Vercel → Settings → Domains → add humindhub.com and set the DNS records shown.
4. Media URLs are stored absolute (`<supabase url>/storage/v1/object/public/media/…`). If the
   Supabase URL ever changes (e.g. a custom domain), existing avatars, covers and attachments stop
   rendering until those columns are rewritten to the new host.

## 3. Testing

```bash
npm run test:db                          # 111 database tests (pgTAP): RBAC, 2FA gating, privacy, moderation,
                                         #   stories, private chat files, media-URL constraints, visitor access
npm run build && npm start               # in one terminal
npm run test:e2e                         # 27 end-to-end tests (Playwright: 24 desktop + 3 mobile)
```

Playwright uses its own Chromium (`npx playwright install chromium` once, if it is not installed).
Every e2e test also fails if the Content-Security-Policy blocks anything in any page it opens
(`tests/e2e/fixtures.js`), so the suite doubles as a check that the policy never breaks the app.
What each test covers, and what is not covered, is listed in [`PROGRESS.md`](PROGRESS.md).

The e2e suite uses the local stack only (Mailpit for emails, the local service key to create test
users). Never point it at production. Test data accumulates; `npm run db:reset` clears it.

## Security notes

- Only the public anon key is used in the browser. Never add the `service_role` key to the app.
- Uploads go to the `media` bucket in the uploader's own folder, max 25 MB, with a MIME allow-list
  (no HTML/SVG). Message attachments and voice notes go to the private `chat` bucket under
  `<conversation>/<sender>/`; only members can read them, through signed links that expire after
  an hour (anyone holding a link can open it until then).
- Photos (JPEG, PNG, WebP) are re-encoded in the browser before upload, which drops their metadata
  (GPS position, capture time, device). GIFs, videos and documents are uploaded as they are — phone
  videos can carry GPS in their metadata.
- Security headers: CSP with a per-request nonce, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy` (microphone for
  this site only; camera, geolocation, payment, USB off), `Cross-Origin-Opener-Policy`, HSTS on https.
- Spam protection is per-user rate limits in the database. Before a large public launch add
  CAPTCHA (Cloudflare Turnstile / hCaptcha) to sign-up and password reset in Supabase Auth settings.
- Messages are encrypted in transit and at rest by the host but are **not end-to-end encrypted**.
  No database policy or function lets any staff role read them; whoever operates the database
  (the Supabase project owner) technically can.
