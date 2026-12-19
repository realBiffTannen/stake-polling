import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnoverModel, turnoverRows, dayOf, datesEnding, rangeOf, weekdayOf, SLOTS } from '../src/insights/turnover.mjs';

const money = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };
const H = 3_600_000, DAY = 86_400_000;
const NOW = Date.parse('2026-09-24T12:00:00Z'); // a Thursday, half gone
const TODAY = '2026-09-24';
const DATES = datesEnding(TODAY, 30);
const row = (slug, name, usd, { bets = 10, unique = 2 } = {}) => ({ slug, name, stats: { unique, count: bets, turnover: usd * 1e6, profit: 0, expectedProfit: 0 } });

// Berry takes $100 every day; Pixel Geyser arrives on 09-20 at $50 a day;
// 09-10 was never synced; on 09-15 the sync stored a day with no play at all.
function snapshot({ skip = ['2026-09-10'], empty = ['2026-09-15'], today = {} } = {}) {
  const days = {};
  for (const date of DATES) {
    if (skip.includes(date)) continue;
    const rows = empty.includes(date) ? [] : [row('berry', 'Berry', 100), ...(date >= '2026-09-20' ? [row('pixel-geyser', 'Pixel Geyser', 50, { bets: 5 })] : [])];
    days[date] = { rows: date === TODAY && today.rows ? today.rows : rows, fetchedAt: date === TODAY ? (today.fetchedAt ?? NOW - 60_000) : Date.parse(`${date}T23:59:00Z`) };
  }
  return { trackingStart: '2026-07-24', days };
}
const model = (over = {}) => turnoverModel({ snapshot: snapshot(), now: NOW, money, ...over });

test('the range is 7, 14, 30, 60, 90 or 180 days, and anything else is 30', () => {
  assert.equal(rangeOf('7'), 7);
  assert.equal(rangeOf(14), 14);
  assert.equal(rangeOf(60), 60);
  assert.equal(rangeOf(90), 90);
  assert.equal(rangeOf('180'), 180);
  assert.equal(rangeOf('365'), 30);
  assert.equal(rangeOf(null), 30);
  assert.equal(model({ days: 7 }).daily.length, 7);
  assert.equal(model({ days: 7 }).daily.at(-1).date, TODAY);
  assert.equal(model().daily[0].date, '2026-08-26');
});

test('a day the sync never stored is null, a stored day with no play is a measured zero, and money is in dollars', () => {
  const missed = dayOf(snapshot(), '2026-09-10', money, TODAY);
  assert.equal(missed.measured, false);
  assert.equal(missed.turnover, null, 'unmeasured is not zero');
  const quiet = dayOf(snapshot(), '2026-09-15', money, TODAY);
  assert.equal(quiet.measured, true);
  assert.equal(quiet.turnover, 0);
  const played = dayOf(snapshot(), '2026-09-21', money, TODAY);
  assert.equal(played.turnover, 150);
  assert.equal(played.bets, 15);
  assert.equal(played.players, 4);
  assert.equal(played.games.get('pixel-geyser').turnover, 50);
});

test('games are listed biggest first; a quiet synced day is 0 for a game, a missed day null, and days before its first bet are marked', () => {
  const m = model();
  assert.deepEqual(m.games.map((g) => g.slug), ['berry', 'pixel-geyser']);
  const [berry, geyser] = m.games;
  assert.equal(berry.total, 100 * 28, '30 days less the missed one and the empty one');
  assert.equal(berry.daily[DATES.indexOf('2026-09-10')], null);
  assert.equal(berry.daily[DATES.indexOf('2026-09-15')], 0);
  assert.equal(geyser.before, DATES.indexOf('2026-09-20'));
  assert.equal(geyser.firstBet, '2026-09-20');
  assert.equal(berry.slot, 0);
  assert.equal(geyser.slot, 1);
  assert.ok(Math.abs(berry.share + geyser.share - 1) < 1e-9);
  assert.equal(berry.avgBet, 10, '$100 over 10 bets');
  assert.equal(geyser.detail[DATES.indexOf('2026-09-21')].bets, 5);
});

test('only the seven biggest games win a colour slot; the rest share Other', () => {
  const rows = Array.from({ length: 9 }, (_, i) => row(`g${i}`, `Game ${i}`, (i + 1) * 10));
  const snap = { days: { [TODAY]: { rows, fetchedAt: NOW } } };
  const m = turnoverModel({ snapshot: snap, now: NOW, money });
  assert.equal(m.games.filter((g) => g.slot !== null).length, SLOTS);
  assert.deepEqual(m.games.slice(-2).map((g) => g.slot), [null, null]);
  assert.equal(m.games[0].name, 'Game 8');
});

