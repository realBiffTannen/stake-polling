import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colourRanks, gameSeries, daysOf, datesEnding, weekOnWeek, IDLE } from '../src/insights/days.mjs';
import { pnlModel, pnlRows, streakOf, histogram } from '../src/insights/pnl.mjs';
import { trafficModel, trafficRows, onlineHours, gameOnlineHours } from '../src/insights/traffic.mjs';

const money = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };
const H = 3_600_000, DAY = 86_400_000;
const NOW = Date.parse('2026-09-24T12:00:00Z');
const TODAY = '2026-09-24';
const DATES = datesEnding(TODAY, 30);
// gross and expected in dollars; profit is GROSS, as the endpoint reports it.
const row = (slug, name, { turnover, gross = 0, expected = 0, bets = 10, unique = 2 }) =>
  ({ slug, name, stats: { unique, count: bets, turnover: turnover * 1e6, profit: gross * 1e6, expectedProfit: expected * 1e6 } });

// Berry: $1,000 turnover a day, the house wins $50 gross on even days and
// loses $30 on odd ones, expecting $40. Pixel Geyser from 09-20: $100 a day,
// gross -$200 (a big win for a player). 09-10 never synced.
function snapshot() {
  const days = {};
  DATES.forEach((date, i) => {
    if (date === '2026-09-10') return;
    const rows = [row('berry', 'Berry', { turnover: 1000, gross: i % 2 ? -30 : 50, expected: 40, bets: 100, unique: 20 }),
      ...(date >= '2026-09-20' ? [row('pixel-geyser', 'Pixel Geyser', { turnover: 100, gross: -200, expected: 4, bets: 50, unique: 5 })] : [])];
    days[date] = { rows, fetchedAt: date === TODAY ? NOW - 60_000 : Date.parse(`${date}T23:59:00Z`) };
  });
  return { trackingStart: '2026-07-24', days };
}

// ------------------------------------------------------------ days.mjs
test('a game\'s colour rank is its place by 30-day turnover, whatever the page sorts by or the range shows', () => {
  const { all, window } = daysOf({ snapshot: snapshot(), now: NOW, money, days: 7 });
  const ranks = colourRanks(all);
  assert.equal(ranks.get('berry'), 0);
  assert.equal(ranks.get('pixel-geyser'), 1);
  const series = gameSeries(all, window, (g) => g.profit);
  assert.deepEqual(series.map((g) => [g.slug, g.rank, g.slot]), [['berry', 0, 0], ['pixel-geyser', 1, 1]]);
});

test('game series keep null for a missed day and zero for a synced idle day, and sum every field', () => {
  const { all, window } = daysOf({ snapshot: snapshot(), now: NOW, money, days: 30 });
  const [berry, geyser] = gameSeries(all, window, (g) => g.bets);
  assert.equal(berry.daily[DATES.indexOf('2026-09-10')], null);
  assert.equal(geyser.daily[DATES.indexOf('2026-09-01')], 0);
  assert.equal(geyser.before, DATES.indexOf('2026-09-20'));
  assert.equal(geyser.sums.turnover, 500);
  assert.equal(geyser.sums.gross, -1000);
  assert.deepEqual(IDLE, { turnover: 0, bets: 0, players: 0, gross: 0, profit: 0, expected: 0, expectedStudio: 0 });
});

test('week on week gives no relative change against a week that was not positive', () => {
  const days = Array.from({ length: 14 }, (_, i) => ({ measured: true, current: false, v: i < 7 ? -10 : 5 }));
  const w = weekOnWeek(days, (d) => d.v);
  assert.equal(w.value, 5);
  assert.equal(w.prior, -10);
  assert.equal(w.change, null);
});

// ------------------------------------------------------------ pnl
test('studio P/L is the 10% share of the gross win, and expected is the same 10% of turnover times edge', () => {
  const m = pnlModel({ snapshot: snapshot(), now: NOW, money });
  const d21 = m.daily[DATES.indexOf('2026-09-21')];
  // 09-21 is index 26 (even): berry +$50 gross, geyser -$200 gross.
  assert.ok(Math.abs(d21.profit - (50 - 200) * 0.1) < 1e-9);
  assert.ok(Math.abs(d21.expected - (40 + 4) * 0.1) < 1e-9);
  assert.ok(Math.abs(d21.luck - (d21.profit - d21.expected)) < 1e-9);
  assert.ok(Math.abs(d21.margin - (-150 / 1100)) < 1e-9);
  assert.equal(m.daily[DATES.indexOf('2026-09-10')].profit, null, 'a missed day is not a zero');
});

