/**
 * The pieces the Turnover, Profit / Loss and Traffic pages are built from:
 * one card, one tile delta, one range picker, one game picker and one game
 * palette, so the three pages read as one system.
 *
 * Colour follows the game: its colour rank is its place by turnover over the
 * last 30 days (insights/days.mjs), the same on every page and every range.
 * The seven biggest take the main palette, the next ten the tail palette, and
 * only past those does a game fold into Other's grey.
 */

import { html, raw } from '../html.mjs';
import { blank, DASH } from '../format.mjs';
import { formatUsdSigned } from '../../money.mjs';
import { sparkline } from '../svg.mjs';
import { panelId } from './parts.mjs';
import { swatch } from './trend-panels.mjs';
import { GAME_COLOURS, TAIL_COLOURS, OTHER_COLOUR } from '../charts/donut.mjs';
import { miniBars } from '../charts/mini.mjs';
import { PICKER } from '../../insights/days.mjs';
import { HISTORY_DAYS } from '../../insights/sync.mjs';

export const hh = (h) => String(h).padStart(2, '0');
export const dayName = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const short = (date) => date.slice(5);
export const pct = (share, dp = 0) => (blank(share) ? DASH : `${(Number(share) * 100).toFixed(dp)}%`);

/** A game's own colour: its slot's, or past the seventh its tail colour, and Other's grey only past those. */
export function colourOf(g) {
  if (!g || g.rank === null || g.rank === undefined) return OTHER_COLOUR;
  if (g.slot !== null && g.slot !== undefined) return GAME_COLOURS[g.slot];
  return TAIL_COLOURS[g.rank - GAME_COLOURS.length] ?? OTHER_COLOUR;
}
/** Whether a game has a colour of its own; past that, stacked layers fold it into Other. */
export const coloured = (g) => g.rank !== null && g.rank !== undefined && g.rank < GAME_COLOURS.length + TAIL_COLOURS.length;

/** A page link carrying the range and the picked game, each only when it is not the default. */
export function pageHref(path, { days = null, game = null } = {}, hash = '') {
  const query = new URLSearchParams();
  if (days && Number(days) !== 30) query.set('days', String(days));
  if (game) query.set('game', game);
  return `${path}${String(query) ? `?${query}` : ''}${hash}`;
}

/** One chart panel: a title, one key figure, the chart, and a footnote when the chart needs one. */
export function card(title, stat, chart, { note = null, cls = '', id = null } = {}) {
  return html`<section class="panel chart-panel today-panel ${cls}" id="${id ?? panelId(title)}"><div class="chart-head"><h2>${title}</h2>${stat ? html`<span class="chart-stat">${stat}</span>` : null}</div>
    ${chart}${note ? html`<div class="chart-foot"><span>${note}</span></div>` : null}</section>`;
}

export const pair = (a, b) => html`<div class="today-pair">${a}${b}</div>`;

export function section(eyebrow, title, text) {
  return html`<div class="page-heading section-break"><div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2><p>${text}</p></div></div>`;
}

/**
 * The change from `before` to `value`: a percentage for volumes, dollars for
 * P/L (a percentage of a figure that can cross zero means nothing). Words and
 * an arrow carry the direction as well as colour.
 */
export function versus(value, before, words, { kind = 'pct' } = {}) {
  if (blank(value) || blank(before)) return html`<div class="kpi-delta none">nothing ${words} to compare</div>`;
  const v = Number(value), b = Number(before);
  if (kind === 'usd') {
    const diff = v - b;
    if (Math.abs(diff) < 0.005) return html`<div class="kpi-delta flat">= level <span>vs ${words}</span></div>`;
    return html`<div class="kpi-delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'} ${formatUsdSigned(diff)} <span>vs ${words}</span></div>`;
  }
  if (b === 0) return v === 0 ? html`<div class="kpi-delta flat">= level <span>vs ${words}</span></div>` : html`<div class="kpi-delta up">▲ from none <span>vs ${words}</span></div>`;
  const change = Math.round(((v - b) / Math.abs(b)) * 100);
  if (change === 0) return html`<div class="kpi-delta flat">= level <span>vs ${words}</span></div>`;
  return html`<div class="kpi-delta ${change > 0 ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${Math.abs(change)}% <span>vs ${words}</span></div>`;
}

