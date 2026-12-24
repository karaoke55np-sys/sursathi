# SurSathi • Emerald Edition — Render + Supabase

A standalone full-stack Nepali karaoke website, converted from the latest Emerald design. The existing hosted ChatGPT Site is unchanged. This package uses **standard Next.js (Node runtime), React, TypeScript, Tailwind CSS, and Supabase Auth / PostgreSQL / Storage**. No Cloudflare Workers or ChatGPT Sites account is needed to run it.

## Quick start: 1. Create Supabase

1. Create a new project at https://supabase.com/dashboard.
2. In **SQL Editor**, run the entire contents of `supabase/schema.sql` once. This creates the tables, indexes, private storage bucket and restrictive RLS configuration. Do not run it against a database containing unrelated existing tables.
3. Open the project's API settings. Copy the Project URL, the **legacy anon JWT key** and **legacy service_role JWT key**. The service-role key must remain a server environment variable — never put it in frontend code, a Git repository or a NEXT_PUBLIC variable.
4. Authentication > Providers: enable Email. Keep email confirmation enabled. Configure your Site URL and allowed redirect URLs under Authentication > URL Configuration:
   - Local Site URL: http://localhost:3000 (development only).
   - Production Site URL: your actual HTTPS Render or custom-domain URL.
   - Add http://localhost:3000/auth and https://YOUR-RENDER-HOST/auth as allowed redirect URLs when appropriate.
5. Authentication > Email Templates — replace the **Confirm signup** link and **Reset password** link with:

   Confirm signup:
   ```html
   <a href="{{ .SiteURL }}/api/confirm?token_hash={{ .TokenHash }}&amp;type=email">Confirm your SurSathi account</a>
   ```

   Reset password:
   ```html
   <a href="{{ .SiteURL }}/api/confirm?token_hash={{ .TokenHash }}&amp;type=recovery">Reset your SurSathi password</a>
   ```

   The Node server verifies the token hash. Signup confirmation sends the person back to sign in; a recovery verification creates a temporary authenticated session to change the password. Use the exact canonical origin for APP_URL / Site URL. For production, configure a custom SMTP provider in Supabase and review rate limits, email templates and anti-abuse controls. Supabase has email-delivery limits on its built-in service.

6. In Storage, confirm that `sursathi-media` is private and has the 25 MB limit, with the supported MIME types. Check your project-wide storage upload limit too. Do not add public read/write policies.

## 2. Run on your computer

Install Node.js 24 (or compatible 22.13+); the production build was validated on Node 24.24.0. Open this folder in VS Code and run:

```bash
npm ci --include=dev
```

Copy `.env.example` to `.env.local` (Windows PowerShell: `Copy-Item .env.example .env.local`). Fill in the three Supabase values, leaving APP_URL=http://localhost:3000 for local testing.

```bash
npm run dev
```

Open http://localhost:3000. With no credentials, demo mode shows the catalog and karaoke studio, but account/data operations need Supabase.

### Administrator setup

Register with your own email on the site's **Sign in → Create account** page, then verify the email. In Supabase SQL Editor, open `supabase/grant-admin.sql`, replace the placeholder with your verified email, and run it. Your next data refresh or login will recognize you as admin. Only the database operator can grant administrator status. There is no public first-user administrator claim. A regular user can never upload catalog songs via the API.

### Test production locally

```bash
npm run typecheck
npm run build
npm test
npm start
```

The automated smoke test starts a production server and a **mock Supabase HTTP gateway**: it exercises catalog loading, verified sign-in cookies, CSRF origin checks, admin-only uploading, favorites, private media authorization and deletion. It does not access your real Supabase project. Run the real-account checklist below after configuring your project.

## 3. Deploy on Render

1. Put the contents of this folder at the root of a private GitHub repository (do not commit .env.local or secrets):

   ```bash
   git init
   git add .
   git commit -m "SurSathi Emerald: Render and Supabase"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
   git push -u origin main
   ```

2. Go to https://dashboard.render.com/ and choose **New → Web Service**, then connect that repository. Alternatively use the included `render.yaml` as a Render Blueprint.
3. Configure these values (choose your desired instance plan in Render):
   - Runtime: Node
   - Branch: main
   - Build command: `npm ci --include=dev && npm run build`
   - Start command: `npm start`
   - Health check: `/api/health`
   - Environment: NODE_VERSION=24.24.0, NODE_ENV=production
   - Secret environment variables: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
