/**
 * The Traffic page: how many people are playing and how much they play -
 * players online, bets and daily players - regardless of what they stake.
 *
 * Two kinds of figure, never mixed:
 *   - levels read at each poll: players online, studio-wide off the online
 *     trail and per game off each game's trail. An hour is the MEAN of the
 *     readings in it (and its peak); an hour with none is null.
 *   - counts: bets, per day from the daily sync and per hour off the team
 *     trail's cumulative count; daily players per game from the sync (summed
 *     across games, so one person on two games counts twice - player-days).
 *
 * Days, games and colours come from days.mjs, with its null-is-not-zero rules.
 */

import { engineDay } from './engine-day.mjs';
import { DAY_MS } from './sync.mjs';
import { bucketStart } from '../buckets.mjs';
import { hourByDay, hourOfDay, onlineSlots, thinMax } from './series.mjs';
import { onlineDay, running, utcMidnight } from './today.mjs';
import { buildInsights } from './model.mjs';
import { daysOf, average7, gameSeries, todayFigures, weekdaysOf, weekdayOf, weekOnWeek, sum, mean, measured } from './days.mjs';

const HOUR_MS = 3_600_000;
const NEAR_MS = 15 * 60_000;
const FIELD = 'onlinePlayers';

/** The reading nearest `ts` within 15 minutes, or null. */
function readingNear(samples, ts) {
  let best = null;
  for (const s of Array.isArray(samples) ? samples : []) {
    const at = Number(s?.ts), v = s?.fields?.[FIELD];
    if (!measured(at) || !measured(v) || Math.abs(at - ts) > NEAR_MS) continue;
    if (!best || Math.abs(at - ts) < Math.abs(best.ts - ts)) best = { ts: at, value: Number(v) };
  }
  return best;
}

/**
 * Players online in every clock hour of the last `days` UTC days: the mean
 * and the peak of the readings in it, null where there were none. Hours later
 * today get no cell; the hour now falls in is `inProgress`.
 */
export function onlineHours(samples, { now, days = 7 }) {
  const from = bucketStart(now, DAY_MS) - (days - 1) * DAY_MS;
  const current = bucketStart(now, HOUR_MS);
  const acc = new Map();
  for (const s of Array.isArray(samples) ? samples : []) {
    const ts = Number(s?.ts), v = s?.fields?.[FIELD];
    if (!measured(ts) || !measured(v) || ts < from || ts > now) continue;
    const h = bucketStart(ts, HOUR_MS);
    const a = acc.get(h) ?? { total: 0, n: 0, peak: -Infinity };
    a.total += Number(v); a.n++; a.peak = Math.max(a.peak, Number(v));
    acc.set(h, a);
  }
  const dates = Array.from({ length: days }, (_, d) => new Date(from + d * DAY_MS).toISOString().slice(0, 10));
  const cells = [];
  for (let day = 0; day < days; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const start = from + day * DAY_MS + hour * HOUR_MS;
      if (start > current) break;
      const a = acc.get(start);
      cells.push({ day, hour, value: a ? a.total / a.n : null, peak: a ? a.peak : null, inProgress: start === current });
    }
  }
  return { dates, cells };
}

/** Each game's mean players online in each of the last 24 clock hours, oldest first; null where its trail had no reading. */
export function gameOnlineHours(gameTrails, { now, hours = 24 }) {
  const current = bucketStart(now, HOUR_MS);
  const starts = Array.from({ length: hours }, (_, i) => current - (hours - 1 - i) * HOUR_MS);
  const out = {};
  for (const [slug, trail] of Object.entries(gameTrails ?? {})) {
    const acc = new Map();
    for (const s of Array.isArray(trail) ? trail : []) {
      const ts = Number(s?.ts), v = s?.fields?.[FIELD];
      if (!measured(ts) || !measured(v) || ts < starts[0] || ts > now) continue;
      const h = bucketStart(ts, HOUR_MS);
      const a = acc.get(h) ?? { total: 0, n: 0, peak: 0 };
      a.total += Number(v); a.n++; a.peak = Math.max(a.peak, Number(v));
      acc.set(h, a);
    }
    out[slug] = starts.map((start) => {
      const a = acc.get(start);
      return { from: start, value: a ? a.total / a.n : null, peak: a ? a.peak : null, inProgress: start === current };
    });
  }
  return { starts, games: out };
}

/**
 * Everything the Traffic page draws.
 *
 * @param {{ snapshot: object, now: number, money: object, days?: number, rows?: object[], online?: number|null,
 *   onlineTrail?: object[], teamTrail?: object[], history?: { online?: object[], team?: object[] }, gameTrails?: object }} input
 *   onlineTrail and teamTrail reach back to just before yesterday's 00:00Z;
 *   history holds the last 7 days of both; gameTrails the last 24 hours.
 */
