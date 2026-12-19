/**
 * The turnover page: what players staked, by day, by game, by hour and by
 * bet mode.
 *
 * Four sources, each at its own resolution, none of them read twice:
 *   - the daily-insights snapshot (sync.mjs): every game's turnover, bets and
 *     players per UTC day for the last 30 days, straight from the studio
 *     endpoint - the day-by-day and game-by-game figures;
 *   - the roster: the month-to-date turnover the Engine dashboard shows;
 *   - the team trail: today so far, every hour of the last 7 days, and the
 *     finer series - the last 48 hours by the hour, the last 12 by the quarter
 *     hour and the last 3 poll by poll;
 *   - the per-mode daily rollup (rollup.mjs): base play against feature buys,
 *     day by day, from the day that rollup started.
 *
 * Null is not zero throughout. A day the sync never fetched is null in every
 * figure; a synced day on which a game took nothing is a measured 0 (the
 * studio endpoint leaves an idle game out of a day it did fetch). A game's
 * days before its first bet in the snapshot are `before` - it was not live,
 * which is not the same as a quiet day.
 */

import { engineDay } from './engine-day.mjs';
import { toUsd } from '../money.mjs';
import { DAY_MS, dateKey } from './sync.mjs';
import { monthKey, monthRange, monthLabel } from './periods.mjs';
import { hourByDay, hourOfDay, movingAverage } from './series.mjs';
import { isFeatureBuy, summedSeries } from './conclusions.mjs';
import { RANGES, periodOf, rangeOf, SLOTS, WEEKDAYS, measured, sum, weekdayOf, dayOf, datesEnding, daysOf, weekOnWeek,
  average7, gameSeries, todayFigures, weekdaysOf } from './days.mjs';

export { RANGES, rangeOf, SLOTS, WEEKDAYS, weekdayOf, dayOf, datesEnding };
const HOUR_MS = 3_600_000;
const QUARTER_MS = 15 * 60_000;
const POLL_MS = 150_000;

/**
 * How far back each fine series looks. Each draws 48 to 72 bars: enough to
 * see a shape, few enough that one bar is still one hour, quarter or poll.
 */
export const RECENT = { hourly: 48, quarter: 12, polls: 3 };

/**
 * Everything the turnover page draws.
 *
 * @param {{ snapshot: object, now: number, money: object, days?: number, rows?: object[],
 *   teamTrail?: object[], history?: object[], modeDays?: object, modeRows?: object }} input
 *   rows are the roster rows (month-to-date); teamTrail reaches back to just
 *   before yesterday's 00:00Z; history is the team trail's last 7 days;
 *   slotMs is the collector's poll interval.
 */
export function turnoverModel({ snapshot = {}, now, money, days = 30, rows = [], teamTrail = [], history = [], modeDays = {}, modeRows = {}, slotMs = POLL_MS }) {
  // Every day the snapshot can hold, so a window's first days still get a
  // full 7-day average and the week-on-week figures never depend on range.
  const report = engineDay(snapshot, now, money);
  const { today, range, key, all, window } = daysOf({ snapshot, now, money, days });

  // The 7-day average of complete days: today is still filling, and a
  // partial day in the mean would bend the line down every morning. Today
  // itself has no point - its week is not complete - so the line ends on
  // yesterday, at the same figure as the page's 7-day pace.
  const avg7 = average7(all, (d) => d.turnover);
  const daily = window.map((d, i) => ({
    date: d.date, weekday: weekdayOf(d.date), measured: d.measured, current: d.current, fetchedAt: d.fetchedAt,
    turnover: d.turnover, bets: d.bets, players: d.players,
    avgBet: d.measured && d.bets > 0 ? d.turnover / d.bets : null,
    avg7: avg7[all.length - range + i],
  }));

  const games = gamesOf(all, window);
  const measuredDays = window.filter((d) => d.measured);
  const total = measuredDays.length ? sum(measuredDays.map((d) => d.turnover)) : null;
  const bets = measuredDays.length ? sum(measuredDays.map((d) => d.bets)) : null;
  const players = measuredDays.length ? sum(measuredDays.map((d) => d.players)) : null;
  const best = measuredDays.length ? measuredDays.reduce((a, b) => (b.turnover > a.turnover ? b : a)) : null;
  const pace = weekOnWeek(all, (d) => d.turnover);
  const month = monthCurve({ all, rows, now, pace: pace.value });
  const hours = hoursOf(history, now, money);

  return {
    today, now, range, rangeKey: key, daily, games,
    kpis: {
      today: report?.metric('turnoverUsd') ?? todayFigures(teamTrail, 'turnover', now, (raw) => toUsd(raw, money)),
      month,
      window: { total, days: measuredDays.length, of: range },
      pace,
      best: best && best.turnover > 0 ? { date: best.date, value: best.turnover, current: best.current } : null,
      avgBet: total !== null && bets > 0 ? total / bets : null,
      perPlayer: total !== null && players > 0 ? total / players : null,
      bets,
    },
    month,
    weekdays: weekdaysOf(daily, (d) => d.turnover),
    concentration: concentrationOf(games),
    ranks: ranksOf(window, games),
    hours,
    recent: recentOf({ trail: history?.length ? history : teamTrail, now, money, slotMs, profile: hours.profile }),
    modes: modesOf(window, modeDays, modeRows, money),
    stale: daily.some((d) => d.current && d.measured && d.fetchedAt !== null && now - d.fetchedAt > 30 * 60_000),
  };
}

