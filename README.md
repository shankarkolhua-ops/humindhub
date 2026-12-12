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
- **New accounts wait for approval.** A new account starts as `pending`: it can read, save posts and
  fill in its profile, but cannot post, reply, like, follow, message, upload or join groups, and other
  people cannot see it. An Admin or Super Admin approves or declines it under **Control Centre →
  Join requests**; the person gets a notification either way, and every decision is in the audit log.
  The database enforces this (`can_write()` is false for pending accounts), not just the buttons.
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
| Admin | approve or decline new accounts (Join requests), analytics, system health, audit log, user directory with emails, ban, assign moderator/contributor, categories, appeals, support, privacy requests |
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
4. **Authentication → SMTP:** configure a real email provider (Resend, Brevo, Amazon SES…). This is
   required: the built-in sender only delivers to your project team's own addresses, with a low hourly
   limit, so nobody else could verify their email and ask to join.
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

### First Super Admin (the owner)

Every new account waits for approval, so the first one has to be made owner from the SQL editor:

1. Sign up on the site with the owner's email and open the verification email.
2. In the Supabase dashboard, **SQL editor**, run (with your own email):

   ```sql
   select bootstrap_owner('supporthumindhub@gmail.com');
   ```

   This makes that account Super Admin and active, adds it to the starter study rooms and writes
   `owner.bootstrapped` to the audit log. It works only while no Super Admin exists and only from
   the SQL editor: the website cannot call it.
3. Log in, turn on 2FA in **Settings → Security**, then log out and back in with your code. The
   **Control Centre** appears in the navigation, and new sign-ups wait under **Join requests**.

Later owners or admins are assigned from the Control Centre (Users → Change role), which is audited.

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

## 2b. GitHub Pages: a static preview, not the app

`docs/` holds a static preview of the website for GitHub Pages: every page of the real app as a visitor
sees it, captured from an empty database, in one self-contained `docs/index.html`. It has no server and
no database and sends nothing anywhere. Buttons and forms only say that it is a preview.

To publish it: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch:
`claude/tender-davinci-vxqrjs` (or `main` once this branch is merged), Folder: `/docs` → Save.** It
appears at https://shankarkolhua-ops.github.io/humindhub/ within a few minutes.

**The working app cannot run on GitHub Pages.** GitHub Pages only serves files. The app needs a server
for its per-request Content-Security-Policy nonce (`middleware.js`), its security headers
(`next.config.js`: clickjacking, referrer, permissions, HSTS), the server-rendered story pages
(search engines read `/stories/[slug]`) and `/api/health`. A static export would lose all of these.
Deploy the app as in section 2 instead, and keep humindhub.com for the app, not for this preview.

Safety of the public page: a Content-Security-Policy `<meta>` tag allows only the page's own script (by
its hash), no requests to any server and no form submissions, so a typed password can never leave the
page. `noindex` keeps the preview out of search results (remove that line in
`scripts/preview/build.js` to allow it). GitHub Pages cannot send headers, so other sites could frame the
page; it has no actions, so that is harmless here.

Rebuild it after changing the app (local stack, empty database; this also rebuilds the owner's copy in
`scripts/preview/out/`, which is not committed):

```bash
npm run build && npm start   # in one terminal
npm run db:reset             # the capture refuses a database that holds any content
npm run preview:capture && npm run preview:build && npm run preview:check
```

`preview:check` opens every page at three screen sizes, the public copy served under `/humindhub/`
as GitHub Pages does, and fails on any error, blocked or failed request, sideways scrolling, broken
link, form that sends something, or test data, key or local address in the output.

## 3. Testing

```bash
npm run test:db                          # 175 database tests (pgTAP): RBAC, 2FA gating, privacy, moderation,
                                         #   stories, private chat files, media-URL constraints, visitor access,
                                         #   approval of new accounts
npm run build && npm start               # in one terminal
npm run test:e2e                         # 30 end-to-end tests (Playwright: 27 desktop + 3 mobile)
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
- Spam protection is owner approval of new accounts plus per-user rate limits in the database.
  Approval stops spam accounts from posting, not from signing up: before a public launch add CAPTCHA
  (Cloudflare Turnstile / hCaptcha) to sign-up and password reset in Supabase Auth settings, or bots
  can fill the Join requests list.
- Messages are encrypted in transit and at rest by the host but are **not end-to-end encrypted**.
  No database policy or function lets any staff role read them; whoever operates the database
  (the Supabase project owner) technically can.