test('the 7-day average leaves today out, and needs three complete days', () => {
  const m = model({ snapshot: snapshot({ today: { rows: [row('berry', 'Berry', 1)] } }) });
  assert.equal(m.daily.at(-1).avg7, null, 'a morning\'s partial day does not bend the line: today has no point');
  assert.ok(Math.abs(m.daily.at(-2).avg7 - m.kpis.pace.value) < 1e-9, 'the line ends on the 7-day pace');
  const thin = turnoverModel({ snapshot: { days: { '2026-09-22': { rows: [row('berry', 'Berry', 10)] }, '2026-09-23': { rows: [row('berry', 'Berry', 20)] } } }, now: NOW, money });
  assert.equal(thin.daily.at(-2).avg7, null, 'two days are not an average');
});

test('the pace is the last 7 complete days against the 7 before', () => {
  const m = model();
  // 09-17..09-23: berry 100, and geyser 50 more from 09-20 -> (3*100 + 4*150) / 7.
  assert.ok(Math.abs(m.kpis.pace.value - 900 / 7) < 1e-9);
  // 09-09..09-16 less 09-10: 09-09, 09-11..09-14, 09-15 (0), 09-16 -> the last 7 complete measured days before.
  assert.ok(Math.abs(m.kpis.pace.prior - 600 / 7) < 1e-9);
  assert.ok(m.kpis.pace.change > 0);
});

test('month to date takes the roster\'s figure, and projects it at the 7-day pace to the month\'s end', () => {
  const rows = [{ name: 'berry', turnoverUsd: 2000 }, { name: 'pixel-geyser', turnoverUsd: 250 }, { name: 'pending', turnoverUsd: null }];
  const m = model({ rows });
  assert.equal(m.month.value, 2250);
  assert.equal(m.month.source, 'roster');
  const left = (Date.parse('2026-10-01T00:00:00Z') - NOW) / DAY;
  assert.ok(Math.abs(m.month.projected - (2250 + m.kpis.pace.value * left)) < 1e-6);
  assert.equal(m.month.labels.length, 30);
  assert.equal(m.month.actual[23], 2250, 'today\'s point is the month figure');
  assert.equal(m.month.actual[24], null, 'nothing drawn ahead of today');
  assert.equal(m.month.actual[9], null, 'the missed day breaks the line');
  assert.ok(Math.abs(m.month.projection.at(-1) - m.month.projected) < 1e-6, 'the dashed line ends on the projection');
  assert.equal(m.month.projection[22], null);
});

test('without a roster figure the month is the snapshot\'s own sum', () => {
  const m = model();
  assert.equal(m.month.source, 'daily sync');
  // Sept 1-24: 22 berry days with play (09-10 missed, 09-15 empty), geyser on 5 of them.
  assert.equal(m.month.value, 22 * 100 + 5 * 50);
});

test('each day ranks every game that played it; a missed day ranks nobody', () => {
  const m = model();
  const at = (date) => DATES.indexOf(date);
  const berry = m.ranks.series.find((s) => s.slug === 'berry');
  const geyser = m.ranks.series.find((s) => s.slug === 'pixel-geyser');
  assert.equal(berry.ranks[at('2026-09-21')], 1);
  assert.equal(geyser.ranks[at('2026-09-21')], 2);
  assert.equal(geyser.ranks[at('2026-09-01')], null, 'not live yet');
  assert.equal(berry.ranks[at('2026-09-10')], null, 'not synced');
  assert.equal(berry.ranks[at('2026-09-15')], null, 'took nothing');
  assert.equal(m.ranks.maxRank, 2);
});

test('the weekday means use complete days only, and say how many each stands on', () => {
  assert.equal(weekdayOf('2026-09-24'), 3, 'Thursday');
  const m = model({ days: 7 });
  const thu = m.weekdays[3];
  assert.equal(thu.value, null, 'today is the only Thursday in 7 days, and it is not complete');
  assert.equal(m.weekdays[0].n, 1);
  assert.equal(m.weekdays[0].value, 150);
});

