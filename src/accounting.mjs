/**
 * The studio's P/L as the account actually books it.
 *
 * A flat share of gross (money.profitShare, 10%) was right only while every
 * game sat on the 10% revenue share. Games move between revenue models during
 * a month - 10% revenue share to the 5% GGR split, and back - and from then on
 * gross x 10% stops agreeing with the account page. So the accounting values
 * are the source of truth, in this order:
 *
 *   month, studio-wide   the balance endpoint: position - carry. This is the
 *                        account page's month P/L, and every studio-wide
 *                        month total reconciles to it.
 *   month, per game      the roster's own `revenueShare` - the cut the account
 *                        booked for that game, at whatever rate applied when
 *                        each bet settled. Whatever the per-game cuts do not
 *                        cover of the account figure is shown as an explicit
 *                        adjustment, never spread silently across games.
 *   an interval          the change in the same accounting values over it:
 *                        position - carry for the studio, `revenueShare` for a
 *                        game, from the trails. Only where a trail predates
 *                        those fields does it fall back to gross x the game's
 *                        CURRENT rate (`stats.rate`, basis points) - the rate
 *                        that applies to play now, not the month's blend.
 *
 * money.profitShare is the last resort, for a row that reports neither a cut
 * nor a rate.
 *
 * Raw units in, raw units out, except where a name says Usd.
 */

import { toUsd, DEFAULT_MONEY } from './money.mjs';
import { monthKey } from './insights/periods.mjs';

const measured = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
// Below this much gross, a cut-over-gross ratio is noise, not a rate.
const RATIO_MIN_GROSS_RAW = 1_000_000_000; // $1,000
// The account and the roster are read seconds apart; a cent is agreement.
export const RECONCILE_TOLERANCE_USD = 0.01;

/**
 * The share of gross a game earns the studio on play NOW: its current rate in
 * basis points when the roster reports one, else its month's booked cut over
 * its month's gross when there is enough money to trust the ratio, else the
 * configured share.
 */
export function shareRateOf(stats = {}, money = DEFAULT_MONEY) {
  const s = stats?.stats ?? stats ?? {};
  if (measured(s.rate)) return Number(s.rate) / 10_000;
  if (measured(s.revenueShare) && measured(s.profit) && Math.abs(Number(s.profit)) >= RATIO_MIN_GROSS_RAW) {
    return Number(s.revenueShare) / Number(s.profit);
  }
  return money?.profitShare ?? DEFAULT_MONEY.profitShare;
}

/**
 * The studio's booked cut for one roster row (any window: month, day,
 * lifetime), raw units: `revenueShare` when reported, else gross x the row's
 * rate. Null when there is no gross either.
 */
export function studioRaw(stats = {}, money = DEFAULT_MONEY) {
  const s = stats?.stats ?? stats ?? {};
  if (measured(s.revenueShare)) return Number(s.revenueShare);
  if (!measured(s.profit)) return null;
  return Number(s.profit) * shareRateOf(s, money);
}

export function studioUsd(stats, money = DEFAULT_MONEY) {
  return toUsd(studioRaw(stats, money), money);
}

/** The account page's month P/L, raw: position - carry. Null without both. */
export function accountMonthRaw(balance) {
  if (!measured(balance?.position) || !measured(balance?.carry)) return null;
  return Number(balance.position) - Number(balance.carry);
}

/**
 * The month, reconciled to the account.
 *
 * `accountUsd` is the truth. `attributedUsd` is what the per-game cuts add up
 * to; `adjustmentUsd` is the difference, which every per-game breakdown shows
 * as its own line so the breakdown always sums to the account. `studioUsd`
 * is the month figure to display: the account's when the balance was read,
 * the attributed sum otherwise (and `source` says which).
 *
 * @param {{ balance: object|null, rows: object[], money?: object }} input
 *   rows are roster entries (with `stats`) or flat rows carrying the same fields
 */
