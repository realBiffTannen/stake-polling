/**
 * Money units.
 *
 * The accounting API reports every monetary figure in micro-dollars: berry's
 * turnover of 154,868,660,000 is $154,868.66. Verified against the studio
 * accounting page for the whole roster, and confirmed by an identity the
 * balance endpoint satisfies exactly:
 *
 *     position = carry + (month-to-date profit x profitShare)
 *
 * The page also shows two different share rates rather than the gross figure:
 *
 *   profit    the studio's share of GGR: 10%, or 5% for a split game
 *   expected  7.5% of turnover * edge, or 3.75% for a split game
 *
 * Games sit on different rates, and a game can change rate mid-month. So the
 * API's own per-game figures win wherever it reports them: `revenueShare`
 * sums to the balance's position (less carry) and `turnoverShare` to its
 * expectedProfit, both exactly. A game's current `rate` converts only what
 * the API reports no share for, such as a change between two polls. The
 * configured `profitShare` is the last resort, for a game with no rate.
 *
 * Raw units are what gets STORED - the trail is a faithful record of what the
 * API said, and the detector works on them directly. Conversion happens only
 * at the point of display, and in the detector's floors.
 */

export const DEFAULT_MONEY = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };

/**
 * Raw micro-dollars to dollars, or null when there is no reading.
 *
 * `Number(null)` is 0, so an absent figure would otherwise render as a
 * confident `$0.00` - indistinguishable from a game that genuinely took
 * nothing.
 */
export function toUsd(raw, money = DEFAULT_MONEY) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n / (money.unitsPerDollar || 1);
}

/** The studio's share of a gross figure, in dollars. */
export function toShareUsd(raw, share, money = DEFAULT_MONEY) {
  const usd = toUsd(raw, money);
  return usd === null ? null : usd * share;
}

/** Dollars to raw units - used to express detector floors in readable money. */
export function fromUsd(dollars, money = DEFAULT_MONEY) {
  return Number(dollars) * (money.unitsPerDollar || 1);
}

/**
 * Format dollars the way the accounting page does: a leading sign, then the
 * symbol, then grouped digits to two places. `-$2,241.02`, not `$-2241.0157`.
 */
export function formatUsd(dollars, { decimals = 2 } = {}) {
  if (dollars === null || dollars === undefined || !Number.isFinite(Number(dollars))) return '-';
  const n = Number(dollars);
  const sign = n < 0 ? '-' : '';
  const body = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${sign}$${body}`;
}

/** Same, with an explicit + on gains, for per-minute change columns. */
export function formatUsdSigned(dollars, opts) {
  if (dollars === null || dollars === undefined || !Number.isFinite(Number(dollars))) return '-';
  const n = Number(dollars);
  return n > 0 ? `+${formatUsd(n, opts)}` : formatUsd(n, opts);
}

/**
 * The revenue model a roster game is on, from the `stats.rate` the roster
 * reports for it in basis points: 1000 is the 10% revenue share, 500 the 5%
 * GGR split across several providers. The studio dashboard's own export
 * prints `rate / 100` with a percent sign, and the `revenueShare` beside it
 * is `rate / 10000` of the gross profit. Null when there is no rate - a title
 * not on the roster has none, and that is not the same claim as 0%.
 */
export function revenueModel(rateBp) {
  if (rateBp === null || rateBp === undefined || rateBp === '') return null;
  const bp = Number(rateBp);
  if (!Number.isFinite(bp)) return null;
  const percent = bp / 100;
  if (bp === 1000) return { rateBp: bp, percent, split: false, label: '10% revenue share' };
  if (bp === 500) return { rateBp: bp, percent, split: true, label: '5% GGR, split across providers' };
  return { rateBp: bp, percent, split: null, label: `${Number(percent.toFixed(2))}% GGR` };
}

const reported = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

/** A reported rate in basis points as a fraction (500 is 0.05), or null. */
export function rateShare(rateBp) {
  return reported(rateBp) && Number(rateBp) > 0 ? Number(rateBp) / 10000 : null;
}

/** Every game's current share of GGR by slug, from roster entries. */
export function ratesOf(entries) {
  const out = {};
  for (const e of Array.isArray(entries) ? entries : []) {
    const share = rateShare(e?.stats?.rate ?? e?.rate);
    const slug = e?.slug ?? e?.name;
    if (slug && share !== null) out[slug] = share;
  }
  return out;
}

/** One game's current share of GGR; the configured share when it has no rate. */
export function shareFor(money, slug) {
  return money?.rates?.[slug] ?? money?.profitShare ?? DEFAULT_MONEY.profitShare;
}

/** `money` with one game's share in place of the configured one, expected share scaled to match. */
export function moneyAt(money, share) {
  const base = { ...DEFAULT_MONEY, ...money };
  return { ...base, profitShare: share, expectedShare: base.expectedShare * (share / base.profitShare) };
}

export function moneyFor(money, slug) {
  return moneyAt(money, shareFor(money, slug));
}

/** The studio's P/L on API stats, in dollars: as reported, else `share` of gross. */
export function studioUsd(stats, money, share = money.profitShare) {
  return reported(stats?.revenueShare) ? toUsd(stats.revenueShare, money) : toShareUsd(stats?.profit, share, money);
}

/** Engine's "Expected" on API stats, in dollars: as reported, else from the edge. */
export function expectedUsd(stats, money, share = money.profitShare) {
  return reported(stats?.turnoverShare) ? toUsd(stats.turnoverShare, money)
    : toShareUsd(stats?.expectedProfit, moneyAt(money, share).expectedShare, money);
}

/** A running-log entry's studio P/L. Entries from before per-game rates hold only gross. */
export function summaryProfitUsd(entry, money = DEFAULT_MONEY) {
  return reported(entry?.studioProfit) ? toUsd(entry.studioProfit, money) : toShareUsd(entry?.profit, money.profitShare, money);
}

/** A view's state narrowed to one game, so every share on that view is the game's. */
export function scopeTo(state, slug) {
  return state?.money && slug ? { ...state, money: moneyFor(state.money, slug) } : state;
}