test('concentration counts effective games: two equal games are two', () => {
  const snap = { days: { [TODAY]: { rows: [row('a', 'A', 50), row('b', 'B', 50)], fetchedAt: NOW } } };
  const m = turnoverModel({ snapshot: snap, now: NOW, money });
  assert.ok(Math.abs(m.concentration.effective - 2) < 1e-9);
  assert.equal(m.concentration.top3, 1);
  assert.equal(turnoverModel({ snapshot: {}, now: NOW, money }).concentration, null);
});

test('without a day report, today comes off the team trail, against the same hours of yesterday only when the trail reaches them', () => {
  const trail = [];
  for (let ts = Date.parse('2026-09-23T00:00:00Z') - 15 * 60_000; ts <= NOW; ts += 15 * 60_000) {
    trail.push({ ts, fields: { turnover: String((trail.length) * 10_000_000) } });
  }
  const m = model({ snapshot: {}, teamTrail: trail });
  assert.equal(m.kpis.today.value, 48 * 10, '48 quarter hours at $10');
  assert.equal(m.kpis.today.yesterday, 48 * 10);
  const short = model({ snapshot: {}, teamTrail: trail.filter((s) => s.ts >= Date.parse('2026-09-23T06:00:00Z')) });
  assert.equal(short.kpis.today.yesterday, null, 'a yesterday the trail does not reach is not compared');
});

test('the hour grid converts to dollars and leaves a missed hour empty', () => {
  const from = Date.parse('2026-09-18T00:00:00Z');
  const trail = [];
  let total = 0;
  for (let ts = from; ts <= NOW; ts += 5 * 60_000) {
    if (ts > Date.parse('2026-09-20T03:00:00Z') && ts < Date.parse('2026-09-20T06:00:00Z')) continue;
    total += 1_000_000;
    trail.push({ ts, fields: { turnover: String(total) } });
  }
  const m = model({ history: trail });
  assert.equal(m.hours.dates[0], '2026-09-18');
  const cell = m.hours.cells.find((c) => c.day === 1 && c.hour === 10);
  assert.equal(cell.value, 12, 'twelve five-minute steps of $1');
  assert.equal(m.hours.cells.find((c) => c.day === 2 && c.hour === 4).value, null, 'the outage hour is empty, not zero');
  assert.ok(m.hours.measured < m.hours.of);
  assert.equal(m.hours.profile.length, 24);
});

test('the fine series: 48 hours by the hour, 12 by the quarter, 3 poll by poll, a missed poll left empty', () => {
  const slot = 150_000;
  const trail = [];
  let total = 0;
  for (let ts = NOW - 4 * DAY; ts <= NOW; ts += slot) {
    if (ts === NOW - 4 * slot) continue; // one missed poll: the reading 10 minutes ago
    total += 1_000_000;
    trail.push({ ts, fields: { turnover: String(total) } });
  }
  const r = model({ history: trail, slotMs: slot }).recent;
  // NOW is on the hour, so the bucket it opens has nothing in it yet and is dropped.
  assert.equal(r.hourly.points.length, 47);
  assert.equal(r.hourly.points[0].value, 24, 'twenty-four polls of $1 in an hour');
  assert.equal(r.hourly.line[0], 24, 'the line is the usual for that hour of the day');
  assert.equal(r.hourly.latest.to, NOW);
  assert.equal(r.quarter.points.length, 47);
  assert.equal(r.quarter.points[0].value, 6);
  assert.equal(r.quarter.line[0], null, 'no trailing mean before two quarters are in');
  assert.equal(r.quarter.line[5], 6);
  assert.equal(r.polls.points.length, 71);
  assert.equal(r.polls.slotMs, slot);
  const values = r.polls.points.map((p) => p.value);
  assert.deepEqual(values.slice(-6), [1, null, null, 1, 1, 1], 'the missed poll and the catch-up after it are both empty, never a double bar');
  assert.equal(r.polls.measured, 69);
  assert.equal(r.polls.of, 71);
  assert.equal(r.polls.latest.value, 1);

  const live = model({ history: trail, slotMs: slot, now: NOW + 60_000 }).recent;
  assert.equal(live.hourly.points.length, 47, 'nothing has arrived in the new hour yet');
  const later = [...trail, { ts: NOW + slot, fields: { turnover: String(total + 2_000_000) } }];
  const filling = model({ history: later, slotMs: slot, now: NOW + slot + 1000 }).recent.hourly.points.at(-1);
  assert.equal(filling.current, true);
  assert.equal(filling.value, 2, 'the hour still filling is drawn, and flagged');

  assert.equal(model({ history: trail, slotMs: 10 * 60_000 }).recent.quarter, null, 'no quarter hours from a ten-minute poll');
  const empty = model().recent;
  assert.equal(empty.hourly.total, null);
  assert.equal(empty.polls.latest, null);
});