test('the running total, its expectation and the drawdown carry across a missed day', () => {
  const m = pnlModel({ snapshot: snapshot(), now: NOW, money });
  const synced = m.daily.filter((d) => d.measured);
  const total = synced.reduce((a, d) => a + d.profit, 0);
  assert.ok(Math.abs(m.daily.at(-1).running - total) < 1e-9);
  assert.equal(m.daily[DATES.indexOf('2026-09-10')].running, null);
  assert.ok(m.daily.every((d) => d.drawdown === null || d.drawdown <= 0), 'a drawdown is never above the peak');
  assert.ok(Math.abs(m.kpis.window.luck - (m.kpis.window.total - m.kpis.window.expected)) < 1e-9);
  assert.ok(Math.abs(m.daily.at(-1).runningMargin - m.kpis.window.margin) < 1e-9, 'the running margin ends on the window\'s');
});

test('games sort winners first, with luck, margin, edge and their best and worst days', () => {
  const m = pnlModel({ snapshot: snapshot(), now: NOW, money });
  const [berry, geyser] = m.games;
  assert.equal(berry.slug, 'berry');
  assert.equal(geyser.total, -100, 'five days of -$20');
  assert.equal(geyser.down, 5);
  assert.ok(Math.abs(geyser.margin - (-2)) < 1e-9);
  assert.ok(Math.abs(geyser.edge - 0.04) < 1e-9);
  assert.equal(geyser.worst.value, -20);
  assert.equal(geyser.rank, 1, 'colour follows turnover, not P/L');
});

test('month to date takes the roster\'s P/L, and scales its 7.5% expected share back to the studio\'s 10%', () => {
  const rows = [{ name: 'berry', profitUsd: 12, expectedUsd: 7.5 }, { name: 'pixel-geyser', profitUsd: -20, expectedUsd: 0.75 }];
  const m = pnlModel({ snapshot: snapshot(), now: NOW, money, rows });
  assert.equal(m.kpis.month.value, -8);
  assert.ok(Math.abs(m.kpis.month.expected - 11) < 1e-9, '(7.5 + 0.75) / 0.075 * 0.1');
  assert.equal(m.kpis.month.source, 'roster');
});

test('streaks run back from the newest complete day, and a zero or a gap ends them', () => {
  assert.deepEqual(streakOf([5, -1, -2, -3]), { sign: -1, days: 3 });
  assert.deepEqual(streakOf([-1, 4, 2]), { sign: 1, days: 2 });
  assert.equal(streakOf([3, 0]), null);
  assert.deepEqual(streakOf([3, null, 2]), { sign: 1, days: 1 });
});

test('the histogram puts zero on a bin edge, so no bin mixes gains with losses', () => {
  const bins = histogram([-250, -120, -5, 3, 40, 180]);
  assert.ok(bins.some((b) => b.to === 0) && bins.some((b) => b.from === 0));
  assert.equal(bins.reduce((a, b) => a + b.count, 0), 6);
  assert.ok(bins.every((b) => b.to <= 0 || b.from >= 0));
  assert.deepEqual(histogram([]), []);
});

test('P/L hours are the studio share of the trail\'s gross, and today runs from midnight', () => {
  const trail = [];
  let gross = 0;
  for (let ts = Date.parse('2026-09-18T00:00:00Z'); ts <= NOW; ts += 15 * 60_000) { gross += 1_000_000; trail.push({ ts, fields: { profit: String(gross) } }); }
  const m = pnlModel({ now: NOW, money, teamTrail: trail, history: trail });
  assert.ok(Math.abs(m.hours.cells.find((c) => c.day === 1 && c.hour === 5).value - 0.4) < 1e-9, 'four quarter hours of $1 gross at 10%');
  assert.ok(Math.abs(m.kpis.today.value - 48 * 0.1) < 1e-9);
  assert.ok(m.curve.today.length > 1 && m.curve.yesterday.length > 1);
});

test('the P/L rows list every game on every synced day, with gross, share and expected', () => {
  const rows = pnlRows({ snapshot: snapshot(), now: NOW, money, days: 7 });
  const g = rows.find((r) => r.date === '2026-09-21' && r.slug === 'pixel-geyser');
  assert.deepEqual([g.profit, g.gross, g.turnover], [-20, -200, 100]);
  assert.ok(Math.abs(g.expected - 0.4) < 1e-9);
});