4. Render sets PORT and RENDER_EXTERNAL_URL automatically. The Next.js server binds to 0.0.0.0 and uses PORT. If using a custom domain, add APP_URL=https://your-domain.example to Render. Do NOT leave a localhost APP_URL in production. Requests from a different origin are rejected; use only your configured canonical hostname.
5. Deploy. Copy the new HTTPS URL into Supabase's **Site URL** and Redirect URLs as in step 1. Verify sign-up and administrator privileges using the real-account checklist. Redeploy after changing variables if prompted.

No persistent disk is needed; all application data and uploaded media persist in Supabase. Render service and Supabase projects may have plan-dependent cost/usage limits.

## Feature overview

- Responsive dark emerald dashboard, original SurSathi branding and typography, Nepali/romanized text, search, genre filters, quick picks, song library.
- Preview player, volume/seeking, favorite songs, singing studio with timed lyrics, microphone recording and backing-track mixing, recorded audio preview and upload.
- Email sign-up, login/logout, email confirmation, reset password, profile editing, personal recording collection.
- Public community feed, likes and comments, private or public recordings, owner/admin deletion.
- Admin dashboard: song upload, artwork and LRC lyrics, remove uploaded songs.
- Four existing demo tracks and artwork retained. No new third-party recordings were imported. Only upload audio/lyrics/artwork you are authorized to distribute.

## Security and operation

- Supabase Auth validates the signed-in user server-side, using HttpOnly same-site session cookies with HTTPS secure cookies in production. Client-supplied identity flags are ignored.
- API checks role and ownership for each mutation and media access. The service-role key is only used on the server. Direct browser database access is disabled by RLS and revoked anon/authenticated grants; private bucket is streamed through same-origin protected API. Audio supports forwarding Range requests from the browser.
- Public content requests fetch the catalog and the latest 300 community/own performances; comments and favorites have bounded response sizes. For a large community, add paginated feeds and aggregate counts as part of scaling.
- The original browser recorder depends on Web Audio, MediaRecorder, HTTPS and microphone permission. Test desktop and mobile browser/device combinations. Use headphones.
- Audio and recordings: max 25 MB; cover: max 5 MB. Validate the production upload experience, storage limits, account abuse prevention and retention policies. SQL constraints and server checks are included, but this is not a security audit. Add moderation, reporting, backups, account deletion/retention workflows, and anti-abuse rate limits before a large public launch.
- Existing Cloudflare user accounts, database records and uploads are **not** migrated by this archive. A new Supabase project starts empty except for bundled demo tracks; users register afresh. Migrating live legacy data would require a separate authorized export and import.
- `/api/health` indicates server availability, not Supabase connectivity. Verify `/api/data` returns configured:true and a 200 response once credentials/schema are set.

## Real-account test checklist

- Create member A and member B; verify both emails. Grant admin only to A.
- Login as A, upload a rights-cleared test karaoke track and cover with LRC timestamps; play it, seek, and record a short private version.
- Login as B, verify admin area refuses access, the uploaded track appears, and A's private recording is inaccessible.
- As B, favorite a song, edit profile, record/upload a public version; as A, like and comment. Delete recordings and uploaded catalog song after testing.
- Sign out, verify profile/admin actions require authentication. Test password reset and verify SMTP email links.
- Test on HTTPS with a microphone in Chrome, Safari and mobile browsers.

## Reference documentation

- Render Next.js: https://render.com/docs/deploy-nextjs-app
- Render web services: https://render.com/docs/web-services
- Render Blueprint spec: https://render.com/docs/blueprint-spec
- Supabase password-based authentication: https://supabase.com/docs/guides/auth/passwords
- Supabase user verification: https://supabase.com/docs/reference/javascript/auth-getuser

## Source layout

`app/` — routes, auth, API, Emerald components and styles
`lib/supabase-server.ts` — server-only Supabase Auth, REST database and private Storage adapter
`lib/demo.ts` / `public/` — existing demo content, licensed fonts and artwork
`supabase/` — SQL schema and explicit administrator grant
`tests/` — mock API smoke test
`render.yaml` — deployment blueprint
