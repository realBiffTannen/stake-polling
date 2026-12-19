// Engine's date-scoped /stats reports are cumulative from 00:00 UTC. Keep
// their observed levels so a late first report still contains the whole day.
import { DEFAULT_MONEY, rateShare, shareFor, toUsd } from '../money.mjs';

const HOUR = 3_600_000, DAY = 24 * HOUR, MAX_GAP = 20 * 60_000;
const keyOf = (ts) => new Date(ts).toISOString().slice(0, 10);
const fields = ['count', 'turnover', 'profit', 'studio'];
const zero = () => Object.fromEntries(fields.map((f) => [f, 0]));

function display(v, money) {
  return { bets: v.count ?? null, turnoverUsd: toUsd(v.turnover, money), grossUsd: toUsd(v.profit, money), profitUsd: toUsd(v.studio, money) };
}

function add(a, b) {
  return a === null || b === null ? null : a + b;
}

function figures(rows, money) {
  const games = {}, total = zero();
  for (const { slug, stats } of rows) {
    const share = rateShare(stats.rate) ?? shareFor(money, slug);
    const gross = stats.profit ?? null;
    const values = { count: stats.count ?? null, turnover: stats.turnover ?? null, profit: gross,
      studio: stats.revenueShare ?? (gross === null ? null : gross * share) };
    games[slug] = values;
    for (const f of fields) total[f] = add(total[f], values[f]);
  }
  return { games, total };
}

// Keep the studio curve at sync resolution and one per-game breakdown per
// clock hour. Retention is two UTC days, independent of the reporting range.
export function recordEngineDay(history, date, ts, rows, previous, money = DEFAULT_MONEY) {
  const from = Date.parse(date), yesterday = keyOf(from - DAY);
  const old = history?.[date] ?? { points: [], hours: {} };
  const prior = previous?.fetchedAt;
  if (old.points.at(-1)?.ts >= ts) return history;
  const { total, games } = figures(rows, money);
  const hasPrior = Array.isArray(previous?.rows) && prior >= from && prior < ts;
  const priorFigures = hasPrior ? figures(previous.rows, money) : null;
  const points = [...old.points];
  // The first sync after an upgrade can recover the previous cached report.
  if (!points.length && priorFigures) points.push({ ts: prior, ...priorFigures.total });
  points.push({ ts, ...total });
  const hours = { ...old.hours };
  if (ts > from && ts - (hasPrior ? prior : from) <= MAX_GAP) {
    const before = priorFigures?.games ?? {};
    const hour = Math.floor((ts - from - 1) / HOUR);
    const bucket = { ...hours[hour] };
    for (const slug of new Set([...Object.keys(before), ...Object.keys(games)])) {
      const first = before[slug] ?? zero(), last = games[slug] ?? zero();
      const accumulated = { ...(bucket[slug] ?? zero()) };
      for (const f of fields) {
        accumulated[f] = first[f] === null || last[f] === null || accumulated[f] === null ? null
          : accumulated[f] + (last[f] - first[f]);
      }
      bucket[slug] = accumulated;
    }
    hours[hour] = bucket;
  }
  const incompleteHours = old.incompleteHours || (!old.points.length && hasPrior && prior > from);
  return { ...(history?.[yesterday] && { [yesterday]: history[yesterday] }), [date]: { points, hours, incompleteHours } };
}

/** One current-day report and its recorded changes. Older caches supply the latest point immediately. */
export function engineDay(snapshot, now, money = DEFAULT_MONEY) {
  const date = keyOf(now), from = Date.parse(date), record = snapshot?.days?.[date];
  if (!Array.isArray(record?.rows) || !(record.fetchedAt >= from && record.fetchedAt <= now)) return null;
  const current = figures(record.rows, money);
  const total = display(current.total, money);
  const asOf = record.fetchedAt;
  const history = snapshot.intraday?.[date];
  const readings = (points) => points.map((p) => ({ ts: p.ts, ...display(p, money) }));
  const points = [...readings((history?.points ?? []).filter((p) => p.ts < asOf)), { ts: asOf, ...total }];
  const previous = readings(snapshot.intraday?.[keyOf(from - DAY)]?.points ?? []);
  const compareAt = asOf - DAY;
  const comparison = previous.findLast((p) => p.ts <= compareAt && p.ts >= compareAt - MAX_GAP);
  const curve = (readings, field, start, shift) => {
    if (!readings.length) return [];
    const result = [];
    let last = start;
    if (readings[0].ts > start) result.push({ ts: start + shift, value: 0 });
    for (const p of readings) {
      if (p.ts - last > MAX_GAP) result.push({ ts: last + shift + 1, value: null });
      result.push({ ts: p.ts + shift, value: p[field] });
      last = p.ts;
    }
    return result;
  };
  const metric = (f) => ({ value: total[f], yesterday: comparison?.[f] ?? null, partial: null, points: curve(points, f, from, 0) });
  const curves = (f) => ({ from, today: curve(points, f, from, 0), yesterday: curve(previous, f, from - DAY, DAY), partial: null });
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const bucket = history?.hours?.[hour];
    const totals = zero();
    for (const v of Object.values(bucket ?? {})) for (const f of fields) {
      totals[f] = add(totals[f], v[f]);
    }
    const start = from + hour * HOUR;
    return { hour, from: start, state: start > now ? 'future' : start + HOUR > now ? 'filling' : 'closed',
      byGame: Object.fromEntries(Object.entries(bucket ?? {}).map(([slug, v]) => [slug, display(v, money)])),
      ...display(bucket ? totals : {}, money) };
  });
  const incompleteHours = points.some((p, i) => p.ts - (points[i - 1]?.ts ?? from) > MAX_GAP)
    || (!history && asOf > from) || history?.incompleteHours === true;
  return { from, asOf, total, comparison, metric, curves, hours, incompleteHours,
    games: record.rows.map(({ slug, name }) => ({ slug, label: name ?? slug, ...display(current.games[slug], money), watchedFrom: null }))
      .sort((a, b) => b.turnoverUsd - a.turnoverUsd) };
}
