# PIXEL LAB — N7GD

Web platform for the PIXEL LAB pixel-art workshop (Wednesday 9 December 2026, 13:30–15:30).
Next.js 16 (App Router) + TypeScript + Tailwind CSS 4.

```bash
npm install
cp .env.example .env   # Supabase keys (see Backend)
npm run dev        # http://localhost:3000
npm run build && npm start
```

## Pages

| Route | Who | What |
| --- | --- | --- |
| `/` | everyone | Splash screen (N7GD logo, live loading bar) → **Get Started** |
| `/access` | participants | Phone check-in. Only phone numbers registered beforehand get in. |
| `/register` | welcome desk | Registration form (full name, phone, field, academic year, intern/extern + school). Resets after each registration. Not linked from the participant flow. |
| `/studio` | participants | Pseudonym → category & canvas size → drawing workshop (editor, palette, constraints, speaker guide, autosave, submission) |
| `/gallery` | participants / projector | Numbered gallery, before/after, public vote (no self-vote), awards, projector mode |
| `/organizer` | speakers | PIN login → speaker guide broadcast, artworks & jury awards. Live controls (timer, surprise constraint, submissions / gallery / vote switches) and attendance are the administrator's (`/admin → Event control`); the server refuses them from a speaker session. |
| `/admin` | administrator | PIN login → full control: overview, every host control, registrations (add / edit / block / delete, CSV), participants (edit, sign out, clear drawing, delete), artwork moderation (edit, hide, delete, PNGs), votes (tally, remove, reset), settings (registration & check-in switches, maintenance mode, announcements, categories offered, host PIN), data (JSON backup / restore, resets), security, visitor feedback and activity log |
| `/feedback` | everyone | Feedback form: star rating and comment (required), full name and up to 3 photos (optional). No account needed. |
| `/qr` | projector / poster | Big QR code that opens `/feedback` (print it or download it as PNG). Set `NEXT_PUBLIC_SITE_URL` if you open it through another address than participants use. |

Phone numbers are compared in a canonical form: `06 12 34 56 78`, `+212 6 12 34 56 78` and `00212612345678` are the same number.

## Backend

Supabase (Postgres + Storage) behind Next.js Route Handlers. The browser never talks to the database: every request goes through `/api/*`, which checks the session, the rules and the rate limits, then uses the server-only secret key.

```
browser ──fetch──▶ proxy.ts ──▶ app/api/*/route.ts ──▶ lib/server/* ──secret key──▶ Supabase
 lib/api.ts         flood limit,   route() wrapper:          sessions, rules,          RLS on, no policies:
 (same rules in TS  headers, CSP   ban check, same-origin,   rate limits, PNGs         anon/authenticated
  for instant UX)                  JSON errors, no-store                               have no access at all
```

- **Client**: [`lib/api.ts`](lib/api.ts) (fetch client, same function names the UI always used). The event state is polled from `GET /api/live?v=<version>` (≈1.5 s, 1 s while the speaker guide is shown, slower in background tabs; unchanged state = tiny answer). Timers use the server clock (`serverNow()`). Host controls are sent in order and merged while one is in flight, so the streaming speaker guide never queues up.
- **Server**: [`lib/server/`](lib/server): `participant.ts` (register, check-in, profile, autosave, submission, gallery, vote), `team.ts` (PIN sign-in, host controls, overview), `admin.ts` (dashboard actions, backup/restore), `sessions.ts`, `security.ts`, `png.ts`, `event.ts`, `route.ts`, `core.ts`. Shared request/response types: [`lib/api-types.ts`](lib/api-types.ts).
- **Two verifications**: every rule is checked in the browser first (instant feedback: [`lib/validate.ts`](lib/validate.ts), [`lib/rules.ts`](lib/rules.ts)) and again on the server with the same code: registration fields, phone format, pseudonym, categories offered, open/closed switches, maintenance, drawing format and size, titles, one submission per person, no self-vote, hidden artworks. The surprise constraint is checked again at submission; a drawing that breaks it is still accepted (the UI says so) but flagged for the jury (`compliance`, shown in `/organizer → Artworks` and `/admin`).
- **Sessions**: no accounts. Check-in with a registered phone opens a participant session; the team signs in with a PIN (host or administrator). Sessions are random 256-bit tokens in `httpOnly`, `SameSite=Lax` cookies (`__Host-` + `Secure` over HTTPS); only their SHA-256 hash is stored. Blocking or deleting a person, signing them out and "sign out all hosts" revoke sessions on the server.
- **Autosave**: local copy at once (the only data kept in the browser, with the editor preferences), then `PUT /api/draft`; the newest copy wins (server clock), and an administrator's "clear drawing" can't be undone by an old device. "Before constraint" versions are stored once per announcement.
- **Submission**: `POST /api/submission` stores the final version (separate from the autosave), keeps the before/after pair, assigns a stable gallery number and renders a PNG (32×32 → 512×512) into the private Storage bucket `artworks`. Restores re-render the PNGs; orphan files are cleaned up.
- **Database**: migrations in [`supabase/migrations`](supabase/migrations). `npx supabase db push --remote` applies them to the linked project.