export function reconcileMonth({ balance, rows = [], money = DEFAULT_MONEY }) {
  const list = Array.isArray(rows) ? rows : [];
  const cuts = list.map((r) => studioRaw(r, money)).filter((v) => v !== null);
  const gross = list.map((r) => (r?.stats ?? r)?.profit).filter(measured).map(Number);
  const attributedUsd = cuts.length ? toUsd(cuts.reduce((a, b) => a + b, 0), money) : null;
  const grossUsd = gross.length ? toUsd(gross.reduce((a, b) => a + b, 0), money) : null;
  const accountUsd = toUsd(accountMonthRaw(balance), money);
  const studio = accountUsd ?? attributedUsd;
  const adjustmentUsd = accountUsd !== null && attributedUsd !== null ? accountUsd - attributedUsd : null;
  return {
    accountUsd,
    attributedUsd,
    adjustmentUsd,
    studioUsd: studio,
    grossUsd,
    // The month's blended rate, as booked: it moves when games change model.
    effectiveRate: studio !== null && grossUsd ? studio / grossUsd : null,
    source: accountUsd !== null ? 'account' : attributedUsd !== null ? 'roster' : null,
    reconciled: adjustmentUsd === null ? null : Math.abs(adjustmentUsd) <= RECONCILE_TOLERANCE_USD,
  };
}

/**
 * A team trail with each reading's booked month P/L (position - carry) laid
 * on as `accrued`, so it can be differenced like any other counter. Readings
 * without a balance carry no `accrued` and are stepped over.
 */
export function withAccrued(teamTrail = []) {
  return (Array.isArray(teamTrail) ? teamTrail : []).map((s) => {
    const f = s?.fields ?? {};
    if (!measured(f.position) || !measured(f.carry)) return s;
    return { ...s, fields: { ...f, accrued: Number(f.position) - Number(f.carry) } };
  });
}

/** Does every reading of `trail` after `from` (and the one it starts from) carry `field`? */
export function coversSince(trail, field, from) {
  if (!Array.isArray(trail) || !trail.length) return false;
  const firstIn = trail.findIndex((s) => Number(s?.ts) > from);
  if (firstIn === -1) return false;
  const start = Math.max(0, firstIn - 1);
  for (let i = start; i < trail.length; i++) if (!measured(trail[i]?.fields?.[field])) return false;
  return true;
}

/**
 * The studio's cut of one game's play in each step of its trail: the change
 * in `revenueShare` where both readings carry it, else the gross change x
 * `rate`. Steps across a month boundary are the reset and read as the new
 * reading's whole value, as the counters do.
 *
 * Returns a trail of the same readings with `studio` laid on as a cumulative
 * counter, so sumSince / hourlySeries / running can difference it exactly as
 * they do `profit`.
 */
export function withStudio(trail = [], rate = DEFAULT_MONEY.profitShare) {
  const list = Array.isArray(trail) ? trail : [];
  let acc = 0, prev = null;
  return list.map((s) => {
    const f = s?.fields ?? {};
    if (!measured(f.profit) && !measured(f.revenueShare)) return s;
    if (prev === null) {
      acc = measured(f.revenueShare) ? Number(f.revenueShare) : Number(f.profit) * rate;
    } else if (monthKey(prev.ts) !== monthKey(s.ts)) {
      acc += measured(f.revenueShare) ? Number(f.revenueShare) : Number(f.profit) * rate;
    } else {
      const both = measured(f.revenueShare) && measured(prev.fields.revenueShare);
      const step = both
        ? Number(f.revenueShare) - Number(prev.fields.revenueShare)
        : measured(f.profit) && measured(prev.fields.profit) ? (Number(f.profit) - Number(prev.fields.profit)) * rate : 0;
      acc += step;
    }
    prev = s;
    return { ...s, fields: { ...f, studio: acc } };
  });
}

/**
 * The share to apply to a game's GROSS figures for a breakdown of it (its bet
 * modes, its buckets). Over the month, the ratio the account actually booked
 * for the game (revenueShare / gross), so its modes add up to its booked cut
 * even across a mid-month change of revenue model; over a shorter, recent
 * span, the rate it is booked at now.
 *
 * @param {object|null} row a state row (buildState): `revenueShare`, `profit`, `shareRate`
 */
export function gameShare(row, money = DEFAULT_MONEY, { month = false } = {}) {
  const current = row?.shareRate ?? shareRateOf(row ?? {}, money);
  if (!month) return current;
  if (measured(row?.revenueShare) && measured(row?.profit) && Number(row.profit) !== 0) return Number(row.revenueShare) / Number(row.profit);
  return current;
}

/**
 * A summary window's studio P/L in USD: the booked `studio` total the poller
 * records, else - for an entry written before it did - gross x the
 * configured share.
 */
export function summaryStudioUsd(entry, money = DEFAULT_MONEY) {
  if (measured(entry?.studio)) return toUsd(entry.studio, money);
  return measured(entry?.profit) ? toUsd(entry.profit, money) * (money?.profitShare ?? DEFAULT_MONEY.profitShare) : null;
}
