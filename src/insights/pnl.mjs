/**
 * The Profit / Loss page: the studio's share of what the house won, and how
 * far that sits from what the games' own edge says it should be.
 *
 * Studio P/L is the studio's share of the gross house win, at each game's own
 * rate (10%, or 5% for a split game - see money.mjs). Expected P/L, everywhere
 * on this page, is the same share of turnover x edge: what the studio would
 * have made had every game paid out exactly its RTP. Luck is the difference.
 * Engine's own "Expected" column is three quarters of it (7.5% or 3.75%).
 *
 * Days, games and colours come from days.mjs, with its null-is-not-zero
 * rules; today and the hours come off the team trail.
 */

import { engineDay } from './engine-day.mjs';
import { toUsd } from '../money.mjs';
import { teamStudioTrail } from '../studio.mjs';
import { DAY_MS } from './sync.mjs';
import { monthKey, monthRange, monthLabel } from './periods.mjs';
import { hourByDay, hourOfDay } from './series.mjs';
import { running, utcMidnight } from './today.mjs';
import { daysOf, average7, gameSeries, todayFigures, weekdaysOf, weekdayOf, weekOnWeek, sum, measured } from './days.mjs';

const share = (money) => money?.profitShare ?? 0.1;

/** Consecutive complete days on the same side of zero, newest first: `{ sign, days }`, or null. */
export function streakOf(values) {
  let sign = null, days = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v === null || v === undefined) break;
    const s = v > 0 ? 1 : v < 0 ? -1 : 0;
    if (s === 0) break;
    if (sign === null) sign = s;
    if (s !== sign) break;
    days++;
  }
  return sign === null ? null : { sign, days };
}

/**
 * Daily P/L into bins for a histogram: `count` equal-width bins spanning the
 * largest loss to the largest gain, zero always on a bin edge so no bin mixes
 * gains with losses.
 */
export function histogram(values, count = 12) {
  const got = values.filter(measured).map(Number);
  if (!got.length) return [];
  const lo = Math.min(0, ...got), hi = Math.max(0, ...got);
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const width = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((w) => w >= raw) ?? raw;
  const start = Math.floor(lo / width) * width, end = Math.ceil(hi / width) * width || width;
  const bins = [];
  for (let from = start; from < end - width / 1e6; from += width) bins.push({ from, to: from + width, count: 0 });
  for (const v of got) {
    const i = Math.min(bins.length - 1, Math.max(0, Math.floor((v - start) / width)));
    bins[i].count++;
  }
  return bins;
}

/**
 * Everything the Profit / Loss page draws.
 *
 * @param {{ snapshot: object, now: number, money: object, days?: number, rows?: object[],
 *   teamTrail?: object[], history?: object[] }} input
 *   rows are the roster rows (month-to-date); teamTrail reaches back to just
 *   before yesterday's 00:00Z; history is the team trail's last 7 days.
 */
export function pnlModel({ snapshot = {}, now, money, days = 30, rows = [], teamTrail = [], history = [] }) {
  const studioTeam = teamStudioTrail(teamTrail, money);
  const report = engineDay(snapshot, now, money);
  const { today, range, key, all, window } = daysOf({ snapshot, now, money, days });
  const avg7 = average7(all, (d) => d.profit);
  let run = 0, runExp = 0, peak = 0, runGross = 0, runTurnover = 0, runExpGross = 0;
  const daily = window.map((d, i) => {
    const expected = d.measured ? d.expectedStudio : null;
    if (d.measured) {
      run += d.profit; runExp += expected; peak = Math.max(peak, run);
      runGross += d.gross; runTurnover += d.turnover; runExpGross += d.expected;
    }
    return {
      date: d.date, weekday: weekdayOf(d.date), measured: d.measured, current: d.current, fetchedAt: d.fetchedAt,
      profit: d.profit, gross: d.gross, turnover: d.turnover, bets: d.bets, expected,
      luck: d.measured ? d.profit - expected : null,
      margin: d.measured && d.turnover > 0 ? d.gross / d.turnover : null,
      edge: d.measured && d.turnover > 0 ? d.expected / d.turnover : null,
      avg7: avg7[all.length - range + i],
      running: d.measured ? run : null, expectedRunning: d.measured ? runExp : null,
      drawdown: d.measured ? run - peak : null,
      // The margin over the window so far: one day's margin swings with a
      // single win, the running one settles towards the edge as play grows.
      runningMargin: d.measured && runTurnover > 0 ? runGross / runTurnover : null,
      runningEdge: d.measured && runTurnover > 0 ? runExpGross / runTurnover : null,
    };
  });

  const games = gameSeries(all, window, (g) => g.profit).map((g) => {
    const { gross, turnover, expected, expectedStudio: exp, bets } = g.sums;
    const played = g.daily.map((v, i) => (v !== null && (g.detail[i]?.turnover ?? 0) > 0 ? v : null));
    const at = (pick) => played.reduce((best, v, i) => (v !== null && (best === -1 || pick(v, played[best])) ? i : best), -1);
    const b = at((v, x) => v > x), w = at((v, x) => v < x);
    return { ...g, gross, turnover, bets, expected: exp, luck: g.total - exp,
      margin: turnover > 0 ? gross / turnover : null, edge: turnover > 0 ? expected / turnover : null,
      up: played.filter((v) => v !== null && v > 0).length, down: played.filter((v) => v !== null && v < 0).length,
      best: b >= 0 ? { date: window[b].date, value: played[b] } : null, worst: w >= 0 ? { date: window[w].date, value: played[w] } : null };
  }).sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));

  const synced = daily.filter((d) => d.measured);
  const total = synced.length ? sum(synced.map((d) => d.profit)) : null;
  const expected = synced.length ? sum(synced.map((d) => d.expected)) : null;
  const turnover = synced.length ? sum(synced.map((d) => d.turnover)) : null;
  const gross = synced.length ? sum(synced.map((d) => d.gross)) : null;
  const complete = synced.filter((d) => !d.current);
  const best = synced.length ? synced.reduce((a, b) => (b.profit > a.profit ? b : a)) : null;
  const worst = synced.length ? synced.reduce((a, b) => (b.profit < a.profit ? b : a)) : null;

  return {
    today, now, range, rangeKey: key, daily, games,
    kpis: {
      today: report?.metric('profitUsd') ?? todayFigures(studioTeam, 'studio', now, (raw) => toUsd(raw, money)),
      month: monthFigures({ rows, money, all, now }),
      window: { total, expected, luck: total !== null ? total - expected : null, days: synced.length, of: range,
        up: complete.filter((d) => d.profit > 0).length, down: complete.filter((d) => d.profit < 0).length, complete: complete.length,
        margin: turnover > 0 ? gross / turnover : null, edge: turnover > 0 ? runExpGross / turnover : null, turnover },
      pace: weekOnWeek(all, (d) => d.profit),
      best: best ? { date: best.date, value: best.profit, current: best.current } : null,
      worst: worst ? { date: worst.date, value: worst.profit, current: worst.current } : null,
      streak: streakOf(complete.map((d) => d.profit)),
      drawdown: synced.length ? Math.min(0, ...synced.map((d) => d.drawdown)) : null,
    },
    weekdays: weekdaysOf(daily, (d) => d.profit),
    histogram: histogram(complete.map((d) => d.profit)),
    hours: hoursOf(teamStudioTrail(history, money), now, money),
    curve: report?.curves('profitUsd') ?? curveOf(studioTeam, now, money),
    stale: daily.some((d) => d.current && d.measured && d.fetchedAt !== null && now - d.fetchedAt > 30 * 60_000),
  };
}