/** A tile's sparkline, in `tone` (blue, good or bad), or nothing when nothing was measured. */
export const spark = (values, tone = 'blue') => (values.some((v) => !blank(v)) ? html`<div class="kpi-spark ${tone}">${sparkline(values, { width: 160, height: 34 })}</div>` : null);

/** The picker: 7D to 6M, then MTD, YTD and All, keeping the picked game. `range` is the picked key (a day count, 'mtd', 'ytd' or 'all'). */
export function rangePicker(path, range, game = null) {
  const label = (n) => (n === 'mtd' ? 'MTD' : n === 'ytd' ? 'YTD' : n === 'all' ? 'All' : n === HISTORY_DAYS ? '6M' : `${n}D`);
  return html`<span class="quick-ranges span-picker" role="group" aria-label="Days">${PICKER.map((n) =>
    html`<a href="${pageHref(path, { days: n, game })}" class="${n === range ? 'selected' : ''}"${n === range ? raw(' aria-current="true"') : null}>${label(n)}</a>`)}</span>`;
}

/**
 * The game legend that is also the picker: All games, then every game in its
 * own colour with a figure, each a link that charts it alone.
 */
export function gameChips({ path, range, games, focus, value = (g) => g.total, total = null, format = String, anchor = '' }) {
  const chip = (slug, label, figure, fills) => {
    const body = html`${swatch(fills)}${label}<span>${blank(figure) ? DASH : format(figure)}</span>`;
    const href = pageHref(path, { days: range, game: slug }, anchor);
    return (focus?.slug ?? null) === slug ? html`<a href="${href}" class="selected" aria-current="true">${body}</a>` : html`<a href="${href}">${body}</a>`;
  };
  return html`<div class="game-legend" role="group" aria-label="Pick a game to chart on its own">
    ${chip(null, 'All games', total, GAME_COLOURS.slice(0, 3))}${games.map((g) => chip(g.slug, g.name, value(g), [colourOf(g)]))}</div>`;
}

/** A legend row of swatches and names. */
export const legendRow = (items) => html`<div class="today-legend">${items.map(([colour, name]) => html`<span>${swatch([colour])}${name}</span>`)}</div>`;

/** The sync notices every daily page carries: nothing synced, some days missing, or today's figures going stale. */
export function syncNotices(daily, range, stale) {
  const synced = daily.filter((d) => d.measured).length;
  const fetched = daily.find((d) => d.current)?.fetchedAt;
  return html`${synced === 0 ? html`<div class="notice warning">The daily sync has not stored any days yet, so the day-by-day charts are empty. It needs a session id (.sid) to run.</div>`
    : synced < range ? html`<div class="notice">${synced} of the last ${range} days are synced; the rest are gaps, not zeros.</div>` : null}
  ${stale && fetched ? html`<div class="notice warning">The daily sync last fetched today's figures at ${new Date(fetched).toISOString().slice(11, 16)}Z; today's bar may be behind. Check the session id if it stays that way.</div>` : null}`;
}

/** Rows as CSV, with spreadsheet formulas in text cells defused. */
export function csvOf(keys, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [keys.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';
}

/**
 * A small multiple per game, each on its own scale: the game's swatch, name
 * (linking to its page) and headline figure, its days, and a foot line.
 * `signed` draws gains and losses either side of the game's own zero.
 */
export function multiples({ games, daily, headline, foot, values = (g) => g.daily, format = String, signed = false, name = 'turnover' }) {
  const current = daily.findIndex((d) => d.current);
  return html`<div class="multiples">${games.map((g) => html`<article class="multiple"><div class="multiple-head">${swatch([colourOf(g)])}<a href="/game/${encodeURIComponent(g.slug)}" title="${g.name}">${g.name}</a><b>${headline(g)}</b></div>
    ${miniBars({ values: values(g), labels: daily.map((d) => dayName(d.date)), colour: colourOf(g), format, title: g.name, before: g.before, current, signed, name })}
    <div class="multiple-foot">${foot(g)}</div></article>`)}</div>`;
}

/** Week on week as a foot-line fragment: an arrow and a percentage, or "new". */
export function weekWords(week) {
  const w = week?.change ?? null;
  if (w === null) return html`<span>new</span>`;
  return html`<span class="${w > 0 ? 'up' : w < 0 ? 'down' : ''}">${w > 0 ? '▲' : w < 0 ? '▼' : '='} ${Math.abs(Math.round(w * 100))}%</span> wow`;
}
