/** Player storage: the tracker's state, its play events, and per-day game figures. */

/** Six months of 2.5-minute polls, if somebody played in every one. */
const EVENTS_MAXLEN = 104_000;

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

export async function readPlayerState(client, k) {
  return parse(await client.get(k.playerState));
}

/** Queue one tick's player state and play onto the tick's MULTI. */
export function putPlayers(multi, k, { state, events }, id) {
  multi.set(k.playerState, JSON.stringify(state));
  if (events.length) multi.xAdd(k.playerEvents, id, { e: JSON.stringify(events) }, { TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: EVENTS_MAXLEN } });
}

/** Every stored play event, oldest first: `{ ts, player, slug, bets, turnover, gross }` in raw units. */
export async function readPlayerEvents(client, k) {
  const out = [];
  for (const row of await client.xRange(k.playerEvents, '-', '+')) {
    const ts = Number(String(row.id).split('-')[0]);
    for (const [player, slug, bets, turnover, gross] of parse(row.message.e) ?? []) out.push({ ts, player, slug, bets, turnover, gross });
  }
  return out;
}

/** `{ date: { slug: { count, through, complete, players, modes } } }` (insights/gamedays.mjs). */
export async function readGameDays(client, k) {
  const all = await client.hGetAll(k.gameDays);
  return Object.fromEntries(Object.entries(all ?? {}).map(([date, text]) => [date, parse(text) ?? {}]));
}

export async function writeGameDay(client, k, date, games) {
  await client.hSet(k.gameDays, date, JSON.stringify(games));
}
