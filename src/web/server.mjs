import { createServer } from 'node:http';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { gzipSync } from 'node:zlib';
import { html } from './html.mjs';
import { renderInsights, insightsCsv, insightsPdf } from './views/insights.mjs';
import { shell, documentFor, polledText } from './views/shell.mjs';
import { STATIC } from './static.mjs';
import { createPageCache } from './page-cache.mjs';
import { refill } from './fills.mjs';
import { renderOverview, countdownHtml } from './views/overview.mjs';
import { renderHome } from './views/home.mjs';
import { renderGames } from './views/games.mjs';
import { renderAnalysis } from './views/analysis.mjs';
import { renderLog } from './views/log.mjs';
import { renderSettlement } from './views/settlement.mjs';
import { settlement, dataHealth } from '../insights/settlement.mjs';
import { listOf } from '../games.mjs';
import { spanOf, SPANS, GAME_SPANS } from '../insights/span.mjs';
import { dayBounds } from '../store/export.mjs';
import { renderGamePage } from './views/game.mjs';
import { renderModePage } from './views/mode.mjs';
import { renderBucketsPage } from './views/buckets.mjs';
import { renderTrends } from './views/trends.mjs';
import { renderTurnover, turnoverCsv } from './views/turnover.mjs';
import { renderPnl, pnlCsv } from './views/pnl.mjs';
import { renderTraffic, trafficCsv } from './views/traffic.mjs';
import { renderPlayers, renderPlayer } from './views/players.mjs';
import { renderMath } from './views/math.mjs';
import { renderDonate } from './views/donate.mjs';
import { renderArchive } from './views/archive.mjs';
import { renderLogin } from './views/login.mjs';
import { renderSettings } from './views/settings.mjs';
import { viewerMenu, pollBarHtml } from './views/shell.mjs';
import { parseCookies, cookie, isSecure, newCsrf, csrfOk, readForm, safeNext, SESSION_COOKIE, CSRF_COOKIE } from './http-auth.mjs';
import { VERSION } from '../version.mjs';
import { gameModel } from '../math/checks.mjs';

// The only routes that take a POST: every other route is read-only.
const POST_ROUTES = new Set(['/login', '/logout', '/settings/auth', '/dismiss']);
const DISMISS_KEY = /^[a-z][a-z-]{0,40}:[0-9a-f]{12}$/;

const HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  // same-origin, not no-referrer: under no-referrer a browser sends "Origin: null"
  // on a form POST, and the CSRF check (http-auth.mjs) refuses a null origin.
  // Nothing is sent to other sites either way.
  'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': 'no-store',
};

/**
 * The slug of a `/game/<slug>/buckets` request, or null for every other path.
 *
 * Computed from the raw URL alone, before `read()` runs - `read()` needs to
 * know which game's per-mode trail (if any) is worth fetching for this
 * request BEFORE it fetches anything, and slug validity against the live
 * roster is checked later, against `model`, once `read()` has returned one.
 */
function bucketsSlugFrom(pathname) {
  if (!pathname.startsWith('/game/')) return null;
  let parts;
  try { parts = pathname.slice(6).split('/').map(decodeURIComponent); } catch { return null; }
  return parts.length === 2 && parts[1] === 'buckets' && parts[0] ? parts[0] : null;
}

/**
 * The query `read()` builds the insights model from. A game page scopes it to
 * its own slug: the path names the game, not a `?game=` parameter, and
 * without this every player figure on a game page was the whole studio's.
 */
function queryFor(url) {
  if (!url.pathname.startsWith('/game/')) return url.searchParams;
  let slug;
  try { slug = decodeURIComponent(url.pathname.slice(6).split('/')[0]); } catch { return url.searchParams; }
  const query = new URLSearchParams(url.searchParams);
  if (slug) query.set('game', slug);
  return query;
}

/**
 * Which per-mode trails `read()` must fetch for this request: every game's
 * for the analysis page, one game's for its own page. Both carry the tape,
 * which reads the last 24 hours of mode trail whatever span is picked.
 */