/**
 * Every game with turnover in the window, biggest first (days.mjs
 * gameSeries: `daily` is null on a day the sync missed, 0 on a synced day the
 * game took nothing; `before` marks the days before its first bet), with its
 * share, bets, players and best day over the window.
 */
function gamesOf(all, window) {
  const games = gameSeries(all, window, (g) => g.turnover);
  const grand = sum(games.map((g) => g.total));
  return games.sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name))).map((g) => {
    const { bets, players } = g.sums;
    const at = g.daily.reduce((best, v, i) => (v !== null && v > (best === -1 ? 0 : g.daily[best]) ? i : best), -1);
    return { ...g, share: grand > 0 ? g.total / grand : null, bets, players,
      avgBet: bets > 0 ? g.total / bets : null, perPlayer: players > 0 ? g.total / players : null,
      best: at >= 0 ? { date: window[at].date, value: g.daily[at] } : null };
  });
}

/** The roster's month-to-date turnover, the figure the Engine dashboard shows; null when no game measured it. */
function rosterMonth(rows) {
  const got = (Array.isArray(rows) ? rows : []).map((r) => r?.turnoverUsd).filter(measured).map(Number);
  return got.length ? sum(got) : null;
}

/**
 * This month so far and where it is heading: the roster's month-to-date
 * turnover (the snapshot's own sum of the month when the roster has none),
 * and that plus the last 7 complete days' daily average for every day left.
 */
function monthFigures({ all, rows, now, pace }) {
  const key = monthKey(now);
  const { to } = monthRange(key);
  const inMonth = all.filter((d) => d.date.startsWith(key));
  const synced = inMonth.filter((d) => d.measured);
  const roster = rosterMonth(rows);
  const value = roster ?? (synced.length ? sum(synced.map((d) => d.turnover)) : null);
  const left = Math.max(0, (to - now) / DAY_MS);
  return { key, label: monthLabel(key), value, source: roster !== null ? 'roster' : 'daily sync',
    projected: value !== null && pace !== null ? value + pace * left : null, daysLeft: left };
}

/**
 * The month's running turnover, one point per day at the end of that day
 * (today's point is so far, and equals the month figure), and a projection
 * from today to the month's last day at the 7-day pace. A day the sync missed
 * breaks the line; its turnover reaches the total at today's point, which is
 * the roster's own month-to-date.
 */
function monthCurve({ all, rows, now, pace }) {
  const figures = monthFigures({ all, rows, now, pace });
  const { from, to } = monthRange(figures.key);
  const n = Math.round((to - from) / DAY_MS);
  const dates = Array.from({ length: n }, (_, i) => dateKey(from + i * DAY_MS));
  const byDate = new Map(all.map((d) => [d.date, d]));
  const todayAt = Math.floor((now - from) / DAY_MS);
  let sofar = 0;
  const actual = dates.map((date, i) => {
    if (i > todayAt) return null;
    if (i === todayAt) return figures.value;
    const d = byDate.get(date);
    if (!d?.measured) return null;
    sofar += d.turnover;
    return sofar;
  });
  const startsAt = figures.value;
  const leftToday = Math.max(0, (from + (todayAt + 1) * DAY_MS - now) / DAY_MS);
  const projection = dates.map((_, i) => (i < todayAt || startsAt === null || pace === null ? null
    : i === todayAt ? startsAt : startsAt + pace * (leftToday + (i - todayAt))));
  return { ...figures, dates, labels: dates.map((d) => String(Number(d.slice(8)))), actual, projection, pace, today: todayAt };
}

