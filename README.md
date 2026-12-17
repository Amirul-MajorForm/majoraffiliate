# MajorForm Affiliates

An internal app for finding, reviewing, tracking and reusing TikTok affiliates across clients.

- **Directory** of creators in gallery or list view, with filters that live in the URL.
- **Profiles** with TikTok data, recent public posts, client work and notes.
- **Clients, campaigns and products.** Each creator's work on a campaign has a status, notes, dates and videos.
- **Video tracking.** Paste full or short links, one per line or several at once. Videos play in TikTok's own player. Nothing is downloaded.
- **Global blacklist** with reasons and full history. "Not approved" on a recruitment form is a separate decision and never blacklists anyone.
- **Workbook import** with a row-by-row preview and admin approval. Safe to run again.
- **Login is optional.** It is off by default, so anyone with the link can use the app. Set `REQUIRE_LOGIN=true` to give everyone their own account, with admin and member roles.

## Run it locally

You need Node 20.18+ and PostgreSQL 14+.

```bash
npm install
cp .env.example .env        # then set DATABASE_URL
npx prisma migrate deploy
npm run db:seed             # optional: fictional demo creators
npm run user:invite -- you@company.com "Your Name" admin
npm run dev
```

With login off (the default), just open http://localhost:3000. With `REQUIRE_LOGIN=true`, the invite command prints a one-time link: open it, choose a password, then sign in.

### Tests

```bash
npm test
```

The tests use a separate database (`TEST_DATABASE_URL`, default `postgresql://app:app@localhost:5432/majoraffiliate_test`). The test runner refuses any database whose name does not end in `_test`, and it empties that database on each run.

Also run `npm run lint` (type check) and `npm run build` before shipping.

## Settings

| Variable | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string. |
| `APP_URL` | yes in production | Public address, used in invite and reset links. |
| `APIFY_TOKEN` | for TikTok data | Server-side only. Without it the app still works, but profiles are kept by hand and marked "Needs refresh". |
| `APIFY_RESULTS_PER_PROFILE` | no (15) | Recent posts fetched per profile. |
| `APIFY_MAX_RUNS_PER_HOUR` | no (40) | Cap on actor runs per hour. |
| `APIFY_MONTHLY_RUN_CAP` | no (800) | Cap on actor runs per calendar month. When it is reached, lookups stop until next month. |
| `REFRESH_INTERVAL_DAYS` | no (14) | How often each profile refreshes automatically. `0` turns scheduled refreshes off. |
| `REFRESH_BATCH_SIZE` | no (5) | Jobs processed per minute. |
| `MANUAL_REFRESH_COOLDOWN_MINUTES` | no (30) | Wait time between manual refreshes of the same profile. |
| `REQUIRE_LOGIN` | no (false) | `true` makes everyone sign in. While it is off, anyone with the link can use the app, every visitor acts as an admin, blacklist decisions ask for the person's name, and personal details stay hidden. |
| `CRON_SECRET` | no | At least 16 characters. Turns on `POST /api/cron/refresh` (header `x-cron-secret`) for an external scheduler. |
| `ENABLE_SCHEDULER` | no (true) | The app checks its job queue every minute. Set `false` if you use the cron endpoint instead. |

Never commit `.env`, workbooks or database dumps. `.gitignore` already blocks them.

## How TikTok data works

- Profiles come from the Apify actor `clockworks/tiktok-scraper`, called only from the server. Every run counts against the hourly and monthly caps above.
- Adding an affiliate previews the account first. If the lookup fails, you can still save the profile by hand. It is marked "Needs refresh".
- Duplicates are matched by TikTok account ID first, then by handle, including past handles. A creator who changes handle stays one person.
- Video covers and captions come from TikTok's free oEmbed endpoint. A video that becomes private or removed keeps its record and is marked unavailable.

**Engagement rate** is labeled "Avg. engagement / followers (last 12 videos)". It is the mean of (likes + comments + shares) over the latest 12 unpinned videos, divided by followers, times 100. When followers or videos are missing it shows an em dash instead of a number.

## Workbook import

Admins go to **Workbook import**, choose the client, and upload the `.xlsx`. The file is read in memory and not stored.

- Both tab shapes are read: recruitment forms, and campaign sheets whose header starts in column B.
- Handles are cleaned (spaces, `@`, capitals). Cells holding several video links are split. A handle-less `@/video/ID` link gets its handle from the row.
- Every row shows warnings and notes before anything is saved. Look-alike campaign names are flagged and can be merged. Rows the importer cannot place wait for a decision.
- **Personal details** (names, WhatsApp numbers, addresses) are imported by default. The admin can untick the box to leave them out. When included, they go to admin-only fields, never appear in lists or search, every view is logged, and they are stripped from the stored preview once applied.
- Importing again is safe. Existing records are matched, statuses only move forward, and fields someone edited by hand are kept. Each record keeps the sheet and row it came from.

## Deploy: GitHub to Railway

1. In Railway, create a project, then **New → Database → PostgreSQL**.
2. **New → GitHub Repo** and pick this repository. Railway reads `railway.json`, installs with `npm ci`, builds with `npm run build`, and starts with `npm start`. Start runs `prisma migrate deploy` first, so the schema is always current.
3. On the app service, set the variables: `DATABASE_URL` (use Railway's reference to the Postgres service), `APP_URL` (the Railway or custom domain), `APIFY_TOKEN`, and any limits you want to change.
4. Keep the app at **one replica**. The built-in scheduler runs inside the app. With more replicas, set `ENABLE_SCHEDULER=false` and call the cron endpoint from a Railway cron service instead.
5. Login is off by default, so the app is ready to use once it deploys. If you set `REQUIRE_LOGIN=true`, open the service shell and create the first admin:
   ```bash
   npm run user:invite -- you@company.com "Your Name" admin
   ```
   Then invite everyone else from **Team & access** in the app.
6. Do not run `npm run db:seed` in production. It refuses to unless `SEED_DEMO=yes`.

Backups and restores: see [docs/backup-restore.md](docs/backup-restore.md).

## Security notes

**Login is currently off.** Anyone who has the URL can view and edit everything except personal details, which stay hidden until `REQUIRE_LOGIN=true` is set and an admin signs in. Keep the URL private. Search engines are told not to index the app. To turn login on later: set `REQUIRE_LOGIN=true`, redeploy, then run `npm run user:invite` for the first admin.

When login is on:

- Passwords are hashed with scrypt. Sessions are random tokens stored only as SHA-256 hashes, sent in an HttpOnly, SameSite=Lax cookie (Secure in production), and expire after 14 days.
- Login is throttled: 5 failures per email or 20 per IP address in 15 minutes.
- Invite links last 3 days and reset links 24 hours. Both work once. A reset signs the person out everywhere.
- Every page and API route checks the session. Admin routes return 403 to members. Writes from other sites are rejected.
- The TikTok player loads only from `www.tiktok.com`. The app sets a strict Content Security Policy.
