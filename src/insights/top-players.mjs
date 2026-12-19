/**
 * Top Players: who plays most, how often they come back, and their sessions.
 *
 * Two sources, never mixed:
 *
 *   days      gamedays.mjs, back to tracking start: bets, turnover, games and
 *             which UTC days a player was active on. Return visits are
 *             counted from these.
 *   sessions  poll/players.mjs, from when it was first switched on. Engine
 *             gives no bet times, so these cannot be rebuilt for the past.
 *
 * A session is play with no break of SESSION_GAP_MS or more, across any games.
 * It starts one poll before the first play was seen (the bets fell inside that
 * interval) and ends at the poll that saw the last. Each end is good to about
 * one poll, and the shortest session is one poll long. A session that could
 * still continue is live: it is listed but left out of every average.
 */

import { toUsd } from '../money.mjs';
import { shareOn } from '../rates.mjs';

export const SESSION_GAP_MS = 30 * 60_000;
const DAY_MS = 86_400_000;
const dateOf = (ts) => new Date(ts).toISOString().slice(0, 10);
const ratio = (a, b) => (b > 0 ? a / b : null);

/** Every session in `events` (oldest first), newest first, in dollars. */
export function sessionsOf(events, { now, pollMs, money }) {
  const open = new Map(), out = [];
  for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
    let s = open.get(e.player);
    if (!s || e.ts - pollMs - s.end >= SESSION_GAP_MS) {
      s = { player: e.player, start: e.ts - pollMs, end: e.ts, bets: 0, turnover: 0, gross: 0, studio: 0, games: new Map() };
      open.set(e.player, s);
      out.push(s);
    }
    const turnover = toUsd(e.turnover, money), gross = toUsd(e.gross, money);
    const studio = gross * shareOn(money, e.slug, dateOf(e.ts - 1));
    const g = s.games.get(e.slug) ?? { slug: e.slug, bets: 0, turnover: 0, gross: 0 };
    s.end = e.ts;
    for (const [to, add] of [[s, { bets: e.bets, turnover, gross, studio }], [g, { bets: e.bets, turnover, gross }]]) {
      for (const [key, v] of Object.entries(add)) to[key] += v;
    }
    s.games.set(e.slug, g);
  }
  return out.map((s) => ({ ...s, durationMs: s.end - s.start, live: now - s.end < SESSION_GAP_MS, avgBet: ratio(s.turnover, s.bets),
    games: [...s.games.values()].sort((a, b) => b.turnover - a.turnover) })).sort((a, b) => b.start - a.start);
}

/** Averages over finished sessions. Bet size is every dollar over every bet, not an average of averages. */
export function sessionAverages(sessions) {
  const done = sessions.filter((s) => !s.live);
  const sum = (key) => done.reduce((a, s) => a + s[key], 0);
  const n = done.length;
  return { sessions: n, live: sessions.length - n, durationMs: ratio(sum('durationMs'), n), bets: ratio(sum('bets'), n),
    turnover: ratio(sum('turnover'), n), avgBet: ratio(sum('turnover'), sum('bets')) };
}

/** Each player's active days from `from` (YYYY-MM-DD) on: `Map(id -> [{ date, games }])`, newest day first. */
function activeDays(gameDays, from, money) {
  const out = new Map();
  for (const date of Object.keys(gameDays).filter((d) => d >= from).sort().reverse()) {
    for (const [slug, g] of Object.entries(gameDays[date])) {
      for (const [id, [bets, turnover, gross]] of Object.entries(g.players ?? {})) {
        if (!(bets > 0)) continue;
        if (!out.has(id)) out.set(id, []);
        const days = out.get(id);
        if (days.at(-1)?.date !== date) days.push({ date, games: [] });
        const grossUsd = toUsd(gross, money);
        days.at(-1).games.push({ slug, bets, turnover: toUsd(turnover, money), gross: grossUsd, studio: grossUsd * shareOn(money, slug, date) });
      }
    }
  }
  for (const days of out.values()) for (const d of days) d.games.sort((a, b) => b.turnover - a.turnover);
  return out;
}

function playerRow(id, days, sessions) {
  const games = days.flatMap((d) => d.games);
  const sum = (key) => games.reduce((a, g) => a + g[key], 0);
  const bets = sum('bets'), turnover = sum('turnover');
  const first = days.at(-1)?.date ?? null, last = days[0]?.date ?? null;
  const returns = Math.max(0, days.length - 1);
  return { id, activeDays: days.length, returns, first, last,
    everyDays: returns ? (Date.parse(last) - Date.parse(first)) / DAY_MS / returns : null,
    games: new Set([...games.map((g) => g.slug), ...sessions.flatMap((s) => s.games.map((g) => g.slug))]).size,
    bets, turnover, avgBet: ratio(turnover, bets), betsPerDay: ratio(bets, days.length),
    playerResult: -sum('gross'), studio: sum('studio'), session: sessionAverages(sessions) };
}

/**
 * The page's model. `from` (YYYY-MM-DD) bounds both days and sessions.
 * `coverage` is how much of the window has been read, and the share of its
 * bets that belong to a listed player.
 */
export function topPlayersModel({ gameDays = {}, events = [], snapshot = {}, now, money, from, pollMs, trackedSince = null }) {
  const days = activeDays(gameDays, from, money);
  const sessions = sessionsOf(events, { now, pollMs, money }).filter((s) => dateOf(s.start) >= from);
  const bySession = new Map();
  for (const s of sessions) bySession.set(s.player, [...(bySession.get(s.player) ?? []), s]);
  const players = [...new Set([...days.keys(), ...bySession.keys()])]
    .map((id) => playerRow(id, days.get(id) ?? [], bySession.get(id) ?? []))
    .sort((a, b) => b.turnover - a.turnover || b.bets - a.bets || a.id.localeCompare(b.id));
  let wanted = 0, read = 0, bets = 0, listed = 0;
  for (const [date, day] of Object.entries(snapshot.days ?? {})) {
    if (date < from) continue;
    for (const { slug, stats } of day.rows ?? []) {
      if (!(Number(stats?.count) > 0)) continue;
      wanted++;
      const g = gameDays[date]?.[slug];
      if (!g) continue;
      read++;
      bets += g.count;
      listed += Math.min(g.count, Object.values(g.players ?? {}).reduce((a, [n]) => a + n, 0));
    }
  }
  return { players, sessions: sessionAverages(sessions), returning: players.filter((p) => p.returns > 0).length,
    coverage: { wanted, read, bets: ratio(listed, bets) }, trackedSince };
}

/** One player's whole history, or null for an id nobody has played under. */
export function playerModel({ id, gameDays = {}, events = [], now, money, pollMs, trackedSince = null }) {
  const days = activeDays(gameDays, '', money).get(id) ?? [];
  const sessions = sessionsOf(events.filter((e) => e.player === id), { now, pollMs, money });
  return days.length || sessions.length ? { ...playerRow(id, days, sessions), days, recent: sessions, trackedSince } : null;
}