/**
 * How much of the window's turnover the biggest games take: the leader's
 * share, the top three's, and the effective number of games - 1 / sum of
 * squared shares, the number of equal games that would be as concentrated.
 */
function concentrationOf(games) {
  const shares = games.map((g) => g.share).filter(measured);
  if (!shares.length) return null;
  return { leader: games[0], top3: sum(shares.slice(0, 3)), effective: 1 / sum(shares.map((s) => s * s)), games: games.length };
}

/**
 * Each day's turnover rank for the games that won a colour: 1 is the day's
 * biggest, among every game that took a bet that day. Null on a day the sync
 * missed or the game took nothing.
 */
function ranksOf(window, games) {
  const shown = games.filter((g) => g.slot !== null);
  const perDay = window.map((d) => {
    if (!d.measured) return new Map();
    const order = [...d.games.entries()].filter(([, g]) => g.turnover > 0)
      .sort((a, b) => b[1].turnover - a[1].turnover || String(a[1].name).localeCompare(String(b[1].name)));
    return new Map(order.map(([slug], i) => [slug, i + 1]));
  });
  const series = shown.map((g) => ({ slug: g.slug, name: g.name, slot: g.slot, ranks: perDay.map((m) => m.get(g.slug) ?? null) }));
  const maxRank = Math.max(1, ...series.flatMap((s) => s.ranks.filter(measured)));
  return { series, maxRank };
}

/**
 * Turnover in every hour of the last 7 UTC days, and the hour-of-day profile
 * averaged over them, off the team trail (dollars). An hour the collector
 * missed is null; the hour now falls in is still filling.
 */
function hoursOf(trail, now, money) {
  const grid = hourByDay(trail ?? [], 'turnover', { now, days: 7 });
  const cells = grid.cells.map((c) => ({ ...c, value: c.value === null ? null : toUsd(c.value, money) }));
  const closed = cells.filter((c) => !c.inProgress && c.value !== null);
  const peak = closed.length ? closed.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const profile = hourOfDay(trail ?? [], 'turnover', { now, days: 7 }).rows.map((r) => ({ hour: r.hour, value: r.value === null ? null : toUsd(r.value, money) }));
  const got = profile.filter((r) => r.value !== null);
  return {
    dates: grid.dates, cells, peak: peak ? { date: grid.dates[peak.day], hour: peak.hour, value: peak.value } : null,
    measured: closed.length, of: cells.filter((c) => !c.inProgress).length,
    profile, busiest: got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null,
    quietest: got.length ? got.reduce((a, b) => (b.value < a.value ? b : a)) : null,
    current: bucketHour(now),
  };
}
const bucketHour = (now) => Math.floor(now / HOUR_MS) * HOUR_MS;

/**
 * One fine series off the team trail: turnover (dollars) in each `sizeMs`
 * bucket over the last `hours`, oldest first. A bucket the collector missed
 * is null, never 0; the bucket now falls in is `current`, still filling, and
 * is dropped while nothing has arrived in it. A step that spans more than
 * `maxGapMs` is an outage's catch-up and is left out (summedSeries).
 */
function fineSeries(trail, { now, money, sizeMs, hours, maxGapMs }) {
  const count = Math.max(1, Math.round((hours * HOUR_MS) / sizeMs));
  const current = Math.floor(now / sizeMs) * sizeMs;
  const points = summedSeries([trail ?? []], 'turnover', { now, sizeMs, count, maxGapMs })
    .map((s) => ({ from: s.from, to: s.from + sizeMs, value: s.value === null ? null : toUsd(s.value, money), current: s.from === current }));
  if (points.at(-1)?.current && points.at(-1).value === null) points.pop();
  return points;
}

/** A fine series with its line and its headline figures: the latest closed bucket, the peak, and how much was measured. */
function fineFigures(points, line, extra = {}) {
  const closed = points.filter((p) => !p.current);
  const got = closed.filter((p) => p.value !== null);
  const seen = points.filter((p) => p.value !== null);
  return { points, line, latest: got.at(-1) ?? null, peak: got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null,
    total: seen.length ? sum(seen.map((p) => p.value)) : null, measured: got.length, of: closed.length, ...extra };
}