function modesFor(url) {
  if (url.pathname === '/analysis') return 'all';
  if (!url.pathname.startsWith('/game/')) return null;
  let parts;
  try { parts = url.pathname.slice(6).split('/').map(decodeURIComponent); } catch { return null; }
  return parts.length === 1 && parts[0] ? parts[0] : null;
}

/**
 * Whose longer trail `read()` must fetch: the studio's for the trends page,
 * one game's for its own page. Seven days of it - the players-online chart
 * reaches back that far and the hour-of-day profile averages over it.
 */
function historyFor(url) {
  if (['/trends', '/turnover', '/pnl', '/traffic'].includes(url.pathname)) return 'studio';
  return modesFor(url) === 'all' ? null : modesFor(url);
}

/**
 * How many hours of trail `read()` must fetch by time, apart from the shared
 * 24-hour trail: only an analysis span longer than that asks for more.
 */
function trailHoursFor(url) {
  if (url.pathname !== '/analysis') return null;
  const hours = SPANS[spanOf(url.searchParams.get('span'))].hours ?? 0;
  return hours > 24 ? hours : null;
}

// Player insights lived at the root until the overview took it. A bookmark or
// an open tab carrying its filters still lands on it, filters intact.
const INSIGHTS_PARAMS = ['game', 'from', 'to', 'days', 'sort', 'dir'];

/** The rendered pages worth caching: every HTML route, never health or exports. */
function cacheable(pathname) {
  return ['/', '/games', '/turnover', '/pnl', '/traffic', '/insights', '/analysis', '/settlement', '/log', '/live', '/trends', '/math', '/donate', '/players'].includes(pathname) || pathname.startsWith('/game/') || pathname.startsWith('/players/');
}

const COMPRESSIBLE = /^(text\/|application\/json|image\/svg\+xml)/;

/**
 * Read-only HTTP boundary. read(query, hint) returns explicit metric view models.
 *
 * Pages are cached per data version (`version()` - the poll tick the data
 * came from): the collector writes once per poll period, so a page rendered
 * from one tick is good until the next. The two request-time values on a
 * page - how long ago the collector polled, and the countdown to its next
 * poll - are fills, recomputed on every serve (see fills.mjs). `warm(paths)`
 * renders pages into the cache ahead of the first visitor after a tick.
 */
