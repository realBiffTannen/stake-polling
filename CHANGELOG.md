# Changelog

## Unreleased

### Added
- **Top Players page** (`/players`): the top 100 players by Engine's player ID, with return days and how often they come back, average session length, bets and bet size per session, average session total, and all-play totals. A player opens to every recorded session and day, with the games played. Daily history is backfilled to tracking start; sessions are recorded from this version on, because Engine gives no bet times. Each poll makes one extra request per game that took a bet in the last 15 minutes.
- **Longer look-back on the Turnover, Profit / Loss and Traffic pages**: the range picker now offers **60D**, **90D**, **6M** (six months, 180 days), **YTD** (1 January to today, `?days=ytd`) and **All** (since tracking start, `?days=all`) beside 7D, 14D and 30D, and the CSVs take the same values. The daily sync no longer stops at 180 days: it keeps everything since tracking start, so YTD and All read the full history. The daily sync keeps the full 180 days, so the new ranges fill from the existing daily history; the first sync after upgrading backfills the earlier days from the studio endpoint, several hundred requests spaced 100 ms apart.
- **Finer turnover charts** on the Turnover page, from the collector's trail: turnover **per hour** over the last 48 hours against what each hour of the day usually takes, **per 15 minutes** over the last 12 hours, and **per poll** (2.5 minutes by default) over the last 3 hours, each with a trailing average. The bucket still filling is drawn faint and a missed poll is a gap, never a zero or a double bar. A **By hour** table sits with the others at the foot of the page.

### Fixed
- **Studio P/L now reconciles with the Engine dashboard when games are on different revenue shares (10% and 5%).** Every figure used to apply a flat 10% to gross profit.
  - Today's P/L, the running curves and the hour grids on the Overview and Profit / Loss pages, and Settlement's today, come from the movement in Engine's balance (position less carry).
  - Month, lifetime and daily figures use the `revenueShare` and `turnoverShare` Engine reports, so a game that changed rate mid-month is right on both sides of the change. The daily sync now keeps both fields, and adds them to days it already stored: one request per day, once.
  - Everything else is converted at the rate in force when it happened, from a dated rate history read out of the daily sync: per-game and per-hour changes, bucket pages, spans, and the terminal's daily table. A month of bet-mode P/L is split at the date the rate changed.
  - Running-log entries written before this hold no per-game split and keep the flat 10%.
  - Profit alerts, the tape's house takes and Settlement's endpoint checks are the gross house win, and now say so.
- **The web dashboard exits when it is stopped.** Its update listener's Redis connection stayed open and kept the old process running after a restart.

### Changed
- A game's colour is now ranked by its turnover over the whole six months rather than 30 days, so some games may take a different colour on these pages until the rank settles. A range change still never repaints a game.

## 1.4.0 - 2026-09-25

### Added
- **Turnover page** (`/turnover`, third in the sidebar): turnover drawn every way it is worth looking at, over the last 7, 14 or 30 UTC days (`?days=`):
  - six tiles: turnover today against the same hours of yesterday, the month to date with its projection at the 7-day pace, the window's total, the average day over the last 7 full days against the 7 before, the best day, and the average bet;
  - turnover per day with its 7-day average, weekends shaded and today drawn faint;
  - the month so far as a running total, with the projection to its last day dashed;
  - the mean day of the week;
  - turnover by game, day by day, stacked - every game in the legend is a link that charts it alone (`?game=`), on its own scale;
  - each game's share of every day (100% stacked), a game-by-day heat grid, a leaderboard and share donut with the top-three share and the effective number of games, and a bump chart of each game's daily rank;
  - week-on-week change and average bet by game, and a small multiple of every game on its own scale;
  - an hour-by-day heat grid and the hour-of-day profile over the last 7 days;
  - base play against feature buys per day, and this month's turnover as a treemap by game and bet mode and a Sankey from the studio to base play and buys;
  - a sortable by-game table, a by-day table, and `/turnover.csv` - every game on every synced day of the range.

  Every game keeps one colour across the page, and picking a game repaints nothing. Past the seven main colours, a second, validated palette of ten (`TAIL_COLOURS` in `charts/donut.mjs`: ochre, orchid, emerald, plum, forest, raspberry, ocean, vermilion, indigo, rust) gives games 8 to 17 their own colour on the stacked and share charts, the cards, the legend chips and the treemap and Sankey, instead of Other's grey; the donut and the rank chart keep to the top seven. A day the sync missed is a gap, never a zero; the days before a game's first bet are marked apart from a quiet day.
- Three server-drawn SVG charts: columns with a same-axis average line (`charts/daily.mjs`), a bump chart (`charts/bump.mjs`) and small-multiple columns (`charts/mini.mjs`). A line chart series can be dashed, for projections.

- **Profit / Loss page** (`/pnl`, after Turnover): the studio's 10% share of the house win, against *expected* - the same 10% of turnover x edge, what the games' own RTP says it should be - with luck as the gap:
  - six tiles: P/L today against the same hours of yesterday, the month to date against its expectation, the window's total with days up and down and the current streak, luck over the window with the house margin against the edge, the best and the worst day;
  - today's running P/L against yesterday; P/L per day either side of zero with its 7-day average; the running total against the expected one; the drawdown below the running peak; a histogram of the days; the running house margin against the edge; the day of the week;
  - P/L by game day by day as diverging stacked bars (gains above zero, losses below, a tick at the net), a game-by-day heat grid on a diverging loss-grey-gain scale, a waterfall building the total game by game, luck by game, this month's noise bands (*Luck or fault?*), and a signed small multiple per game;
  - an hour-by-day grid and the hour-of-day profile over the last 7 days; sortable tables and `/pnl.csv`.
- **Traffic page** (`/traffic`, after Profit / Loss): players online and bets, whatever is staked:
  - six tiles: players online now against this time yesterday, today's peak against yesterday's, bets today against the same hours yesterday, players and bets a day over the last 7 full days against the 7 before, and bets per player-day;
  - players online and running bets through today against yesterday; players online every poll over 7 days; online and bets hour by day; both hour-of-day profiles;
  - bets and players per day with 7-day averages, new against returning players, bets per player, the day of the week;
  - online now and peak online over 24 hours by game, a game-by-hour grid of players online, bets by game day by day (every game its own colour, pick one to chart it alone), leaderboards of bets, players and bets per player, week on week, and a small multiple per game; sortable tables and `/traffic.csv`.
- A game wears the same colour on Turnover, Profit / Loss and Traffic, and on every range: its colour rank is its place by turnover over the last 30 days (`src/insights/days.mjs`, shared by the three pages with `src/web/views/metric-parts.mjs`).
- New charts: signed columns and a running total filled green above zero and red below with a dashed expectation (`charts/daily.mjs`), diverging stacked bars and a waterfall (`charts/diverging.mjs`), a diverging colour scale for the heat grid, signed small multiples, and a per-column tone.

### Changed
- **Overview:** players online is now drawn like the running studio P/L and sits straight under it - the same size, today against yesterday dashed on the fixed 00:00-24:00 axis, with the newest reading and the day's peak as its figure.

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