/**
 * The month so far: the roster's studio P/L (the Engine dashboard's figure)
 * and its expected P/L at the same share - Engine's expected share is 75% of
 * the studio's on every rate, so it is scaled back up. Falls back
 * to the snapshot's own sums when the roster has nothing.
 */
function monthFigures({ rows, money, all, now }) {
  const key = monthKey(now);
  const got = (Array.isArray(rows) ? rows : []).filter((r) => measured(r?.profitUsd));
  const k = share(money), ek = money?.expectedShare ?? 0.075;
  if (got.length) {
    const exp = got.filter((r) => measured(r.expectedUsd));
    const expected = exp.length ? (sum(exp.map((r) => Number(r.expectedUsd))) / ek) * k : null;
    const value = sum(got.map((r) => Number(r.profitUsd)));
    return { key, label: monthLabel(key), value, expected, luck: expected === null ? null : value - expected, source: 'roster' };
  }
  const synced = all.filter((d) => d.measured && d.date.startsWith(key));
  if (!synced.length) return { key, label: monthLabel(key), value: null, expected: null, luck: null, source: null };
  const value = sum(synced.map((d) => d.profit)), expected = sum(synced.map((d) => d.expectedStudio));
  return { key, label: monthLabel(key), value, expected, luck: value - expected, source: 'daily sync' };
}

/**
 * Studio P/L in every hour of the last 7 UTC days and the hour-of-day
 * profile, off the team trail, in the studio's share. Missed hours are null.
 */
function hoursOf(trail, now, money) {
  const conv = (raw) => toUsd(raw, money);
  const grid = hourByDay(trail ?? [], 'studio', { now, days: 7 });
  const cells = grid.cells.map((c) => ({ ...c, value: conv(c.value) }));
  const closed = cells.filter((c) => !c.inProgress && c.value !== null);
  const best = closed.length ? closed.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const worst = closed.length ? closed.reduce((a, b) => (b.value < a.value ? b : a)) : null;
  const profile = hourOfDay(trail ?? [], 'studio', { now, days: 7 }).rows.map((r) => ({ hour: r.hour, value: conv(r.value) }));
  return { dates: grid.dates, cells, measured: closed.length, of: cells.filter((c) => !c.inProgress).length,
    best: best ? { date: grid.dates[best.day], hour: best.hour, value: best.value } : null,
    worst: worst ? { date: grid.dates[worst.day], hour: worst.hour, value: worst.value } : null, profile };
}

/** Today's running studio P/L since 00:00Z, and yesterday's whole day laid on today's clock. */
function curveOf(trail, now, money) {
  const from = utcMidnight(now);
  const conv = (points) => points.map((p) => ({ ts: p.ts, value: toUsd(p.value, money) }));
  const t = running(trail, 'studio', { from, to: now });
  const y = running(trail, 'studio', { from: from - DAY_MS, to: from });
  return { from, today: conv(t.points), yesterday: y.partial === null ? conv(y.points).map((p) => ({ ts: p.ts + DAY_MS, value: p.value })) : [], partial: t.partial };
}

/** One row per game per synced day of the range, for the CSV. */
export function pnlRows({ snapshot = {}, now, money, days = 30 }) {
  const { window } = daysOf({ snapshot, now, money, days });
  const out = [];
  for (const d of window) {
    for (const [slug, g] of [...d.games.entries()].sort((a, b) => b[1].profit - a[1].profit)) {
      out.push({ date: d.date, slug, name: g.name, profit: g.profit, gross: g.gross, expected: g.expectedStudio,
        turnover: g.turnover, current: d.current });
    }
  }
  return out;
}