test('bet modes split into base play and feature buys by their cost; a mode with no cost is unclassified, never guessed', () => {
  const modeRows = { berry: [{ mode: 'BASE', cost: 1 }, { mode: 'ANTE', cost: 1.25 }, { mode: 'BONUS', cost: 100 }] };
  const modeDays = { berry: {
    '2026-09-22': { BASE: { turnover: 60e6 }, ANTE: { turnover: 10e6 }, BONUS: { turnover: 30e6 } },
    '2026-09-23': { BASE: { turnover: 40e6 }, RETIRED: { turnover: 5e6 } },
    [TODAY]: { BASE: { turnover: 999e6 } },
  } };
  const m = model({ modeRows, modeDays });
  assert.deepEqual(m.modes.rows.map((r) => r.date), ['2026-09-22', '2026-09-23'], 'only rolled-up, complete days');
  assert.deepEqual(m.modes.rows[0], { date: '2026-09-22', base: 70, buys: 30, unclassified: 0 });
  assert.equal(m.modes.rows[1].unclassified, 5);
  assert.ok(Math.abs(m.modes.buyShare - 30 / 145) < 1e-9);
});

test('an empty snapshot is a page of nulls, not zeros', () => {
  const m = turnoverModel({ snapshot: {}, now: NOW, money });
  assert.equal(m.games.length, 0);
  assert.equal(m.kpis.window.total, null);
  assert.equal(m.kpis.best, null);
  assert.equal(m.kpis.avgBet, null);
  assert.ok(m.daily.every((d) => d.turnover === null));
});

test('a sync that stopped fetching today is flagged stale', () => {
  assert.equal(model().stale, false);
  assert.equal(model({ snapshot: snapshot({ today: { fetchedAt: NOW - 2 * H } }) }).stale, true);
});

test('the flat rows list every game on every synced day of the range, biggest first within a day', () => {
  const rows = turnoverRows({ snapshot: snapshot(), now: NOW, money, days: 7 });
  assert.equal(rows[0].date, '2026-09-18');
  const d21 = rows.filter((r) => r.date === '2026-09-21');
  assert.deepEqual(d21.map((r) => r.slug), ['berry', 'pixel-geyser']);
  assert.equal(rows.at(-1).current, true);
});

test('the 90-day and six-month ranges read the whole synced history', () => {
  const long = datesEnding(TODAY, 180);
  const days = Object.fromEntries(long.map((date) => [date, { rows: [row('berry', 'Berry', 10)], fetchedAt: Date.parse(`${date}T23:59:00Z`) }]));
  const snap = { trackingStart: '2026-03-01', days };
  const six = turnoverModel({ snapshot: snap, now: NOW, money, days: 180 });
  assert.equal(six.daily.length, 180);
  assert.equal(six.daily.filter((d) => d.measured).length, 180, 'every stored day, the first of them 179 days back, is measured');
  assert.equal(six.daily[0].date, long[0]);
  assert.equal(turnoverModel({ snapshot: snap, now: NOW, money, days: 90 }).daily.length, 90);
  assert.equal(turnoverRows({ snapshot: snap, now: NOW, money, days: 90 }).length, 90);
});

test('year to date and all time resolve to their day counts from tracking start', async () => {
  const { periodOf } = await import('../src/insights/days.mjs');
  const now = Date.parse('2026-11-22T12:00:00Z');
  assert.deepEqual(periodOf('ytd', { now }), { key: 'ytd', days: 326 }, '1 January to 22 November, both days counted');
  assert.deepEqual(periodOf('mtd', { now }), { key: 'mtd', days: 22 }, '1 November to 22 November, both days counted');
  assert.deepEqual(periodOf('mtd', { now: Date.parse('2026-11-01T03:00:00Z') }), { key: 'mtd', days: 1 }, 'the 1st is a one-day month');
  assert.deepEqual(periodOf('all', { now, trackingStart: '2026-07-24' }), { key: 'all', days: 122 });
  assert.deepEqual(periodOf('90', { now }), { key: 90, days: 90 });
  assert.equal(periodOf('all', { now, trackingStart: '2026-12-01' }).days, 1, 'a tracking start in the future is not negative');
});
