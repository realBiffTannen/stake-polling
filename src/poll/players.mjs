/**
 * Who played between two polls.
 *
 * Engine reports a player's totals per game for a UTC day, and never when a
 * bet was placed. So play is the difference between two readings of today's
 * lists, timed to the poll that saw it. Only games that took bets in the last
 * few minutes are read (Engine's player lists trail its game figures by a few
 * minutes), so a quiet roster costs no extra requests.
 *
 * A player counts from zero only when they are known to have had nothing
 * before: the game had not been played that day, or its last reading listed
 * everyone. Otherwise the first sight of them is only a starting point, and
 * nothing is recorded as play.
 *
 * The lists differ from the game's own figures in two ways. Replicas disagree,
 * so a reading can step back and the higher one is kept. And Engine leaves
 * some play out of the lists for good: on some closed days they account for
 * half a game's bets, whatever the filter. A response carries both figures,
 * the bets its lists account for (`total`) and the bets its modes do
 * (`played`), but a gap between them may never close. So:
 *   - a game whose lists are short is read for up to MAX_LAG_MS after its last
 *     bet, in case they are only late;
 *   - a baseline taken from short lists settles for at most SETTLE_MS, so a
 *     list that catches up is not booked as new play and one that never does
 *     cannot stop the game being tracked;
 *   - `cover` counts the studio's bets beside the tracked ones.
 */

/** A longer silence than this is an outage. Play inside it cannot be timed, so it starts a new baseline. */
export const MAX_GAP_MS = 10 * 60_000;
/** How long a game is always read after its last bet, and how long while its lists are behind. */
export const LAG_MS = 15 * 60_000;
export const MAX_LAG_MS = 60 * 60_000;
/** How long a baseline from short lists is given to catch up. */
export const SETTLE_MS = 10 * 60_000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const dateOf = (ts) => new Date(ts).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** A response's four top lists as one: `{ rows: { id: [bets, turnover, gross house win] }, count, complete }`, or null. */
export function playerRows(data) {
  const lists = data?.players?.players;
  if (!lists || typeof lists !== 'object') return null;
  const rows = {};
  for (const list of Object.values(lists)) {
    for (const r of Array.isArray(list) ? list : []) {
      const id = String(r?.player ?? '');
      if (ID_RE.test(id)) rows[id] = [num(r.betCount), num(r.turnover), num(r.studioProfit ?? -num(r.playerProfit))];
    }
  }
  const count = Number(data.players.playerCount);
  const total = num(data.players.totalBetCount);
  const played = (Array.isArray(data.stats) ? data.stats : []).reduce((a, m) => a + num(m?.count), 0);
  return { rows, total, played, count: Number.isFinite(count) ? count : null, complete: Number.isFinite(count) && Object.keys(rows).length >= count };
}

/**
 * Which games to read this tick, and the state to compare against.
 * `counts` is each game's month-to-date bets. `dayCounts` is today's bets,
 * used only to take a baseline.
 */
export function planPlayers({ state, now, counts = {}, dayCounts = {} }) {
  const date = dateOf(now);
  const fresh = !state || !(now - state.ts <= MAX_GAP_MS) || now < state.ts;
  if (fresh) {
    const read = Object.keys(counts).filter((slug) => dayCounts[slug] === undefined || dayCounts[slug] > 0);
    return { baseline: true, read, next: { since: state?.since ?? now, date, ts: now, counts, active: {}, games: {}, cover: state?.cover ?? { studio: 0, tracked: 0 } } };
  }
  // Today's lists restart at midnight, so every game starts again from nothing.
  const games = state.date === date ? { ...state.games } : {};
  const active = {};
  let placed = 0;
  for (const [slug, count] of Object.entries(counts)) {
    const was = state.counts[slug] ?? 0;
    // Counts are month to date: a drop to a fraction is the 1st of the month, a small one a lagging replica.
    placed += count >= was ? count - was : count < was / 2 ? count : 0;
    const moved = state.counts[slug] === undefined ? count > 0 : count !== state.counts[slug];
    const at = moved ? now : state.active[slug];
    if (at === undefined) continue;
    const g = games[slug];
    const behind = g !== undefined && g.total < g.played;
    if (now - at <= (behind ? MAX_LAG_MS : LAG_MS)) active[slug] = at;
  }
  return { baseline: false, read: Object.keys(active), next: { ...state, date, ts: now, counts: { ...state.counts, ...counts }, active, games,
    cover: { studio: (state.cover?.studio ?? 0) + placed, tracked: state.cover?.tracked ?? 0 } } };
}

/**
 * Fold this tick's responses in. Returns the state to keep and `events`, one
 * `[player, game, bets, turnover, gross house win]` per player and game that
 * played. A game whose read failed keeps its last reading for next time.
 */
export function foldPlayers({ plan, responses }) {
  const games = { ...plan.next.games };
  const active = { ...plan.next.active };
  const now = plan.next.ts;
  const events = [];
  for (const slug of plan.read) {
    const reading = responses[slug] ? playerRows(responses[slug]) : null;
    if (!reading) {
      // A failed baseline is unknown, not empty: nobody may count from zero.
      if (plan.baseline) games[slug] = { complete: false, rows: {}, total: 0, played: 0 };
      continue;
    }
    const before = games[slug];
    const rows = { ...(before?.rows ?? {}) };
    const settling = now < (before?.settleUntil ?? 0);
    const total = Math.max(before?.total ?? 0, reading.total);
    const played = Math.max(before?.played ?? 0, reading.played);
    for (const [id, row] of Object.entries(reading.rows)) {
      const was = before?.rows[id] ?? (before === undefined || before.complete ? [0, 0, 0] : null);
      if (!plan.baseline && !settling && was) {
        const bets = row[0] - was[0];
        // Lists read from different replicas can step back. Keep the higher reading.
        if (bets < 0) continue;
        if (bets > 0) events.push([id, slug, bets, row[1] - was[1], row[2] - was[2]]);
      }
      if (!rows[id] || row[0] >= rows[id][0]) rows[id] = row;
    }
    const short = plan.baseline && total < played;
    const floor = short ? played : before?.floor;
    const settleUntil = short ? now + SETTLE_MS : before?.settleUntil;
    // Short at the baseline: keep reading it, or it could not settle.
    if (short) active[slug] = now;
    games[slug] = { complete: reading.complete, rows, total, played,
      ...(settleUntil > now && total < floor && { floor, settleUntil }) };
  }
  const cover = { ...plan.next.cover, tracked: plan.next.cover.tracked + events.reduce((n, e) => n + e[2], 0) };
  return { state: { ...plan.next, active, games, cover }, events };
}

