import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MONEY } from '../src/money.mjs';
import { rateHistory, shareOn, shareAt, withModeStudio, modeStudioUsd } from '../src/rates.mjs';
import { sumSince } from '../src/window.mjs';
import { dailyTable } from '../src/daily.mjs';
import { gameRowsOver } from '../src/insights/span.mjs';
import { hourlySeries } from '../src/insights/conclusions.mjs';

const M = 1_000_000;
const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const row = (share, profit = 100 * M) => ({ slug: 'g', stats: { count: 5, profit, expectedProfit: 40 * M, turnoverShare: 40 * M * share * 0.75 } });
const snapshot = { days: { '2026-11-05': { rows: [row(0.1, -3)] }, '2026-11-06': { rows: [row(0.05)] }, '2026-11-08': { rows: [row(0.05)] } } };
const money = { ...DEFAULT_MONEY, rates: { g: 0.05 }, history: rateHistory(snapshot) };
const CUT = Date.UTC(2026, 10, 6);

test('the history finds the change, whatever the sign of that day\'s profit', () => {
  assert.deepEqual(money.history.g, { steps: [{ from: '2026-11-05', share: 0.1 }, { from: '2026-11-06', share: 0.05 }], last: '2026-11-08' });
  assert.equal(shareOn(money, 'g', '2026-11-01'), 0.1);
  assert.equal(shareOn(money, 'g', '2026-11-07'), 0.05);
  assert.equal(shareOn({ ...money, rates: { g: 0.1 } }, 'g', '2026-11-09'), 0.1, 'past the history it is the current rate');
  assert.equal(shareOn(money, 'unknown', '2026-11-07'), 0.1);
});

test('a rounded share on a day of tiny bets is not a rate change', () => {
  const tiny = { slug: 'g', stats: { profit: 1, expectedProfit: 4001, turnoverShare: 299 } };
  const days = { '2026-11-05': { rows: [row(0.1)] }, '2026-11-06': { rows: [tiny] } };
  assert.deepEqual(rateHistory({ days }).g.steps, [{ from: '2026-11-05', share: 0.1 }]);
});

test('a step arriving at midnight belongs to the day before', () => {
  assert.equal(shareAt(money, 'g')(CUT), 0.1);
  assert.equal(shareAt(money, 'g')(CUT + 1), 0.05);
});

test('every trail view splits a window at the change', () => {
  const s = (ts, profit) => ({ ts, fields: { profit: profit * M, count: 1, turnover: 1 } });
  const trail = [s(CUT - 600_000, 1000), s(CUT, 1100), s(CUT + 600_000, 1200)];
  near(sumSince(trail, 'profit', CUT - 600_000, shareAt(money, 'g')) / M, 15);
  near(gameRowsOver([{ name: 'g' }], { g: trail }, CUT - 600_000, money)[0].profitUsd, 15);
  const hours = hourlySeries([null, trail], 'profit', { now: CUT + 600_000, hours: 2, weights: [null, shareAt(money, 'g')] });
  near(hours[0].value / M, 10);
  near(hours[1].value / M, 5);
  const table = dailyTable({ trails: { g: trail }, games: ['g'], now: CUT + 600_000, boundaryHourUtc: 0, days: 2, weightFor: (slug) => shareAt(money, slug) });
  assert.equal(table.studio, true);
  assert.deepEqual(table.rows.map((r) => Math.round(r.total / M)), [5, 10]);
});

test('a month of mode profit is split by date, and left alone when a day is missing', () => {
  const rows = [{ mode: 'BASE', profit: 300 * M, expectedReturn: 60 * M }, { mode: 'BONUS', profit: -50 * M, expectedReturn: 10 * M }];
  const args = { slug: 'g', money, snapshot, now: Date.UTC(2026, 10, 8, 12) };
  const gameDays = { '2026-11-05': { g: { modes: { BASE: [100 * M, 20 * M] } } } };
  const [base, bonus] = withModeStudio(rows, { ...args, gameDays });
  near(modeStudioUsd(base, money), 20); // 100 at 10%, 200 at 5%
  near(base.studioExpected / M, 4);
  near(modeStudioUsd(bonus, money), -2.5);
  assert.equal(withModeStudio(rows, { ...args, gameDays: {} })[0].studio, undefined);
});
