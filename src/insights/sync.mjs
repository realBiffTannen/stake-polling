import { recordEngineDay } from './engine-day.mjs';

export const DAY_MS = 86400000;
/** How many UTC days of daily history the sync keeps - the longest range the pages offer (six months). */
export const HISTORY_DAYS = 180;
export const dateKey = (value) => new Date(value).toISOString().slice(0, 10);
export const previousDate = (date) => dateKey(Date.parse(date) - DAY_MS);

// Keep only metrics. No upstream metadata or credentials enter this cache.
function project(data) {
  if (!Array.isArray(data)) throw new Error('SHAPE');
  return data.map((r) => {
    if (!r?.slug || !r.stats || !Number.isFinite(r.stats.unique)) throw new Error('SHAPE');
    const stats = {};
    for (const key of ['unique', 'count', 'turnover', 'profit', 'expectedProfit']) {
      stats[key] = Number.isFinite(r.stats[key]) ? r.stats[key] : null;
    }
    // The studio's own share, at the rates in force on those dates. Left out
    // when the API does not report it, so a reader falls back rather than
    // reading a null as zero.
    for (const key of ['revenueShare', 'turnoverShare', 'rate']) {
      if (Number.isFinite(r.stats[key])) stats[key] = r.stats[key];
    }
    return { slug: String(r.slug), name: String(r.name ?? r.slug), stats };
  });
}

/** Daily API reports use inclusive UTC DATES; intraday timestamps are ignored. */
export async function syncDaily({ api, previous = {}, now = Date.now(), days = Infinity, trackingStart, money, onProgress = async () => {}, delayMs = 0, signal }) {
  const today = dateKey(now);
  const start = dateKey(trackingStart);
  const cache = previous.trackingStart === start ? previous : {};
  const out = { version: 1, trackingStart: start, days: { ...cache.days }, intraday: cache.intraday ?? {}, cumulative: { ...cache.cumulative }, cumulativeThrough: { ...cache.cumulativeThrough }, lastSync: cache.lastSync ?? null, error: null };
  const refreshed = new Set();
  const endOf = date => Date.parse(date) + DAY_MS;
  const finalBoundary = date => date < start || (out.cumulativeThrough[date] ?? out.days[date]?.through ?? 0) >= endOf(date);
  async function fetchRows(from, to) {
    if (signal?.aborted) throw new Error('STOPPED');
    const result = await api.teamStats({ start: from, end: to });
    if (!result.ok) throw new Error(result.error?.code ?? 'UPSTREAM');
    const rows = project(result.data);
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
    return rows;
  }
  async function cumulative(date) {
    if (date < start) return [];
    const recent = date >= previousDate(today);
    if (out.cumulative[date] && ((!recent && finalBoundary(date)) || refreshed.has(date))) return out.cumulative[date];
    const rows = await fetchRows(start, date);
    refreshed.add(date);
    return rows;
  }
  try {
    // Walks back from today to tracking start (the loop's `date < start` break), so `days` only caps a run.
    for (let i = 0; i < Math.max(1, days); i++) {
      const date = dateKey(Date.parse(today) - i * DAY_MS);
      if (date < start) break;
      if (i > 1 && out.days[date]?.through >= endOf(date) && out.cumulative[date] && finalBoundary(date) && (previousDate(date) < start || out.cumulative[previousDate(date)] && finalBoundary(previousDate(date)))) continue;
      // Commit one whole day only after all three reads succeed.
      const rows = await fetchRows(date, date);
      const after = await cumulative(date);
      const before = await cumulative(previousDate(date));
      if (date === today) out.intraday = recordEngineDay(out.intraday, date, now, rows, out.days[date], money);
      out.days[date] = { rows, shares: true, fetchedAt: now, through: date === today ? now : Date.parse(date) + DAY_MS };
      out.cumulative[date] = after;
      out.cumulative[previousDate(date)] = before;
      out.cumulativeThrough[date] = Math.min(now, endOf(date));
      out.cumulativeThrough[previousDate(date)] = endOf(previousDate(date));
      await onProgress(out);
    }
    // Days stored before the shares were kept: one read each, once. Only the
    // shares are added, so a closed day's other figures stay as they were.
    for (const date of Object.keys(out.days).filter((d) => d >= start && !out.days[d].shares).sort().reverse()) {
      const fresh = new Map((await fetchRows(date, date)).map((r) => [r.slug, r.stats]));
      const rows = (out.days[date].rows ?? []).map((r) => {
        const { revenueShare, turnoverShare } = fresh.get(r.slug) ?? {};
        return { ...r, stats: { ...r.stats, ...(revenueShare !== undefined && { revenueShare }), ...(turnoverShare !== undefined && { turnoverShare }) } };
      });
      out.days[date] = { ...out.days[date], rows, shares: true };
      await onProgress(out);
    }
    out.lastSync = now;
  } catch (err) {
    // Never echo upstream bodies or arbitrary exception messages into HTML.
    out.error = ['AUTH', 'SHAPE', 'NETWORK', 'CLIENT', 'SERVER', 'STOPPED', 'PARSE'].includes(err.message) ? err.message : 'SYNC_FAILED';
  }
  // Keep everything since tracking start: All time and year to date read it all.
  const oldest = start;
  out.days = Object.fromEntries(Object.entries(out.days).filter(([date]) => date >= oldest));
  out.cumulative = Object.fromEntries(Object.entries(out.cumulative).filter(([date]) => date >= previousDate(oldest)));
  out.cumulativeThrough = Object.fromEntries(Object.entries(out.cumulativeThrough).filter(([date]) => date >= previousDate(oldest)));
  return out;
}
