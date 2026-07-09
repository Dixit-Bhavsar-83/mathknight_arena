# MathKnight Arena

Production-ready gamified math learning platform. Flask backend (SQLite primary
store, optional Supabase + Google Sheets backup), single bundled `index.html`
frontend (Tailwind + vanilla JS), Chart.js progression graph, class-based
adaptive math game engine, and a 3D-podium leaderboard.

Development by Dixit Bhavsar (R.V Creation)

## Project structure

```
mathknight_arena/
├── app.py                     Flask backend + all API routes
├── requirements.txt
├── mathknight.db               SQLite database (auto-created on first run)
├── templates/
│   ├── index.html               Single bundled frontend (splash, auth, navbar, views)
│   └── admin.html                /login-data admin table
└── static/
    ├── js/app.js                 All frontend logic (auth, dashboard, game engine, leaderboard, chat)
    └── avatars/                  Uploaded + default profile pictures
```

## Run locally

```bash
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

Visit `http://localhost:5000`.

## Environment variables (all optional)

The app runs fully functional on SQLite with zero configuration. Set these
only if you want the extra backup layers the spec asked for:

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_KEY` | Your Supabase service/anon key |
| `GSPREAD_CREDS_JSON` | Path to a Google service-account JSON key file |
| `GSPREAD_SHEET_KEY` | The target Google Sheet's key (from its URL) |

If unset, registration and score sync simply skip those steps — nothing
breaks, and no placeholders are called.

**Important for Render's free tier:** local disk is ephemeral, so
`mathknight.db` will reset on redeploys unless you attach a Render
persistent disk (Render dashboard → your service → Disks) mounted at
the project's working directory. This is the standard workaround for
any file-based database on a free web service.

## Deploying on Render

1. Push this project to a GitHub repo.
2. Render → New → Web Service → connect the repo.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn app:app`
5. Add any of the optional env vars above if you want Supabase/Sheets backup.
6. (Recommended) Add a persistent disk so `mathknight.db` survives restarts.

## Hidden admin pathway

The admin dashboard is no longer publicly reachable. To get in:

1. Log in to the app as any student and open the **Profile** tab.
2. Tap the profile avatar **6 times rapidly** (within ~1.5s) — this reveals
   a hidden "Administrator Access" overlay.
3. Enter the admin username `#rmdixit83` and PIN `198283`.
4. On success you're redirected to `/login-data`, the Admin Headquarters.

Visiting `/login-data` directly without completing this flow returns a
locked/restricted page — the route (and every `/api/admin/*` endpoint) is
gated behind a signed Flask session cookie set only by `/api/admin/login`.

Override the hardcoded credentials in production via env vars:
`ADMIN_USERNAME`, `ADMIN_PIN`, and set a real `FLASK_SECRET_KEY`.

## Admin Headquarters (`/login-data`)

Redesigned as a sidebar dashboard (Overview / Analytics Monitor / Registered
Students / Engine Settings — each its own section, matching a professional
SaaS admin layout):

- **Overview** — total users, global accuracy, correct/wrong totals.
- **Analytics Monitor** — bar chart of sign-ups by month, doughnut chart of
  student distribution across Class 1–5, 6–10, 11–12, and Higher Degree.
  Charts (re)render every time this tab opens, which avoids the classic
  Chart.js bug where a canvas inside a previously-hidden container reports
  zero size and draws nothing.
- **Registered Students** — its own search bar and a live-filtered table:
  avatar, name, username, class, email, phone, a masked PIN badge, high
  score, join date. **Click any PIN badge to reveal the real 6-digit PIN**
  (fetched on demand from `/api/admin/reveal-pin/<id>`, click again to
  re-mask). PINs are stored two ways: a one-way PBKDF2 hash used for login
  (never reversible), and a separately encrypted (Fernet/AES) copy used only
  for this on-demand admin reveal. Override the encryption key in
  production via `PIN_ENCRYPTION_KEY`.
- **Engine Settings** — session info and log-out.

Every admin API call now surfaces real errors in a visible banner instead
of failing silently, so a broken fetch shows *why* rather than a blank card.

## Fixes in this update

- **"Couldn't load your dashboard"**: this happened when a browser's saved
  session (`localStorage`) pointed at a user ID that no longer exists in
  the database — typically after the DB was reset during development. The
  app now detects that specific 404 and automatically logs the browser out
  back to the auth screen instead of getting stuck. A **Retry** button also
  appears for any other transient failure.
- **Stale browser caching**: `index.html`, `admin.html`, and `app.js` are
  now served with `Cache-Control: no-store`, and `app.js`/audio files are
  loaded with a cache-busting `?v=` query param tied to `ASSET_VERSION` in
  `app.py`. Bump that constant any time you redeploy so browsers never run
  an old cached copy of the frontend.
- **Blank admin charts**: charts are now created only when the Analytics
  Monitor tab is actually visible (and destroyed/recreated each time),
  which fixes Chart.js silently drawing nothing into a zero-size canvas.

## Audio engine

`static/audio/win-sound.mp3` and `static/audio/time-out-sound.mp3` are real,
generated sound effects (not placeholders) — a bright ascending chime for
correct answers and a short descending buzz for wrong/timeout answers.
Swap them for your own assets any time; the filenames just need to match
what `templates/index.html` references.

## Game engine difficulty logic

- **Class 1–5:** random `+ - * /` problems with small numbers.
- **Class 6–10:** adds squares and percentages on top of the primary set.
- **Class 11, 12, or a custom degree (BBA, BCA, etc.):** trigonometry,
  inverse trig, basic statistics (mean), and ledger balancing questions.

Scoring: answer within 0–4s → +25 points, 5–8s → +10 points, 8–10s → +5
points, timeout/skip → 0 points and the correct answer is revealed briefly
before the next question loads automatically.
