/**
 * Which share of GGR each game was on, and when.
 *
 * A game's rate can change (ten moved from 10% to 5% on 6 November 2026), and
 * it changes at 00:00 UTC. The daily history carries the share Engine paid on
 * every day, so the rate on any date can be read back from it. Change since a
 * moment is converted step by step at the rate on each step's own date, not
 * at today's rate.
 */

import { DEFAULT_MONEY, shareFor, toShareUsd, toUsd } from './money.mjs';

const measured = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const dateOf = (ts) => new Date(Number(ts)).toISOString().slice(0, 10);
// Shares are whole micro-dollars, so a day of tiny bets reads as 9.97%, not 10%.
// Near a half point it is that half point; anything else is kept as it reads.
const round = (v) => {
  const half = Math.round(v * 200) / 200;
  return Math.abs(v - half) <= 0.0005 ? half : Math.round(v * 1e4) / 1e4;
};

/**
 * `{ slug: { steps: [{ from, share }], last } }`: each date a game's share
 * changed, oldest first, and the last date it is known for. Read from
 * `turnoverShare`, 75% of the studio's share of the expected win: unlike
 * profit, the expected win is never near zero or negative.
 */
export function rateHistory(snapshot, money = DEFAULT_MONEY) {
  const scale = (money.profitShare ?? DEFAULT_MONEY.profitShare) / (money.expectedShare ?? DEFAULT_MONEY.expectedShare);
  const out = {};
  for (const date of Object.keys(snapshot?.days ?? {}).sort()) {
    for (const { slug, stats } of snapshot.days[date]?.rows ?? []) {
      if (!slug || !measured(stats?.turnoverShare) || !(Number(stats.expectedProfit) > 0)) continue;
      const share = round((Number(stats.turnoverShare) / Number(stats.expectedProfit)) * scale);
      const game = (out[slug] ??= { steps: [], last: date });
      if (game.steps.at(-1)?.share !== share) game.steps.push({ from: date, share });
      game.last = date;
    }
  }
  return out;
}

/** A game's share on a UTC date (YYYY-MM-DD). Past the history it is the current one. */
export function shareOn(money, slug, date) {
  const game = money?.history?.[slug];
  if (!game?.steps.length || date > game.last) return shareFor(money, slug);
  let share = game.steps[0].share;
  for (const s of game.steps) if (s.from <= date) share = s.share;
  return share;
}

/**
 * The share for a trail step, as a function of when it arrived. A step covers
 * the interval that ENDED there, so one arriving at exactly 00:00 belongs to
 * the day before.
 */
export function shareAt(money, slug) {
  return (ts) => shareOn(money, slug, dateOf(Number(ts) - 1));
}

/**
 * Month-to-date mode rows with `studio`, the studio's share in raw units.
 *
 * The endpoint gives each mode one gross figure for the month. Where the rate
 * changed inside the month, each earlier day's profit moves from the current
 * rate to that day's, from the per-day mode figures (gamedays.mjs). With one
 * of those days missing the split is unknown, so the row is left without
 * `studio` and reads at the current rate.
 */
export function withModeStudio(rows, { slug, money, snapshot = {}, gameDays = {}, now }) {
  if (!Array.isArray(rows)) return rows;
  const today = dateOf(now), month = today.slice(0, 7);
  const current = shareOn(money, slug, today);
  const days = Object.keys(snapshot.days ?? {}).filter((d) => d.startsWith(month) && shareOn(money, slug, d) !== current
    && (snapshot.days[d].rows ?? []).some((r) => r.slug === slug && Number(r.stats?.count) > 0));
  if (days.some((d) => !gameDays[d]?.[slug]?.modes)) return rows;
  return rows.map((r) => {
    if (!measured(r?.profit)) return r;
    let studio = Number(r.profit) * current;
    let expected = measured(r.expectedReturn) ? Number(r.expectedReturn) * current : null;
    for (const d of days) {
      const [profit, exp] = gameDays[d][slug].modes[r.mode] ?? [0, 0];
      const diff = shareOn(money, slug, d) - current;
      studio += Number(profit) * diff;
      if (expected !== null) expected += Number(exp ?? 0) * diff;
    }
    return { ...r, studio, studioExpected: expected };
  });
}

/** A mode row's studio P/L in dollars: worked out by date, else at the game's share. */
export function modeStudioUsd(row, money) {
  return measured(row?.studio) ? toUsd(row.studio, money) : toShareUsd(row?.profit, money.profitShare, money);
}
