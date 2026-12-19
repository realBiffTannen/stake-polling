import test from 'node:test';
import assert from 'node:assert/strict';
import { syncDaily } from '../src/insights/sync.mjs';
import { engineDay } from '../src/insights/engine-day.mjs';
import { todayModel } from '../src/insights/today.mjs';
import { pnlModel } from '../src/insights/pnl.mjs';
import { trafficModel } from '../src/insights/traffic.mjs';
import { turnoverModel } from '../src/insights/turnover.mjs';
import { settlement } from '../src/insights/settlement.mjs';
import { DEFAULT_MONEY as money } from '../src/money.mjs';

const date = '2026-12-01', start = Date.parse(date), minute = 60_000;
const row = (slug, count, profit, revenueShare) => ({ slug, name: slug,
  stats: { count, turnover: count * 1e6, profit: profit * 1e6, revenueShare: revenueShare * 1e6, expectedProfit: 1e6, unique: 1, rate: 500 } });
const sync = (previous, now, data) => syncDaily({ previous, now, trackingStart: '2026-11-30', money, days: 1,
  api: { teamStats: async () => ({ ok: true, data }) } });

test('the day report reconciles across charts, including the first poll and signed corrections', async () => {
  const first = await sync({}, start + minute, [row('a', 20, 100, 7)]);
  const now = start + 4 * minute;
  const snapshot = await sync(first, now, [row('a', 25, 1, 0.1), row('b', 6, -20, -1)]);
  const opts = { snapshot, now, money, teamTrail: [{ ts: start, fields: { position: 100 } }, { ts: now, fields: { position: 200 } }] };
  const home = todayModel(opts);
  assert.equal(home.kpis.profit.value, -0.9);
  assert.equal(home.kpis.turnover.value, 31);
  assert.equal(home.kpis.bets.value, 31);
  assert.equal(home.curve.today.at(-1).value, -0.9);
  assert.deepEqual(home.games.map((g) => g.profitUsd), [0.1, -1]);
  assert.equal(home.hours[0].profitUsd, -0.9);
  assert.equal(home.hours[0].bets, 31);
  assert.equal(home.hours[0].turnoverUsd, 31);
  assert.deepEqual(pnlModel(opts).curve, { from: start, ...home.curve });
  assert.equal(pnlModel(opts).daily.at(-1).profit, home.kpis.profit.value);
  assert.equal(turnoverModel(opts).kpis.today.value, 31);
  assert.equal(trafficModel(opts).curves.bets.today.at(-1).value, 31);
  assert.equal(settlement(opts).today, -0.9);
});

test('late first reports cover the day, outages leave hours empty and retries do not duplicate changes', async () => {
  const late = start + 90 * minute, now = late + 120 * minute;
  const first = await sync({}, late, [row('a', 500, -20, -1)]);
  const again = await sync(first, late, [row('a', 500, -20, -1)]);
  const snapshot = await sync(again, now, [row('a', 600, -30, -2)]);
  const report = engineDay(snapshot, now);
  assert.deepEqual(report.curves('profitUsd').today.map((p) => p.value), [0, null, -1, null, -2]);
  assert.ok(report.hours.every((h) => h.bets === null));
  const tomorrow = now + 86_400_000;
  const next = engineDay(await sync(snapshot, tomorrow, []), tomorrow);
  assert.equal(next.metric('bets').value, 0);
  assert.equal(next.metric('bets').yesterday, 600);
  assert.equal(next.curves('profitUsd').yesterday.at(-1).value, -2);
});

test('an existing daily cache supplies the end point without inventing hourly history', () => {
  const now = start + 5 * 3_600_000;
  const snapshot = { days: { [date]: { fetchedAt: now, rows: [row('a', 30, 60, 4)] } } };
  assert.equal(engineDay(snapshot, now).curves('profitUsd').today.at(-1).value, 4);
  assert.equal(engineDay(snapshot, now).hours[4].profitUsd, null);
  assert.equal(engineDay(snapshot, start), null);
  assert.equal(engineDay(snapshot, now + 86_400_000), null);
});
