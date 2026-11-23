# Changelog

## Unreleased

### Fixed
- **Studio P/L always reconciles with the account page.** Every P/L figure used to be gross x a flat 10%, which stopped matching the account once games changed revenue model mid-month (10% revenue share to the 5% GGR split). The account's own values are now the source of truth (`src/accounting.mjs`):
  - the month's studio P/L is the balance endpoint's **position minus carry** - the account page's figure - on the Overview, the roster TOTAL row, the terminal header and Settlement;
  - each game's month P/L is the cut the account **booked** for it (the roster's `revenueShare`), so per-game figures follow a change of model; where their sum misses the account, the gap is shown as an explicit **Account adjustment** (Analysis, Settlement) instead of being spread across games;
  - today, hour-by-hour, daily and span figures are the change in those booked values: position minus carry for the studio, `revenueShare` for each game. A trail reading from before `revenueShare` was recorded falls back to gross x the game's current rate (`stats.rate`), never a flat 10%;
  - bet-mode and bucket breakdowns use the game's own booked share.
- Settlement now settles on the account (position minus carry, plus carry), shows an effective share rate (the month's booked P/L over gross, which moves when a game changes model), and gains a *Reconciled to the account* panel.

### Changed
- The poller records each game's `revenueShare` and `rate` in its trail, and the running summary records the window's booked `studio` total.

## 1.3.0 - 2026-09-24

### Changed
- **The Overview is today, in charts.** The landing page now shows the UTC day since 00:00:00Z - the day the Engine studio dashboard reports - drawn rather than tabulated:
  - five KPI tiles (studio P/L, turnover, bets, players online, RTP), each with a sparkline or bar and a change on the same hours of yesterday, carried by an arrow and words as well as colour;
  - the running studio P/L on a fixed 00:00-24:00 axis, green above zero and red below, with yesterday's whole day dashed behind it;
  - turnover per hour stacked by game, and studio P/L per hour, with the hours still to come shaded;
  - a game-by-hour turnover heat grid (square-root scale; a missed hour is an outline, never a colour);
  - studio P/L by game and each game's share of today's turnover;
  - players online through the day against yesterday;
  - a month-to-date strip at the foot, linking to the Games page.

  The month-by-game table, the catalogue and the not-yet-live table leave the landing; the catalogue and not-yet-live tables stay on the Games page.
- The landing reads two days of the team trail and of players online, by time, for the yesterday comparisons.

### Added
- Two server-drawn SVG charts: a whole-day curve with a ghost series and a polarity fill (`charts/day.mjs`), and a heat grid (`charts/grid.mjs`). Column and stacked-bar charts can shade the slots still to come, and stacked bars take a hover readout per stack.

## 1.2.0 - 2026-09-24

### Added
- **Games page** (`/games`, second in the sidebar): the catalogue and the not-yet-live tables on a page of their own, drawn by the same code as the Overview's. The catalogue shows each title's **lifetime bets, players, turnover and studio P/L** (from the hourly lifetime snapshot, dashes where it has none), says **Live** in the approval column once a title is live (the Status column is gone), and every row opens (▸) into its details: this month's figures, the catalogue facts, the captured math, its bet modes and the links.
- **Sortable tables:** every table on the Overview and the Games page sorts by any column on a click of its heading - numbers biggest first, text A to Z, again to reverse. A figure nobody measured sorts last, the Total row stays put, and the choice survives the live refresh.
- **Zero line** on the hour-by-hour studio P/L chart (and any line chart whose values cross zero), so which side of nothing the day is on reads at a glance.
- **Players-online ranges:** *30m*, *1h* and *3h* join *6h / 24h / 3d / 7d* on Trends and on every game page, shortest first. The time axis now labels short ranges by the minute (every ten minutes for an hour or less) instead of on whole hours only.

### Changed
- **Demo:** the made-up catalogue now reports approval stages, so the Games page shows them; the docs screenshots are refreshed from it, with one of the Games page.

## 1.1.0 - 2026-09-23

### Added
- **Games table on the Overview:** every title in the catalogue, live or not, with the star rating the Engine studio shows for it (out of three; the catalogue's `rating` over 30, rounded, as the studio's own games list draws it, or *Unrated*), whether it is live, its approval stage, a link to its game page and a link to its page on the Engine studio. The money table is now titled *Live games this month*.
- **Revenue model per game,** in the same table: the roster's `rate` (basis points) read as the **10% revenue share** or the **5% GGR split across providers**, with a dash for a title not on the roster. Roster rows now carry `rate`; the demo roster reports 1000.


### Changed
- **Analysis:** *Unusual days* and *The tape* start folded; the heading and its conclusion stay in view and an arrow opens the list. An opened fold stays open through the live refresh.
- **Live operations:** *running action* and *findings* show the five newest entries, with the rest behind *Show N more*.

## 1.0.2 - 2026-09-23

### Added
- **Optional sign-in** for the dashboard, off until turned on in Settings:
  - the password is kept as a salted scrypt hash, and sessions are stored by the hash of their token in HttpOnly SameSite=Strict cookies;
  - every form carries a CSRF token and is refused from another origin;
  - sign-in and password checks are rate-limited per address;
  - changing the password, signing out everywhere or turning sign-in off ends every other session;
  - `npm run auth -- status|disable` recovers from the machine itself.
- **Settings page** with Security, System and About tabs: the sign-in switch and forms, Redis memory as a level meter, and showing dismissed warnings again.
- **Players on Analysis:**
  - average and peak players online, and players new to the month;
  - how turnover and bets move with players online (Pearson's r and the turnover per extra player, one point per poll interval);
  - each game's share of turnover against its share of players.

  All of these relate counts to money; the API never identifies a player.
- **Interactive charts,** served from the dashboard, not a CDN:
  - Apache ECharts draws an hour-by-day heatmap and a zoomable daily trend on Trends, and a turnover treemap and turnover-flow Sankey on Analysis;
  - Smoothie draws live strips of players online and bets per poll on Live operations.
- **Last 10 min span,** with the picker ordered shortest first.
- **Daily breakdown as a PDF,** as well as CSV, from a dependency-free PDF writer.
- **Interface:** a command palette (Cmd/Ctrl+K or /), breadcrumbs, a mobile navigation drawer, a poll progress bar, an "On this page" scrollspy on Analysis, accordions, a timeline tape, an overflow menu, a table filter and modal dialogs.
- **Demo site:** a static copy of the dashboard running on made-up data for twenty fictional games (`npm run demo:build`, `npm run demo:deploy`), hosted at http://stake-polling-demo.s3-website-us-east-1.amazonaws.com/
- **Documentation site** on GitHub Pages, plus `SECURITY.md` and `CONTRIBUTING.md`.
- **Disclaimer** in the footer of every page and on the sign-in page: independent software, not affiliated with Engine, provided as is, not financial advice, no liability. It is repeated word for word in the README and on the docs site.

### Changed
- Dismissed warnings are kept on the server for everyone, not in one browser.
- The archive page drops its redundant "Presigned URL" disclosure. The local archive links each file on disk (`file://`) as well as serving it.
- `Referrer-Policy` is `same-origin`. Under `no-referrer`, browsers send `Origin: null` on form posts, which the CSRF check refuses.
- `STAKE_MATH_FILE` names a math.json other than the one at the root.

### Fixed
- The README screenshots showed a real studio's games and figures; they are replaced by screenshots of the demo.
- Game, bet-mode and bucket pages name themselves in the breadcrumbs.

## 1.0.1 - 2026-09-23

### Dashboard design
A sleeker, more modern dashboard, built from named interface patterns
(namethatui.com):
- **Sidebar with vibrancy:** a translucent, blurred sidebar with an accent bar on the page in use.
- **Sticky glass header:** stays pinned and blurs the page as it scrolls under it.
- **Live status dot:** pulses while the collector is connected, and turns amber when it goes stale.
- **Segmented control:** the time picker is a proper segmented control, marked up as a group with the current segment announced to screen readers.
- **Cards, pills and alerts:** softer, layered cards, pill badges, page banners with an icon, and inline alerts with an accent edge.
- **Toast and hover card:** the refresh notice is a toast and chart tooltips are hover cards.
- **Empty states and focus rings:** empty states say what to do next, and focus rings show only for keyboard use.
- **Reduced motion:** every animation and transition stops under `prefers-reduced-motion`.
- **Dismissible warnings:** standing warnings (math drift, games with no captured model) carry a dismiss button. A dismissal holds for everyone, on every browser, and Settings > System shows them again. It is tied to what the warning says, so a warning that changes shows again. Live faults (sync failure, stale data, Redis memory) cannot be dismissed.
- **Phones:** the sidebar becomes a scrollable tab bar. It used to be one unwrapped row of links wider than the screen, which pushed the whole page sideways.
- **Version:** the release is shown in the footer and in `/healthz`.

### Added
- **Analysis picker:** Last 10 min, 1h, 3h, 6h and 3 days alongside Last 24h, Today and This month, shortest first.
- **Redis memory alert:** a sticky alert on every screen while `used_memory` is over `REDIS_DB_SIZE` (default 2GB).
- **Authenticated Redis:** `REDIS_USERNAME`/`REDIS_PASSWORD`, or credentials in the URL. No credentials by default. Passwords are masked wherever a URL is printed.
- **`.env`:** loaded at startup (see `.env.example`); the real environment wins over it.
- **Nightly archive:** at 00:00:00Z every finished UTC day is gzipped to `S3_BUCKET`, or to `./stake-polling-logrotate-data`. It runs in its own process, never blocks polling and never deletes from Redis. The `/archive` page lists the stored days, with presigned S3 links, or `file://` links and downloads for the local store.
- **S3 setup:** `scripts/create-s3-bucket.py` and `docs/s3/*.example.json` for a private, encrypted, TLS-only bucket and a least-privilege IAM user.

## 1.0.0

Initial public release.
