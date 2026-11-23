/**
 * The time picker: this month, today, or a rolling window ending now.
 *
 *   month   what the API reports - month-to-date from the 1st at 00:00Z. The
 *           per-game and per-mode responses carry nothing finer.
 *   today   the change since 00:00:00Z, read off the collector's own trail.
 *           At 01:00Z that is one hour of play, because one hour of the UTC
 *           day has elapsed - not a rolling window.
 *   1h..3d  the change over the trailing `hours`, from the same trail.
 *
 * Today is pinned to midnight UTC on purpose, independent of the configured
 * accounting-day hour: "today" on this picker means the UTC calendar day.
 *
 * Both trail spans are built from deltas (window.mjs sumSince), so a month
 * rollover inside the window contributes its real volume, and a game or mode
 * the trail never measured stays null rather than reading as a quiet zero.
 */

import { sumSince } from '../window.mjs';
import { parseModeField, modeOrder } from '../modes.mjs';
import { toUsd, toShareUsd } from '../money.mjs';

// In picker order: the rolling windows shortest first, then the calendar
// spans. Ten minutes is four poll intervals at the default 2.5.
export const SPANS = {
  '10m': { label: 'Last 10 min', words: 'in the last 10 minutes', hours: 1 / 6, period: '10 minutes' },
  '1h': { label: 'Last 1h', words: 'in the last hour', hours: 1, period: 'hour' },
  '3h': { label: 'Last 3h', words: 'in the last 3h', hours: 3, period: '3 hours' },
  '6h': { label: 'Last 6h', words: 'in the last 6h', hours: 6, period: '6 hours' },
  '24h': { label: 'Last 24h', words: 'in the last 24h', hours: 24, period: '24 hours' },
  '3d': { label: 'Last 3 days', words: 'in the last 3 days', hours: 72, period: '3 days' },
  today: { label: 'Today', words: 'today' },
  month: { label: 'This month', words: 'this month' },
};

/**
 * The spans a game page offers. Its per-mode trail is read 24 hours deep, so
 * a longer window would silently cover less than its label says.
 */
export const GAME_SPANS = ['24h', 'today', 'month'];

export function spanOf(param, allowed = Object.keys(SPANS)) {
  return allowed.includes(param ?? '') ? param : 'month';
}

/** Where a trail span begins, or null for the month (which the API reports whole). */
export function spanStart(span, now) {
  if (span === 'today') {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  const hours = SPANS[span]?.hours;
  return hours ? now - hours * 3_600_000 : null;
}

/**
 * Roster-shaped rows over a trail span: the same fields the month rows carry,
 * so every chart and conclusion takes either without knowing which it has.
 */
export function gameRowsOver(rows = [], trails = {}, from, money) {
  return rows.map((r) => {
    const trail = trails?.[r.name];
    const count = sumSince(trail, 'count', from);
    const turnover = sumSince(trail, 'turnover', from);
    const profit = sumSince(trail, 'profit', from);
    // The account's booked cut over the span (`studio`, laid on by
    // src/accounting.mjs withStudio), else gross x the game's current rate.
    const studio = sumSince(trail, 'studio', from);
    const profitUsd = studio !== null ? toUsd(studio, money) : toShareUsd(profit, r.shareRate ?? money.profitShare, money);
    return { name: r.name, label: r.label ?? r.name, pending: r.pending, online: r.online ?? null, shareRate: r.shareRate,
      count, turnover, profit, turnoverUsd: toUsd(turnover, money), profitUsd };
  });
}

/**
 * Per-mode rows over a trail span, shaped like the per-mode API response.
 * A mode's cost and deployed RTP are not in the trail, so they are taken from
 * the month response (null for a mode that response no longer lists).
 */
export function modeRowsOver(modeTrail, from, monthRows = []) {
  if (!Array.isArray(modeTrail) || !modeTrail.length) return [];
  const names = new Set();
  for (const s of modeTrail) for (const key of Object.keys(s?.fields ?? {})) {
    const parsed = parseModeField(key);
    if (parsed) names.add(parsed.mode);
  }
  const month = Array.isArray(monthRows) ? monthRows : [];
  const cost = new Map(month.map((r) => [r.mode, r.cost ?? null]));
  // Deployed RTP is the mode's configuration, not a figure of the period, so
  // it carries over from the month response unchanged - which is what lets a
  // trail span still compare realised hold with theoretical.
  const rtp = new Map(month.map((r) => [r.mode, r.rtp ?? null]));
  return modeOrder([...names]).map((mode) => ({
    mode,
    cost: cost.get(mode) ?? null,
    rtp: rtp.get(mode) ?? null,
    count: sumSince(modeTrail, `${mode}:count`, from),
    turnover: sumSince(modeTrail, `${mode}:turnover`, from),
    profit: sumSince(modeTrail, `${mode}:profit`, from),
  }));
}
