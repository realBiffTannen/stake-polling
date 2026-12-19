/**
 * Each game's players and bet modes on each UTC day, from the per-game
 * endpoint's date range. Top Players and the dated mode split (rates.mjs) both
 * read it. One request per game per day it took bets; a closed day is read
 * once, at least MAX_LAG_MS after midnight so the player lists have caught up.
 */

import { playerRows, LAG_MS, MAX_LAG_MS } from '../poll/players.mjs';
import { DAY_MS } from './sync.mjs';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** A response as a stored game-day, or null when it carries no mode rows. */
export function projectGameDay(data, { count, now }) {
  if (!Array.isArray(data?.stats)) return null;
  const players = playerRows(data);
  return { count, through: now, complete: players?.complete ?? false, players: players?.rows ?? {},
    modes: Object.fromEntries(data.stats.filter((m) => m?.mode).map((m) => [String(m.mode), [num(m.profit), num(m.expectedReturn)]])) };
}

/** The game-days to read, newest first: never read, read before the day settled, or today with new bets. */
export function pendingGameDays({ snapshot = {}, gameDays = {}, now }) {
  const out = [];
  for (const date of Object.keys(snapshot.days ?? {}).sort().reverse()) {
    const settled = Date.parse(`${date}T00:00:00Z`) + DAY_MS + MAX_LAG_MS;
    for (const { slug, stats } of snapshot.days[date].rows ?? []) {
      const count = Number(stats?.count);
      if (!slug || !(count > 0)) continue;
      const have = gameDays[date]?.[slug];
      const due = !have || (now >= settled ? have.through < settled : have.count !== count || now - have.through > LAG_MS);
      if (due) out.push({ date, slug, count });
    }
  }
  return out;
}

/**
 * Read up to `limit` pending game-days, saving each date as it is finished.
 * Stops at the first failed request: the next sync carries on from there.
 */
export async function syncGameDays({ api, snapshot, gameDays, save, now = Date.now(), limit = 400, delayMs = 0, signal }) {
  const all = pendingGameDays({ snapshot, gameDays, now });
  const todo = all.slice(0, limit);
  let done = 0, error = null;
  for (let i = 0; i < todo.length; i++) {
    const { date, slug, count } = todo[i];
    if (signal?.aborted) { error = 'STOPPED'; break; }
    const result = await api.gameStats(slug, { start: date, end: date });
    const day = result.ok ? projectGameDay(result.data, { count, now }) : null;
    if (!day) { error = result.ok ? 'SHAPE' : result.error?.code ?? 'UPSTREAM'; break; }
    (gameDays[date] ??= {})[slug] = day;
    done++;
    if (todo[i + 1]?.date !== date) await save(date, gameDays[date]);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }
  // A date cut short by a failure keeps what it has.
  if (error && done && todo[done]?.date === todo[done - 1].date) await save(todo[done - 1].date, gameDays[todo[done - 1].date]);
  return { done, left: all.length - done, error };
}
