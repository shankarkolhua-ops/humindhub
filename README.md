# HumindHub

Learn together. Share knowledge. Improve society.
Next.js 14 + Supabase (Postgres, Auth, Realtime, Storage). Hosting: Vercel. Both have free tiers.

## What works
Email/password and Google login, forgot/reset password, resend confirmation email, return to the page you came from after login · profiles (photo, bio, followers) · Learn, Environment and Discuss feeds with
uploads, likes, comments, bookmarks · private 1-to-1 chat and group rooms with real-time delivery · search ·
reports and admin moderation · support tickets · light/dark mode · database-level rate limits.

## 1. Create the backend (10 minutes)
1. Create a free project at https://supabase.com
2. Open **SQL Editor**, paste all of `supabase/schema.sql`, click **Run**.
3. **Authentication -> Providers**: Email is on by default. For Google, add your Google OAuth client ID and secret.
   For quick testing, turn off "Confirm email" under Providers -> Email.
4. **Project Settings -> API**: copy the Project URL and the `anon` public key.

## 2. Run locally
```bash
npm install
cp .env.example .env.local     # paste the URL and anon key
npm run dev                    # http://localhost:3000
```
Sign up, then make yourself admin in the SQL Editor:
```sql
update profiles set role = 'admin' where username = 'your_username';
```

## 3. Deploy
1. Push this folder to a GitHub repository.
2. At https://vercel.com choose **Add New -> Project**, import the repo, add the two environment variables, and deploy.
3. In Supabase **Authentication -> URL Configuration** set Site URL and Redirect URLs to your Vercel URL
   (and later https://humindhub.com). Add these Redirect URLs so login, Google and password reset work:
   `https://YOUR-DOMAIN/login`, `https://YOUR-DOMAIN/reset`, `https://YOUR-DOMAIN/**` (and the same with
   `http://localhost:3000` for local testing).
4. Domain: in Vercel **Settings -> Domains** add humindhub.com and set the DNS records Vercel shows at your registrar.

## Security notes
- Only the public `anon` key is used in the browser. Never add the `service_role` key to this project.
- All access control is Row Level Security in `schema.sql`: private chats are readable only by their members,
  only admins read reports and tickets, users cannot change their own role.
- Uploads go to the `media` bucket, in the uploader's own folder, max 25 MB.

## Test checklist
Sign up two accounts in two browsers, then: post in each feed with a photo and a PDF, like, comment, save, follow,
send a private message (appears instantly on the other side), report a post, and handle it from /admin.

## Not built yet
Notification centre and unread counts, voice-message recording, block/mute, message search, study-group creation,
and email notifications. Spam protection is per-user rate limits in the database; add Cloudflare Turnstile on
sign-up before a large public launch.