/**
 * The fine series: turnover by the hour over the last 48 hours, by the
 * quarter hour over the last 12, and poll by poll over the last 3.
 *
 * Each has one line on its own axis, the same measure. The hours' is what
 * that UTC hour usually takes (the 7-day hour-of-day mean); the finer two
 * have no such profile, so theirs is a trailing mean of the closed buckets -
 * the last hour's quarters, the last half hour's polls.
 *
 * The quarter hours are left out (null) when the collector polls too slowly
 * for a quarter to hold at least two polls.
 */
function recentOf({ trail, now, money, slotMs, profile }) {
  const closedValues = (points) => points.map((p) => (p.current ? null : p.value));
  const hourly = fineSeries(trail, { now, money, sizeMs: HOUR_MS, hours: RECENT.hourly, maxGapMs: 20 * 60_000 });
  const quarter = slotMs * 2 <= QUARTER_MS ? fineSeries(trail, { now, money, sizeMs: QUARTER_MS, hours: RECENT.quarter, maxGapMs: slotMs * 2.5 }) : null;
  const polls = fineSeries(trail, { now, money, sizeMs: slotMs, hours: RECENT.polls, maxGapMs: slotMs * 1.5 });
  const per = Math.max(2, Math.round((30 * 60_000) / slotMs));
  return {
    hourly: fineFigures(hourly, hourly.map((p) => profile[new Date(p.from).getUTCHours()]?.value ?? null), { hours: RECENT.hourly }),
    quarter: quarter && fineFigures(quarter, movingAverage(closedValues(quarter), 4, 2), { hours: RECENT.quarter }),
    polls: fineFigures(polls, movingAverage(closedValues(polls), per, Math.ceil(per / 3)), { hours: RECENT.polls, slotMs, window: per }),
  };
}

/**
 * Base play against feature buys per complete window day, from the per-mode
 * rollup (raw units in, dollars out). A mode is a buy by isFeatureBuy, on the
 * cost the per-game endpoint reports for it now; a mode that endpoint no
 * longer lists has no cost to go by and is `unclassified`, never guessed.
 * Only the days the rollup holds are listed - it runs forward from the day it
 * started, and a day before that is not a day of nothing.
 */
function modesOf(window, modeDays, modeRows, money) {
  const costs = new Map();
  for (const [slug, list] of Object.entries(modeRows ?? {})) {
    for (const r of Array.isArray(list) ? list : []) costs.set(`${slug}\u0000${r?.mode}`, r);
  }
  const rows = [];
  for (const d of window) {
    if (d.current) continue;
    let base = 0, buys = 0, unclassified = 0, seen = false;
    for (const [slug, dates] of Object.entries(modeDays ?? {})) {
      for (const [mode, fields] of Object.entries(dates?.[d.date] ?? {})) {
        const usd = toUsd(fields?.turnover, money);
        if (usd === null) continue;
        seen = true;
        const row = costs.get(`${slug}\u0000${mode}`);
        if (!row || !measured(row.cost)) unclassified += usd;
        else if (isFeatureBuy(row)) buys += usd;
        else base += usd;
      }
    }
    if (seen) rows.push({ date: d.date, base, buys, unclassified });
  }
  const totals = { base: sum(rows.map((r) => r.base)), buys: sum(rows.map((r) => r.buys)), unclassified: sum(rows.map((r) => r.unclassified)) };
  const all = totals.base + totals.buys + totals.unclassified;
  return { rows, totals, buyShare: all > 0 ? totals.buys / all : null };
}

/**
 * The window as flat rows - one per game per synced day - for the table view
 * and the CSV. A day the sync missed has no rows; a game that took nothing on
 * a synced day is absent too, as it is from the studio endpoint.
 */
export function turnoverRows({ snapshot = {}, now, money, days = 30 }) {
  const today = dateKey(now);
  const out = [];
  for (const date of datesEnding(today, periodOf(days, { now, trackingStart: snapshot.trackingStart }).days)) {
    const d = dayOf(snapshot, date, money, today);
    for (const [slug, g] of [...d.games.entries()].sort((a, b) => b[1].turnover - a[1].turnover)) {
      out.push({ date, slug, name: g.name, turnover: g.turnover, bets: g.bets, players: g.players, current: d.current });
    }
  }
  return out;
}
