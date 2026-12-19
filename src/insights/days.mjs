/**
 * The daily-sync snapshot as days and games, shared by the Turnover, Profit /
 * Loss and Traffic pages.
 *
 * One UTC day per record, every game's figures in dollars (or counts), and
 * the rules all three pages keep:
 *   - a day the sync never stored is `measured: false`, and every figure on
 *     it is null - an outage is not a quiet day;
 *   - a synced day on which a game took nothing is a measured zero for that
 *     game (the studio endpoint leaves an idle game out of a day it fetched);
 *   - a game's days before its first bet in the snapshot are `before` - it was
 *     not live, which is neither of the above.
 *
 * Money: `gross` is the house's gross win (the endpoint's `profit` is GGR),
 * `profit` is the studio's share of it (the day's reported `revenueShare`,
 * else the game's rate), `expected`
 * is the gross expected win, turnover x edge (`expectedProfit`, no share
 * applied), and `expectedStudio` is the studio's share of that. Engine's
 * `turnoverShare` is 75% of it, so it is scaled back up. That holds even on a
 * day the rate changed.
 *
 * Colour: a game's rank for colour is its place by turnover over the whole
 * history the snapshot holds, whatever page or range is showing, so a game wears the same colour
 * on every page and a range change never repaints it.
 */

import { toUsd, studioUsd, shareFor, rateShare, DEFAULT_MONEY } from '../money.mjs';
import { DAY_MS, HISTORY_DAYS, dateKey } from './sync.mjs';
import { running, utcMidnight } from './today.mjs';

/** The ranges the pages offer, in days: 7, 14, 30, 60, 90 and six months (180). HISTORY_DAYS is the most the snapshot keeps. */
export const RANGES = [7, 14, 30, 60, 90, HISTORY_DAYS];
export const rangeOf = (param) => (RANGES.includes(Number(param)) ? Number(param) : 30);
/** The picker's options, in order: the fixed day counts, then month to date, year to date, then everything synced. */
export const PICKER = [...RANGES, 'mtd', 'ytd', 'all'];
const spanDays = (from, to) => Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1);

/**
 * A page's window, from its `days` parameter: a fixed day count (as rangeOf),
 * `mtd` (the 1st of this month UTC to today), `ytd` (1 January UTC to today) or `all` (tracking start to today). `key` is
 * what the picker highlights; `days` is how many UTC days the window spans.
 */
export function periodOf(param, { now, trackingStart } = {}) {
  const today = dateKey(now);
  if (param === 'mtd') return { key: 'mtd', days: spanDays(`${today.slice(0, 7)}-01`, today) };
  if (param === 'ytd') return { key: 'ytd', days: spanDays(`${today.slice(0, 4)}-01-01`, today) };
  if (param === 'all') return { key: 'all', days: spanDays(trackingStart && trackingStart <= today ? trackingStart : today, today) };
  const days = rangeOf(param);
  return { key: days, days };
}
/** Games that get one of the seven main colours; the tail palette takes the rest. */
export const SLOTS = 7;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// A mean over fewer measured days than this is not called an average.
export const MIN_DAYS = 3;

export const measured = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
export const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);
const change = (now, before) => (now !== null && before !== null && before > 0 ? (now - before) / before : null);
/** Monday 0 to Sunday 6. */
export const weekdayOf = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** A game's figures on a synced day it took nothing. */
export const IDLE = Object.freeze({ turnover: 0, bets: 0, players: 0, gross: 0, profit: 0, expected: 0, expectedStudio: 0 });
const FIELDS = ['turnover', 'bets', 'players', 'gross', 'profit', 'expected', 'expectedStudio'];

/**
 * One UTC day of the snapshot: studio totals and each game's figures.
 * `measured` is false for a day the sync never stored.
 */
export function dayOf(snapshot, date, money, today = null) {
  const record = snapshot?.days?.[date];
  const games = new Map();
  const base = { date, current: date === today, games };
  if (!record) return { ...base, measured: false, fetchedAt: null, ...Object.fromEntries(FIELDS.map((f) => [f, null])) };
  for (const row of Array.isArray(record.rows) ? record.rows : []) {
    const stats = row?.stats ?? {};
    if (!row?.slug || !measured(stats.turnover)) continue;
    const gross = toUsd(stats.profit, money);
    const share = rateShare(stats.rate) ?? shareFor(money, row.slug);
    const expected = toUsd(stats.expectedProfit, money);
    const scale = (money?.profitShare ?? DEFAULT_MONEY.profitShare) / (money?.expectedShare ?? DEFAULT_MONEY.expectedShare);
    const expectedStudio = measured(stats.turnoverShare) ? toUsd(stats.turnoverShare, money) * scale
      : expected === null ? null : expected * share;
    games.set(String(row.slug), { name: String(row.name ?? row.slug), turnover: toUsd(stats.turnover, money),
      bets: measured(stats.count) ? Number(stats.count) : null, players: measured(stats.unique) ? Number(stats.unique) : null,
      gross, profit: studioUsd(stats, money, share), expected, expectedStudio });
  }
  const list = [...games.values()];
  const counted = (key) => sum(list.filter((g) => g[key] !== null).map((g) => g[key]));
  return { ...base, measured: true, fetchedAt: record.fetchedAt ?? null, ...Object.fromEntries(FIELDS.map((f) => [f, counted(f)])) };
}