export function trafficModel({ snapshot = {}, now, money, days = 30, rows = [], online = null, onlineTrail = [], teamTrail = [], history = {}, gameTrails = {} }) {
  const report = engineDay(snapshot, now, money);
  const { today, range, key, all, window } = daysOf({ snapshot, now, money, days });
  const betsAvg = average7(all, (d) => d.bets);
  const playersAvg = average7(all, (d) => d.players);
  // New and returning players come from the insights model, which reads the
  // cumulative-unique history the snapshot keeps beside the days.
  const insights = buildInsights({ snapshot, now, money, query: new URLSearchParams({ days: String(range) }) });
  const byDate = new Map((insights.daily ?? []).map((d) => [d.date, d]));
  const daily = window.map((d, i) => ({
    date: d.date, weekday: weekdayOf(d.date), measured: d.measured, current: d.current, fetchedAt: d.fetchedAt,
    bets: d.bets, players: d.players, turnover: d.turnover,
    perPlayer: d.measured && d.players > 0 ? d.bets / d.players : null,
    newPlayers: d.measured ? byDate.get(d.date)?.newPlayers ?? null : null,
    returning: d.measured ? byDate.get(d.date)?.returningPlayers ?? null : null,
    betsAvg: betsAvg[all.length - range + i], playersAvg: playersAvg[all.length - range + i],
  }));

  const onlineNow = new Map((Array.isArray(rows) ? rows : []).filter((r) => measured(r?.online)).map((r) => [r.name, Number(r.online)]));
  const perGame = gameOnlineHours(gameTrails, { now });
  const games = gameSeries(all, window, (g) => g.bets).map((g) => {
    const hours = perGame.games[g.slug] ?? [];
    const peaks = hours.filter((h) => h.peak !== null);
    return { ...g, players: g.sums.players, perPlayer: g.sums.players > 0 ? g.total / g.sums.players : null,
      online: onlineNow.get(g.slug) ?? null, hours,
      peak24: peaks.length ? Math.max(...peaks.map((h) => h.peak)) : null,
      mean24: peaks.length ? mean(hours.filter((h) => h.value !== null).map((h) => h.value)) : null };
  }).sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));
  const allBets = sum(games.map((g) => g.total));
  for (const g of games) g.share = allBets > 0 ? g.total / allBets : null;

  const synced = daily.filter((d) => d.measured);
  const bets = synced.length ? sum(synced.map((d) => d.bets)) : null;
  const players = synced.length ? sum(synced.map((d) => d.players)) : null;

  const from = utcMidnight(now);
  const onlineToday = onlineDay(onlineTrail, { from, to: now });
  const onlineYesterday = onlineDay(onlineTrail, { from: from - DAY_MS, to: from, inclusive: false });
  const peakOf = (points) => { const got = points.filter((p) => p.value !== null); return got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null; };
  const betsT = running(teamTrail, 'count', { from, to: now });
  const betsY = running(teamTrail, 'count', { from: from - DAY_MS, to: from });

  const week = onlineHours(history.online ?? [], { now, days: 7 });
  const betGrid = hourByDay(history.team ?? [], 'count', { now, days: 7 });
  const onlineProfile = Array.from({ length: 24 }, (_, hour) => {
    const got = week.cells.filter((c) => c.hour === hour && c.value !== null && !c.inProgress).map((c) => c.value);
    return { hour, value: got.length ? mean(got) : null };
  });

  return {
    today, now, range, rangeKey: key, daily, games,
    kpis: {
      online: { value: measured(online) ? Number(online) : null, yesterday: readingNear(onlineTrail, now - DAY_MS)?.value ?? null },
      peak: { today: peakOf(onlineToday), yesterday: peakOf(onlineYesterday) },
      bets: report?.metric('bets') ?? todayFigures(teamTrail, 'count', now, (v) => v),
      playersDay: weekOnWeek(all, (d) => d.players),
      betsDay: weekOnWeek(all, (d) => d.bets),
      window: { bets, players, perPlayer: bets !== null && players > 0 ? bets / players : null, days: synced.length, of: range },
    },
    curves: {
      from,
      online: { today: onlineToday, yesterday: onlineYesterday.map((p) => ({ ts: p.ts + DAY_MS, value: p.value })) },
      bets: report?.curves('bets') ?? { today: betsT.points, yesterday: betsY.partial === null ? betsY.points.map((p) => ({ ts: p.ts + DAY_MS, value: p.value })) : [] },
    },
    online7: thinMax(onlineSlots(history.online ?? [], { now, hours: 168 }), 15 * 60_000),
    onlineHours: week, onlineProfile,
    betHours: betGrid, betProfile: hourOfDay(history.team ?? [], 'count', { now, days: 7 }).rows,
    gameHours: perGame.starts,
    weekdays: weekdaysOf(daily, (d) => d.bets),
    stale: daily.some((d) => d.current && d.measured && d.fetchedAt !== null && now - d.fetchedAt > 30 * 60_000),
  };
}

/** One row per game per synced day of the range, for the CSV. */
export function trafficRows({ snapshot = {}, now, money, days = 30 }) {
  const { window } = daysOf({ snapshot, now, money, days });
  const out = [];
  for (const d of window) {
    for (const [slug, g] of [...d.games.entries()].sort((a, b) => b[1].bets - a[1].bets)) {
      out.push({ date: d.date, slug, name: g.name, bets: g.bets, players: g.players, turnover: g.turnover, current: d.current });
    }
  }
  return out;
}