Team PINs are stored as bcrypt hashes. The migrations ship **factory PINs** (host `945610`, administrator `561789`) for local development and the tests. They are public (they are in this repository), so **online (on Vercel) the server refuses them**: before the first deployment, set real PINs in the Supabase SQL editor:

```sql
select public.set_team_pin('admin', '<8 to 12 digits>');
select public.set_team_pin('host',  '<6 to 12 digits>');
```

Afterwards `/admin → Settings` changes either PIN (host 6–12 digits, administrator 8–12; factory, repeated or consecutive digits are refused). "Reset all" puts the factory host PIN back, so set a new host PIN after it. To refuse factory PINs on another host as well, set `REFUSE_FACTORY_PINS=1`.

### Environment

Copy [`.env.example`](.env.example) to `.env`. `SUPABASE_SECRET_KEY` is server-only (never `NEXT_PUBLIC_`). Optional: `SUPABASE_URL` (runtime override of the URL frozen into the build), `TRUST_PROXY=1` (see below), `RATE_LIMIT_EXEMPT_IPS`.

### Feedback

`/qr` shows a QR code to `/feedback`; people scan it and send a rating (1 to 5 stars) and a comment, optionally their name and up to 3 photos. The same rules run in the browser and on the server ([`lib/feedback.ts`](lib/feedback.ts)), and again as table constraints. Photos are shrunk in the browser (≤ 1600 px, < 900 KB), then the server checks the file signature, decodes them with a pixel cap, and re-encodes them as WebP without metadata (no EXIF / GPS) into the private bucket `feedback`. The endpoint is public, so it has a honeypot, a per-IP limit (60 per 10 min, the room shares one IP) and a global cap on stored entries (300 per hour). `/admin → Feedback` shows the average, the distribution, each comment with its photos (served by an admin-only route), CSV export and deletion. Feedback is independent of the event: resets and backups don't touch it.

## Security