export function createWebServer({ read, log = null, exporter = null, archive = null, auth = null, dismissals = null, version = () => null, now = Date.now, pageTtlMs = 150_000 }) {
  const pages = createPageCache({ max: 200, ttlMs: pageTtlMs, now });

  // Everything behind the static files: one rendered response, never touched
  // by caching or transport. The handler and warm() both call this.
  async function route(url) {
    const page = (body, title, state) => ({ status: 200, type: 'text/html; charset=utf-8',
      body: String(url.searchParams.get('fragment') === '1' ? body : documentFor({ body, title, team: state?.meta?.team ?? null })), state });
    const text = (status, message, extra = {}) => ({ status, type: 'text/plain', body: message, headers: extra });
    if (!['/', '/games', '/turnover', '/turnover.csv', '/pnl', '/pnl.csv', '/traffic', '/traffic.csv', '/insights', '/analysis', '/settlement', '/log', '/live', '/trends', '/math', '/donate', '/archive', '/export.csv', '/export.pdf', '/healthz', '/players'].includes(url.pathname) && !url.pathname.startsWith('/game/') && !url.pathname.startsWith('/players/')) return text(404, 'Page not found');
    if (url.pathname === '/log' && !log) return text(404, 'Page not found');
    if (url.pathname === '/archive' && !archive) return text(404, 'Page not found');
    if (url.pathname === '/' && INSIGHTS_PARAMS.some(p => url.searchParams.has(p))) return text(302, '', { location: `/insights?${url.searchParams}` });
    try {
      const { model, state } = await read(queryFor(url), { bucketsSlug: bucketsSlugFrom(url.pathname), modesFor: modesFor(url), teamDays: ['/settlement', '/', '/turnover', '/pnl', '/traffic'].includes(url.pathname) ? 2 : null, onlineDays: ['/', '/traffic'].includes(url.pathname) ? 2 : null, history: historyFor(url), trailHours: trailHoursFor(url) });
      if (url.pathname === '/healthz') return { status: 200, type: 'application/json', body: JSON.stringify({ ok: true, version: VERSION, collectorStale: !!state.stale, dailySyncError: model.snapshot.error ?? null }) };
      if (url.pathname.startsWith('/game/')) {
        let parts;
        try { parts = url.pathname.slice(6).split('/').map(decodeURIComponent); } catch { return text(404, 'Unknown game'); }
        // Destructure the REST too: every other route here matches exactly, and
        // this one must as well. `/game/<slug>/mode/<mode>/anything` has a
        // trailing segment nothing consumes, and `/game/<slug>/` (an empty
        // trailing segment from the slash) is section === '' - defined, not
        // absent - so it must 404 rather than fall through as if no section
        // were given at all.
        const [slug, section, mode, ...rest] = parts;
        // The roster, or any title the catalogue lists - live or not.
        if (!model.options.some(g => g.slug === slug) && !(state.titles ?? []).some(t => t.slug === slug)) return text(404, 'Unknown game');
        if (rest.length) return text(404, 'Page not found');
        const math = gameModel(state.math, slug);
        const modeRows = Array.isArray(state.modeRows?.[slug]) ? state.modeRows[slug] : [];
        const modeDays = state.modeDays?.[slug] ?? {};
        if (section === undefined) return page(renderGamePage({ slug, model, state, math, modeRows, modeDays, span: spanOf(url.searchParams.get('span'), GAME_SPANS), online: url.searchParams.get('online') }), slug, state);
        if (section === 'mode' && mode) return page(renderModePage({ slug, mode, model, state, math, modeRows, modeDays }), `${slug} ${mode}`, state);
        if (section === 'buckets' && !mode) {
          const gameTrail = state.gameTrails?.[slug] ?? [];
          const modeTrail = state.modeTrails?.[slug] ?? [];
          return page(renderBucketsPage({ slug, model, state, cadence: url.searchParams.get('cadence'), gameTrail, modeTrail }), `${slug} buckets`, state);
        }
        return text(404, 'Page not found');
      }
      if (url.pathname === '/trends') return page(renderTrends({ model, state, catalogue: state.catalogue ?? {}, math: state.math ?? {}, online: url.searchParams.get('online'), turnover: url.searchParams.get('turnover') }), 'Trends', state);
      if (url.pathname === '/turnover') return page(renderTurnover({ state, days: url.searchParams.get('days'), game: url.searchParams.get('game') }), 'Turnover', state);
      if (url.pathname === '/turnover.csv') {
        const days = url.searchParams.get('days');
        return { status: 200, type: 'text/csv; charset=utf-8', body: turnoverCsv({ state, days }),
          headers: { 'content-disposition': `attachment; filename="turnover-${new Date(Number(state.now) || now()).toISOString().slice(0, 10)}.csv"` } };
      }
      if (url.pathname === '/pnl') return page(renderPnl({ state, days: url.searchParams.get('days'), game: url.searchParams.get('game') }), 'Profit / Loss', state);
      if (url.pathname === '/traffic') return page(renderTraffic({ state, days: url.searchParams.get('days'), game: url.searchParams.get('game') }), 'Traffic', state);
      if (url.pathname === '/players') return page(renderPlayers({ state, days: url.searchParams.get('days') }), 'Top Players', state);
      if (url.pathname.startsWith('/players/')) {
        let id;
        try { id = decodeURIComponent(url.pathname.slice('/players/'.length)); } catch { return text(404, 'Unknown player'); }
        const body = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? renderPlayer({ state, id }) : null;
        return body ? page(body, `Player ${id}`, state) : text(404, 'Unknown player');
      }
      if (url.pathname === '/pnl.csv' || url.pathname === '/traffic.csv') {
        const days = url.searchParams.get('days');
        const which = url.pathname === '/pnl.csv' ? 'pnl' : 'traffic';
        return { status: 200, type: 'text/csv; charset=utf-8', body: which === 'pnl' ? pnlCsv({ state, days }) : trafficCsv({ state, days }),
          headers: { 'content-disposition': `attachment; filename="${which}-${new Date(Number(state.now) || now()).toISOString().slice(0, 10)}.csv"` } };
      }
      if (url.pathname === '/donate') return page(renderDonate({ state }), 'Donations', state);
      if (url.pathname === '/math') return page(renderMath({ model, state, math: state.math ?? {}, live: state.liveSlugs ?? [] }), 'Game math', state);
      if (url.pathname === '/export.csv') return { status: 200, type: 'text/csv; charset=utf-8', body: insightsCsv(model), headers: { 'content-disposition': 'attachment; filename="player-insights.csv"' } };
      if (url.pathname === '/export.pdf') {
        const name = `player-insights-${model.from}-to-${model.to}.pdf`.replace(/[^\w.-]/g, '_');
        return { status: 200, type: 'application/pdf', body: insightsPdf(model, { team: state?.meta?.team ?? null, now: now() }), headers: { 'content-disposition': `attachment; filename="${name}"` } };
      }
      if (url.pathname === '/analysis') return page(renderAnalysis({ state, model, span: spanOf(url.searchParams.get('span')) }), 'Analysis', state);
      if (url.pathname === '/settlement') {
        // Reconciles one upstream endpoint against another, so it reads the
        // raw snapshots rather than the dashboard's derived rows.
        const raw = state.raw ?? {};
        const roster = listOf(raw.roster?.data);
        const figures = settlement({ balance: raw.balance?.data ?? null, rows: roster, teamTrail: state.teamTrail ?? [],
          daily: model.daily ?? [], snapshot: state.dailySnapshot, money: state.money, now: state.now });
        const health = dataHealth({ roster, games: listOf(raw.games?.data), perGame: raw.perGame ?? {},
          snapshots: { roster: raw.roster?.ts, games: raw.games?.ts, balance: raw.balance?.ts, graph: raw.graph?.ts, lifetime: raw.lifetime?.ts },
          now: state.now, pollMinutes: state.pollMinutes, money: state.money, cadence: state.cadence ?? {} });
        return page(renderSettlement({ state, model, settlement: figures, health }), 'Settlement', state);
      }
      if (url.pathname === '/log') {
        const query = new URLSearchParams(url.searchParams);
        query.delete('fragment');
        const { page: entries, sources, source } = await log(query);
        return page(renderLog({ state, page: entries, sources, source, total: entries.total }), 'Poll log', state);
      }
      if (url.pathname === '/archive') {
        // A store that cannot be listed (S3 unreachable, credentials wrong)
        // is said on the page, not turned into a 503 for the whole page.
        let listing;
        try { listing = await archive.list(); } catch (err) { listing = { ...(archive.describe?.() ?? {}), files: [], error: String(err?.message ?? err) }; }
        return page(renderArchive({ state, listing }), 'Archive', state);
      }
      if (url.pathname === '/') return page(renderHome(state), 'Overview', state);
      if (url.pathname === '/games') return page(renderGames(state), 'Games', state);
      if (url.pathname === '/live') {
        return page(shell({ state, body: html`<div class="page-heading"><div><div class="eyebrow">RIGHT NOW</div><h1>Live operations<span>.</span></h1><p>Current roster, accounting totals and observed activity from the collector.</p></div></div>${renderOverview(state, { sort: url.searchParams.get('sort'), panes: url.searchParams.get('panes') !== '0' })}`, active: 'live', title: 'Live operations' }), 'Live operations', state);
      }
      return page(renderInsights(model, state), 'Player insights', state);
    } catch {
      return { status: 503, type: 'text/html; charset=utf-8', body: documentFor({ body: html`<div class="content"><h1>Data temporarily unavailable</h1><p>The dashboard could not read its data. Check Redis and reload.</p><a href="/">Try again</a></div>` }) };
    }
  }

  /** A cached rendered page, or a fresh render stored for its data version. */
  async function pageFor(url) {
    const key = pages.keyOf(url);
    const hit = pages.get(key, version());
    if (hit) return hit;
    const out = await route(url);
    if (out.status !== 200 || !out.state) return out;
    const entry = { status: 200, type: out.type, body: out.body, lastOk: out.state.lastOk ?? null, pollMinutes: out.state.pollMinutes };
    const v = out.state.dataVersion;
    if (v !== null && v !== undefined) pages.set(key, v, entry);
    return entry;
  }

  // The request-time values, as of this serve.
  const fillsFor = (entry, viewer) => ({
    age: () => polledText(entry.lastOk ? Math.max(0, now() - entry.lastOk) : null),
    countdown: () => countdownHtml(now(), entry.pollMinutes),
    pollbar: () => pollBarHtml(now(), entry.pollMinutes),
    viewer: () => viewerMenu(viewer),
    'csrf-input': () => String(html`<input type="hidden" name="csrf" value="${viewer?.csrf ?? ''}">`),
  });

  const server = createServer(async (req, res) => {
    const gzipOk = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const send = (status, body, type = 'text/html; charset=utf-8', extra = {}) => {
      const headers = { ...HEADERS, 'content-type': type, ...extra };
      let payload = String(body);
      if (gzipOk && COMPRESSIBLE.test(type) && payload.length >= 1024) {
        payload = gzipSync(payload);
        headers['content-encoding'] = 'gzip';
        headers.vary = 'accept-encoding';
      }
      res.writeHead(status, headers);
      res.end(req.method === 'HEAD' ? '' : payload);
    };
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(400, 'Invalid URL', 'text/plain'); }
    const postable = POST_ROUTES.has(url.pathname);
    if (!(['GET', 'HEAD'].includes(req.method) || (req.method === 'POST' && postable))) {
      return send(405, 'Method not allowed', 'text/plain', { allow: postable ? 'GET, HEAD, POST' : 'GET, HEAD' });
    }
    const file = STATIC[url.pathname];
    if (file) {
      // A day under its content-hash URL, then revalidated by ETag.
      const headers = { ...HEADERS, 'content-type': file.type, etag: file.etag, vary: 'accept-encoding',
        'cache-control': url.searchParams.get('v') === file.version ? 'public, max-age=86400, immutable' : 'no-cache' };
      if (req.headers['if-none-match'] === file.etag) { res.writeHead(304, headers); return res.end(); }
      const zipped = gzipOk;
      if (zipped) headers['content-encoding'] = 'gzip';
      res.writeHead(200, headers);
      return res.end(req.method === 'HEAD' ? '' : zipped ? file.gzip : file.body);
    }
    if (url.pathname === '/favicon.ico') return send(204, '', 'image/x-icon');

    // ---- sign-in. Everything below this needs a session while sign-in is on,
    // except /healthz (for monitors) and the sign-in page itself.
    const cookies = parseCookies(req.headers.cookie);
    const secure = isSecure(req);
    const setCookies = [];
    let csrf = cookies[CSRF_COOKIE];
    if (!csrf || csrf.length < 16 || csrf.length > 100) {
      csrf = newCsrf();
      setCookies.push(cookie(CSRF_COOKIE, csrf, { secure }));
    }
    const withCookies = (extra = {}, more = []) => (setCookies.length || more.length ? { ...extra, 'set-cookie': [...setCookies, ...more] } : extra);
    const redirect = (location, more = []) => { res.writeHead(303, { ...HEADERS, location, ...withCookies({}, more) }); res.end(); };
    let viewer = { enabled: false, csrf };
    if (auth) {
      try {
        const status = await auth.status();
        const user = status.enabled ? await auth.sessionUser(cookies[SESSION_COOKIE]) : null;
        viewer = { enabled: status.enabled, username: user ?? status.username, user, csrf };
      } catch {
        // Unknown is not "off": with Redis unreadable, fail closed.
        return send(503, 'The sign-in check is unavailable. Check Redis, then reload.', 'text/plain');
      }
    }
    const ip = req.socket.remoteAddress ?? '?';
    const sessionCookie = (result) => cookie(SESSION_COOKIE, result.token, { maxAge: result.maxAge, secure });
    const clearSession = cookie(SESSION_COOKIE, '', { maxAge: 0, secure });

    if (req.method === 'POST') {
      const form = await readForm(req).catch(() => null);
      if (!form) return send(400, 'Send the form as application/x-www-form-urlencoded, under 16 KB.', 'text/plain');
      const valid = csrfOk(req, cookies, form);
      if (url.pathname === '/login') {
        const next = safeNext(form.get('next'));
        if (!auth || !viewer.enabled) return redirect('/');
        if (!valid) return redirect(`/login?error=csrf&next=${encodeURIComponent(next)}`);
        const result = await auth.login({ username: form.get('username') ?? '', password: form.get('password') ?? '', keep: form.get('keep') === '1', ip });
        if (result.error) return redirect(`/login?error=${result.error}&next=${encodeURIComponent(next)}`);
        return redirect(next, [sessionCookie(result)]);
      }
      if (url.pathname === '/dismiss') {
        // A standing warning dismissed for everyone (views/parts.mjs), or
        // every dismissed warning shown again (restore=all, from Settings).
        const wantsJson = /application\/json/.test(req.headers.accept ?? '');
        if (!dismissals) return send(404, 'Page not found', 'text/plain');
        if (viewer.enabled && !viewer.user) return send(401, 'Sign in required.', 'text/plain');
        if (!valid) return send(403, 'The form expired. Reload the page and try again.', 'text/plain');
        const key = String(form.get('key') ?? '');
        if (form.get('restore') === 'all') await dismissals.clear();
        else if (DISMISS_KEY.test(key)) await dismissals.add(key);
        else return send(400, 'Unknown warning.', 'text/plain');
        pages.clear();
        if (wantsJson) { res.writeHead(204, HEADERS); return res.end(); }
        return redirect(safeNext(form.get('back')));
      }
      if (url.pathname === '/logout') {
        if (!valid) return send(403, 'The form expired. Reload the page and try again.', 'text/plain');
        if (auth) await auth.logout(cookies[SESSION_COOKIE]);
        return redirect(viewer.enabled ? '/login' : '/', [clearSession]);
      }
      // /settings/auth
      const action = String(form.get('action') ?? '');
      const back = (params) => `/settings?${new URLSearchParams({ tab: 'security', ...params })}`;
      if (!auth) return send(404, 'Page not found', 'text/plain');
      if (!valid) return redirect(back({ error: 'csrf', form: action }));
      if (action !== 'enable' && !viewer.user) return viewer.enabled ? redirect('/login?next=%2Fsettings') : redirect(back({ error: 'not-on', form: action }));
      const current = form.get('current') ?? '';
      let result;
      if (action === 'enable') result = await auth.enable({ username: form.get('username') ?? '', password: form.get('password') ?? '', confirm: form.get('confirm') ?? '' });
      else if (action === 'change') result = await auth.change({ current, username: form.get('username') ?? '', password: form.get('password') ?? '', confirm: form.get('confirm') ?? '', ip });
      else if (action === 'signout-all') result = await auth.signOutEverywhere({ current, ip });
      else if (action === 'disable') result = await auth.disable({ current, ip });
      else return send(400, 'Unknown settings action.', 'text/plain');
      if (result.error) return redirect(back({ error: result.error, form: action }));
      if (action === 'enable') return redirect(back({ ok: 'enabled' }), [sessionCookie(result)]);
      if (action === 'change') return redirect(back({ ok: 'changed' }), [sessionCookie(result)]);
      if (action === 'signout-all') return redirect('/login?next=%2Fsettings', [clearSession]);
      return redirect(back({ ok: 'disabled' }), [clearSession]);
    }

    if (url.pathname === '/login') {
      if (!viewer.enabled) return redirect('/');
      if (viewer.user) return redirect(safeNext(url.searchParams.get('next')));
      const page = documentFor({ body: renderLogin({ error: url.searchParams.get('error'), next: safeNext(url.searchParams.get('next')), csrf }), title: 'Sign in' });
      return send(200, page, 'text/html; charset=utf-8', withCookies());
    }
    if (viewer.enabled && !viewer.user && url.pathname !== '/healthz') {
      // A page load goes to the sign-in page and comes back after; anything
      // else (a live-refresh fragment, a CSV, an archive file) is just refused.
      const pageLoad = req.method === 'GET' && url.searchParams.get('fragment') !== '1' && !url.pathname.startsWith('/export') && !url.pathname.startsWith('/archive/file/');
      if (pageLoad) return redirect(`/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`);
      return send(401, 'Sign in required.', 'text/plain', withCookies());
    }
    if (url.pathname === '/settings') {
      if (!auth) return send(404, 'Page not found', 'text/plain');
      try {
        const { state } = await read(queryFor(url), {});
        const flash = { ok: url.searchParams.get('ok'), error: url.searchParams.get('error'), form: url.searchParams.get('form') };
        const body = renderSettings({ state, tab: url.searchParams.get('tab'), auth: { enabled: viewer.enabled, username: viewer.username }, csrf, flash,
          confirm: url.searchParams.get('confirm'), archive: archive?.describe?.() ?? null, version: VERSION });
        const doc = url.searchParams.get('fragment') === '1' ? String(body) : documentFor({ body, title: 'Settings', team: state?.meta?.team ?? null });
        return send(200, refill(doc, fillsFor({ lastOk: state.lastOk, pollMinutes: state.pollMinutes }, viewer)), 'text/html; charset=utf-8', withCookies());
      } catch {
        return send(503, 'Settings are unavailable. Check Redis, then reload.', 'text/plain');
      }
    }
    if (url.pathname.startsWith('/archive/file/')) {
      // The local store's files. An S3 store answers null here - its links go
      // straight to S3, presigned - and so does any name that is not exactly
      // an archive's, so nothing outside the archive directory is reachable.
      let name;
      try { name = decodeURIComponent(url.pathname.slice('/archive/file/'.length)); } catch { return send(404, 'Not found', 'text/plain'); }
      let file = null;
      try { file = archive ? await archive.open(name) : null; } catch { file = null; }
      if (!file) return send(404, 'Not found', 'text/plain');
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/gzip', 'content-length': String(file.size),
        'content-disposition': `attachment; filename="${name}"` });
      if (req.method === 'HEAD') { file.stream.destroy(); return res.end(); }
      try { await pipeline(file.stream, res); } catch { res.destroy(); }
      return;
    }
    if (url.pathname === '/export/log.csv') {
      // Raw poll-log CSV, streamed chunk by chunk straight out of Redis: a
      // whole day of every stream is a few hundred thousand rows, and holding
      // it as one string would put all of it in memory per download.
      if (!exporter) return send(404, 'Page not found', 'text/plain');
      const date = url.searchParams.get('date');
      if (date && !dayBounds(date)) return send(400, 'Give the date as YYYY-MM-DD - a real UTC calendar day.', 'text/plain');
      let out;
      try { out = await exporter(url.searchParams); } catch { return send(503, 'Export unavailable. Check Redis and retry.', 'text/plain'); }
      if (!out) return send(404, 'Unknown stream', 'text/plain');
      res.writeHead(200, { ...HEADERS, 'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${String(out.filename).replace(/[^\w.-]/g, '_')}"` });
      if (req.method === 'HEAD') return res.end();
      // A failure mid-stream cannot change the status any more; the file is
      // cut short rather than the process falling over.
      try { for await (const chunk of out.chunks) if (!res.write(chunk)) await once(res, 'drain'); } catch { /* truncated */ }
      return res.end();
    }
    const out = cacheable(url.pathname) ? await pageFor(url) : await route(url);
    const isPage = out.status === 200 && out.type?.startsWith('text/html');
    const entry = 'lastOk' in out ? out : { lastOk: out.state?.lastOk ?? null, pollMinutes: out.state?.pollMinutes };
    const body = isPage ? refill(out.body, fillsFor(entry, viewer)) : refill(out.body);
    return send(out.status, body, out.type, isPage ? withCookies(out.headers ?? {}) : out.headers ?? {});
  });

  /** Render `paths` into the page cache, one after another; failures are skipped. */
  server.warm = async (paths = []) => {
    for (const path of paths) {
      try { await pageFor(new URL(path, 'http://localhost')); } catch { /* the next visitor renders it */ }
    }
  };
  return server;
}