/** The last `n` UTC dates ending at `today`, oldest first. */
export function datesEnding(today, n) {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => dateKey(end - (n - 1 - i) * DAY_MS));
}

/**
 * Every day the window could need (at least HISTORY_DAYS, or back to tracking
 * start for `all`), and the last `range` of them. `key` is the picker's option.
 */
export function daysOf({ snapshot = {}, now, money, days = 30 }) {
  const today = dateKey(now);
  const period = periodOf(days, { now, trackingStart: snapshot.trackingStart });
  const range = period.days;
  const all = datesEnding(today, Math.max(HISTORY_DAYS, range)).map((date) => dayOf(snapshot, date, money, today));
  return { today, range, key: period.key, all, window: all.slice(-range) };
}

/**
 * The last 7 complete, measured days against the 7 before them - today is
 * still filling and would drag the latest week down. `pick` reads one day's
 * figure; a mean needs MIN_DAYS days behind it, or it is null. `change` is
 * relative, so it is only given when the week before was positive.
 */
export function weekOnWeek(days, pick) {
  const complete = days.filter((d) => d.measured && !d.current);
  const last = complete.slice(-7), prior = complete.slice(-14, -7);
  const avg = (xs) => (xs.length >= MIN_DAYS ? mean(xs.map(pick)) : null);
  const now = avg(last), before = avg(prior);
  return { value: now, prior: before, change: change(now, before), days: last.length };
}

/**
 * The trailing mean of complete days to each day, needing MIN_DAYS of the 7.
 * Today has no point: its week is not complete.
 */
export function average7(all, pick) {
  return all.map((day, i) => {
    if (day.current) return null;
    const got = all.slice(Math.max(0, i - 6), i + 1).filter((d) => d.measured && !d.current).map(pick);
    return got.length >= MIN_DAYS ? mean(got) : null;
  });
}

/** Each game's colour rank: its place by turnover over all the history the snapshot holds, biggest first, ties by name. */
export function colourRanks(all) {
  const names = new Map(), totals = new Map();
  for (const d of all) for (const [slug, g] of d.games) {
    names.set(slug, g.name);
    if (g.turnover > 0) totals.set(slug, (totals.get(slug) ?? 0) + g.turnover);
  }
  const order = [...totals.entries()].sort((a, b) => b[1] - a[1] || String(names.get(a[0])).localeCompare(String(names.get(b[0]))));
  return new Map(order.map(([slug], i) => [slug, i]));
}

/**
 * Every game that took a bet in the window, with one figure (`pick`) day by
 * day, in colour-rank order - pages sort it for themselves.
 *
 * `daily` is the figure on each window day: a measured 0 on a synced day the
 * game took nothing, null on a day the sync missed. `detail` is that day's
 * whole record. `before` is the index of the first window day on or after the
 * game's first bet in the whole snapshot. `total` sums `pick` over the synced
 * window days.
 */
export function gameSeries(all, window, pick) {
  const names = new Map();
  for (const d of all) for (const [slug, g] of d.games) names.set(slug, g.name);
  const ranks = colourRanks(all);
  const played = new Set();
  for (const d of window) for (const [slug, g] of d.games) if (g.turnover > 0) played.add(slug);
  const inWindow = window.filter((d) => d.measured);
  return [...played].sort((a, b) => (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity)).map((slug) => {
    const rank = ranks.get(slug) ?? null;
    const firstBet = all.find((d) => (d.games.get(slug)?.turnover ?? 0) > 0)?.date ?? null;
    const on = (d) => pick(d.games.get(slug) ?? IDLE);
    const sumOf = (f) => sum(inWindow.map((d) => (d.games.get(slug) ?? IDLE)[f] ?? 0));
    return {
      slug, name: names.get(slug), rank, slot: rank !== null && rank < SLOTS ? rank : null,
      total: sum(inWindow.map(on)), firstBet, before: window.findIndex((d) => firstBet !== null && d.date >= firstBet),
      daily: window.map((d) => (d.measured ? on(d) : null)),
      detail: window.map((d) => (d.measured ? d.games.get(slug) ?? IDLE : null)),
      week: weekOnWeek(all.filter((d) => firstBet !== null && d.date >= firstBet), on),
      sums: Object.fromEntries(FIELDS.map((f) => [f, sumOf(f)])),
    };
  });
}

/**
 * One cumulative field today since 00:00Z off the team trail, converted by
 * `convert`, and the same elapsed slice of yesterday for comparison - only
 * when the trail reaches yesterday's midnight, or the slice would be short.
 */
export function todayFigures(trail, field, now, convert) {
  const from = utcMidnight(now);
  const t = running(trail, field, { from, to: now });
  const y = running(trail, field, { from: from - DAY_MS, to: now - DAY_MS });
  return { value: convert(t.total), yesterday: y.partial === null ? convert(y.total) : null, partial: t.partial,
    points: t.points.map((p) => ({ ts: p.ts, value: p.value === null ? null : convert(p.value) })) };
}

/** Mean of `pick` on each weekday over the complete, measured days, and how many days each mean stands on. */
export function weekdaysOf(daily, pick) {
  return WEEKDAYS.map((name, i) => {
    const got = daily.filter((d) => d.weekday === i && d.measured && !d.current).map(pick);
    return { weekday: i, name, value: got.length ? mean(got) : null, n: got.length };
  });
}