- **Database**: Row Level Security on every table with no policies, everything revoked from `anon` / `authenticated` (the publishable key can read or call nothing), functions `SECURITY DEFINER` with an empty `search_path` and `EXECUTE` granted to the server role only. Hard rules are also constraints and triggers (unique vote per person, no self-vote, no vote for a hidden artwork, sizes and lengths).
- **Requests**: strict JSON schemas (unknown fields refused), `Content-Type: application/json` required, body size caps, same-origin check on every state-changing request (CSRF), generic errors (no internals), `Cache-Control: no-store` on the API.
- **Rate limiting** ([`lib/server/security.ts`](lib/server/security.ts), [`proxy.ts`](proxy.ts)): per session (profile, autosave, submission, vote, gallery, team actions), per IP (registration, check-in) and on failures only (wrong PINs: 6 per IP per 15 min, 40 per hour overall; unknown phone numbers). Limits live in Postgres, so they hold across instances. A session that keeps going over its limits is paused for 15 minutes; an IP that keeps abusing IP-scoped endpoints is banned for 15 minutes. Everyone at the venue shares one public IP, so a noisy participant never gets the room banned. A honeypot field catches naive registration bots. `/admin → Security` bans a participant **by username**: their account is blocked (signed out, check-in refused) and the network they checked in from is banned too, unless other participants use it (the venue Wi-Fi is one shared address) or it is the administrator's own. Bans and security events show participant names instead of raw IP addresses.
- **Client IP**: Next.js keeps a client-sent `X-Forwarded-For` as is, so the IP is only trusted on Vercel or behind a reverse proxy that sets `X-Real-IP` (then set `TRUST_PROXY=1`). Without that, automatic IP bans and `RATE_LIMIT_EXEMPT_IPS` are disabled (the server logs a warning); per-session, failure and global limits still apply.
- **Headers**: Content-Security-Policy (`default-src 'self'`, no framing, no plugins, no inline event handlers (`script-src-attr 'none'`), `connect-src 'self'`), Subresource Integrity on scripts, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, HSTS over HTTPS, no `X-Powered-By`.
- **Team PINs**: factory PINs refused online (see above); wrong PINs are limited per IP and alert the administrator (`pin-flood`) when they come from many addresses. There is deliberately no global lockout: an attacker could otherwise lock the team out. With 8+ digits, guessing from thousands of addresses would take months.
- **Floods and scanners** ([`proxy.ts`](proxy.ts)): before any page or database work, an in-memory limiter per session and per IP answers floods with `429`; vulnerability probes (`/.env`, `/.git`, `*.php`, `wp-*`, source files, source maps…) get a bare `404`; pages accept only `GET` / `HEAD` (the app has no Server Actions); URLs over 2 KB get `414`. Polls of the live state share one cached database read, even when the cache expires under load. Volumetric DDoS is stopped upstream by the host (Vercel's firewall), not by the app: see *Production checklist* below.
- **Source code**: no source maps are shipped (`productionBrowserSourceMaps: false`); the browser only gets minified UI code, never the server code, the secret key or database access. The API reference (`/docs`, `/api/openapi`) is only visible in local development or to a signed-in administrator.
- **Privacy**: the gallery and the projector only ever show pseudonyms; full names and phone numbers stay in the administrator dashboard. Artworks are stored in a private bucket.

### Production checklist

1. Set real team PINs (SQL above) and keep `SUPABASE_SECRET_KEY` only in Vercel's environment variables (never `NEXT_PUBLIC_`). Rotate it in Supabase if it ever leaks.
2. Vercel → Firewall: keep the automatic DDoS mitigation on, enable the **Bot Protection** managed rule, add a rate-limit rule on `/api/*` if needed, and switch on **Attack Challenge Mode** during an attack (visitors pass a browser check; scripts and bots don't).
3. Vercel → Settings → Spend Management: set a spending cap, so a flood can't run up the bill.
4. Supabase → Authentication: disable sign-ups (the app doesn't use Supabase Auth). Supabase → Database → Network restrictions: allow only the addresses that need direct database access.
5. Watch `/admin → Security` during the event; ban by username if needed.

## Testing

```bash
npm test                 # unit tests (validation, rules, editor)

# API integration tests: DESTRUCTIVE (wipes the event), local stack only
npx supabase start       # local Postgres + Storage (Docker)
# build and start with the local keys from `npx supabase status`:
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SECRET_KEY=<local service key> TRUST_PROXY=1 npx next start -p 3123
PIXEL_LAB_URL=http://127.0.0.1:3123 npm run test:api
```

The integration suite covers registration (validation, duplicates, honeypot), check-in and cookies, autosave ordering, live state, submission and the server-side constraint check, gallery privacy, self-vote, moderation, CSRF / content type / size / unknown fields, blocking, PIN lockout, session pause vs IP ban, backup round-trip and sign-out.

## Where the brief's requirements live

- **Editor** ([`components/editor`](components/editor), feature set inspired by Aseprite): pencil (size, round/square, pixel-perfect, dither), eraser, spray, shade (lighten/darken along the palette), picker; fill (tolerance, contiguous, diagonals) and dithered gradient; line, rectangle, square, ellipse, circle, contour (outline/filled, Shift/Ctrl modifiers); rectangle/oval/lasso/magic-wand selection (add/remove) with move, cut/copy/paste, delete, nudge; flip, rotate, outline, replace colour; layers (show/hide, lock, rename, reorder, duplicate, merge); symmetry (4 modes), pixel and 8×8 grids, zoom at cursor, pinch and pan, live preview; primary/secondary colours, palette presets and colour mixer; undo/redo for everything; status bar hints and a shortcuts dialog (`?`). Tool settings are remembered; layers are saved with the draft.
- **Category kits** ([`lib/editor/kits.ts`](lib/editor/kits.ts)): each category has its own colour, tools and helpers, and participants can switch category from the studio header. **Game items**: Sparkle stamps, trace guides (potion, sword, key, coin, chest, gem), Center, Outline, inventory preview. **Characters**: Eyes stamps, body-proportion guides, front-facing mirror, ground shadow, skin & hair palette, platform preview. **Moroccan touch**: Zellige stamps, horseshoe Arch tool, zellige pattern fills, Riad mode (symmetry + 8×8 grid), trace guides (arch, lantern, tajine, teapot), Moroccan palette, riad niche preview. Trace guides are overlays only, never pixels of the artwork.
- **Constraints** ([`lib/rules.ts`](lib/rules.ts)): one hue, 3 colours max, warm colours, silhouette and symmetry are enforced by the editor (shapes and fill included). Each has a one-click "adapt my drawing" helper. Creative constraints are shown as instructions. A "before constraint" copy is saved automatically. The server checks the constraint again at submission and flags drawings that break it for the jury.
- **Autosave** ([`components/studio/use-autosave.ts`](components/studio/use-autosave.ts)): an immediate local copy, server sync shortly after the last change, and the status *Saving… / Saved / Offline — saved on this device*. Unsynced work is re-sent when the connection returns. Submission is separate from autosave.
- **Speaker guide**: the speaker draws in `/organizer → Speaker guide`. Participants see it as a translucent cyan or magenta layer (opacity set by the organizer) that they can hide or pause but never edit.
- **Retro / arcade theme** ([`app/globals.css`](app/globals.css)): night-blue/violet background, cream surfaces, cyan/magenta/violet accents, square buttons with offset shadows, pixel font (Pixelify Sans) for titles only, sans-serif for body text.

## Brand assets

`public/brand/*` and `app/icon.png` are generated from the original artwork:

```bash
node scripts/prepare-assets.mjs <splash.png> <n7gd-logo.png>
```

The script removes the baked-in loading bar from the splash art (it's rendered live), builds the title-less scene used behind the other pages, and cuts the N7GD logo out of its background.
#   p i x e l _ l a b  
 