// ------------------------------------------------------------ traffic
test('traffic counts bets and player-days per day, with new and returning players and bets per player', () => {
  const m = trafficModel({ snapshot: snapshot(), now: NOW, money });
  const d = m.daily[DATES.indexOf('2026-09-21')];
  assert.equal(d.bets, 150);
  assert.equal(d.players, 25);
  assert.equal(d.perPlayer, 6);
  assert.equal(m.daily[DATES.indexOf('2026-09-10')].bets, null);
  assert.deepEqual(m.games.map((g) => g.slug), ['berry', 'pixel-geyser'], 'biggest by bets');
  assert.equal(m.games[1].total, 250);
  assert.equal(m.games[1].players, 25);
  assert.equal(m.games[1].perPlayer, 10);
});

test('an hour of players online is the mean of its polls with its peak; a missed hour is empty', () => {
  const samples = [];
  for (let ts = Date.parse('2026-09-24T08:00:00Z'); ts < Date.parse('2026-09-24T10:00:00Z'); ts += 10 * 60_000) {
    samples.push({ ts, fields: { onlinePlayers: ts < Date.parse('2026-09-24T09:00:00Z') ? 4 : 10 + ((ts / 600_000) % 2) } });
  }
  const { dates, cells } = onlineHours(samples, { now: NOW, days: 7 });
  assert.equal(dates.at(-1), TODAY);
  const at = (h) => cells.find((c) => c.day === 6 && c.hour === h);
  assert.equal(at(8).value, 4);
  assert.equal(at(9).peak, 11);
  assert.ok(at(9).value > 10 && at(9).value < 11);
  assert.equal(at(7).value, null, 'nobody read it: empty, not zero');
  assert.equal(at(12).inProgress, true);
  assert.equal(cells.find((c) => c.day === 6 && c.hour === 13), undefined, 'an hour not begun has no cell');
});

test('each game\'s last 24 hours of players online, one cell an hour', () => {
  const trail = [{ ts: NOW - 2 * H + 60_000, fields: { onlinePlayers: '3' } }, { ts: NOW - 2 * H + 120_000, fields: { onlinePlayers: '5' } }];
  const { starts, games } = gameOnlineHours({ berry: trail }, { now: NOW });
  assert.equal(starts.length, 24);
  assert.equal(starts.at(-1), NOW);
  const cell = games.berry[21];
  assert.equal(cell.value, 4);
  assert.equal(cell.peak, 5);
  assert.equal(games.berry[20].value, null);
});

test('traffic today compares online now with this time yesterday, and bets with the same hours', () => {
  const online = [], team = [];
  let bets = 0;
  for (let ts = Date.parse('2026-09-22T23:30:00Z'); ts <= NOW; ts += 5 * 60_000) {
    online.push({ ts, fields: { onlinePlayers: ts >= Date.parse('2026-09-24T00:00:00Z') ? 9 : 3 } });
    bets += 2;
    team.push({ ts, fields: { count: String(bets) } });
  }
  const m = trafficModel({ now: NOW, money, online: 9, onlineTrail: online, teamTrail: team, history: { online, team } });
  assert.equal(m.kpis.online.value, 9);
  assert.equal(m.kpis.online.yesterday, 3);
  assert.equal(m.kpis.peak.today.value, 9);
  assert.equal(m.kpis.bets.value, 12 * 12 * 2, 'twelve hours of twelve polls of 2');
  assert.equal(m.kpis.bets.yesterday, 12 * 12 * 2);
  assert.ok(m.curves.online.yesterday.every((p) => p.ts >= Date.parse('2026-09-24T00:00:00Z')), 'yesterday is laid on today\'s clock');
});

test('the traffic rows list bets and players for every game on every synced day', () => {
  const rows = trafficRows({ snapshot: snapshot(), now: NOW, money, days: 7 });
  assert.deepEqual(rows.filter((r) => r.date === '2026-09-21').map((r) => [r.slug, r.bets, r.players]), [['berry', 100, 20], ['pixel-geyser', 50, 5]]);
});

test('an empty snapshot is nulls on both pages, never zeros', () => {
  const p = pnlModel({ snapshot: {}, now: NOW, money });
  assert.equal(p.kpis.window.total, null);
  assert.equal(p.kpis.best, null);
  assert.equal(p.kpis.drawdown, null);
  const t = trafficModel({ snapshot: {}, now: NOW, money });
  assert.equal(t.kpis.window.bets, null);
  assert.equal(t.kpis.online.value, null);
  assert.equal(t.games.length, 0);
});
