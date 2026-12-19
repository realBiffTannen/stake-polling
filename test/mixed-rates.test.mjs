import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MONEY, ratesOf, shareFor, moneyFor, studioUsd, expectedUsd } from '../src/money.mjs';
import { teamStudioTrail } from '../src/studio.mjs';
import { todayModel } from '../src/insights/today.mjs';
import { settlement } from '../src/insights/settlement.mjs';
import { dayOf } from '../src/insights/days.mjs';
import { syncDaily } from '../src/insights/sync.mjs';
import { buildState } from '../src/tui/state.mjs';
import { buildSummary } from '../src/summary.mjs';

const M = 1_000_000;
const money = { ...DEFAULT_MONEY, rates: { ten: 0.1, five: 0.05 } };
const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const now = Date.UTC(2026, 10, 30, 2);
const midnight = Date.UTC(2026, 10, 30);

test('each game converts at its own rate, and an unknown game at the configured one', () => {
  assert.deepEqual(ratesOf([{ slug: 'a', stats: { rate: 500 } }, { slug: 'b', stats: {} }]), { a: 0.05 });
  assert.equal(shareFor(money, 'five'), 0.05);
  assert.equal(shareFor(money, 'other'), 0.1);
  near(moneyFor(money, 'five').expectedShare, 0.0375);
});

test('a reported share beats rate x gross, because a rate can change mid-month', () => {
  near(studioUsd({ profit: 2000 * M, revenueShare: 150 * M, rate: 500 }, money, 0.05), 150);
  near(studioUsd({ profit: 2000 * M }, money, 0.05), 100);
  assert.equal(studioUsd({ profit: null }, money, 0.05), null);
  near(expectedUsd({ expectedProfit: 100 * M, turnoverShare: 5 * M }, money, 0.05), 5);
});

test('the roster rows and lifetime use reported shares', () => {
  const entry = { slug: 'five', name: 'Five', stats: { turnover: 9000 * M, profit: 2000 * M, expectedProfit: 100 * M, revenueShare: 150 * M, turnoverShare: 5 * M, rate: 500 } };
  const state = buildState({ roster: { data: [entry] }, lifetime: { data: [entry] } }, {}, now, { money: DEFAULT_MONEY });
  near(state.rows[0].profitUsd, 150);
  near(state.rows[0].expectedUsd, 5);
  near(state.lifetimeGames.five.profitUsd, 150);
  assert.equal(state.money.rates.five, 0.05);
});

test('a missed balance read is bridged, never filled with gross x share', () => {
  const t = teamStudioTrail([{ ts: 1, fields: { profit: 100, position: 7, carry: 2 } }, { ts: 2, fields: { profit: 200 } }], money);
  assert.equal(t[0].fields.studio, 5);
  assert.equal(t[1].fields.studio, undefined);
  assert.equal(teamStudioTrail([{ ts: 1, fields: { profit: 100 } }], money)[0].fields.studio, 10);
});

const at = (h, profit, extra = {}) => ({ ts: midnight + h * 3_600_000, fields: { count: 10 + h, turnover: (1000 + h) * M, profit: profit * M, ...extra } });
const teamTrail = [at(0, 1000, { position: 80 * M, carry: 0 }), at(0.25, 1300, { position: 100 * M, carry: 0 })];

test('today follows the balance, and its hours and games use each rate', () => {
  const gameTrails = { ten: [at(0, 500), at(0.25, 600)], five: [at(0, 500), at(0.25, 700)] };
  const m = todayModel({ now, money, rows: [{ name: 'ten' }, { name: 'five' }], teamTrail, gameTrails });
  near(m.kpis.profit.value, 20); // the flat 10% said 30
  near(m.curve.today.at(-1).value, 20);
  near(m.hours[0].profitUsd, 20);
  near(m.games.find((g) => g.slug === 'five').profitUsd, 10);
  near(m.kpis.rtp.value, (1 - 300 / 0.25) * 100); // RTP stays gross
});

test('settlement sums the reported shares and leaves no residual', () => {
  const rows = [{ slug: 'ten', stats: { profit: 1000 * M, revenueShare: 100 * M } }, { slug: 'five', stats: { profit: 1000 * M, revenueShare: 70 * M } }];
  const s = settlement({ balance: { position: 170 * M, expectedProfit: 0, carry: 0 }, rows, teamTrail, money, now });
  near(s.studioMonth, 170);
  assert.equal(s.residual, 0);
  assert.equal(s.rateSource, 'reported');
  near(s.today, 20);
});

test('a synced day uses its reported shares, else the game rate', () => {
  const snapshot = { days: { '2026-11-01': { rows: [
    { slug: 'five', stats: { turnover: M, profit: 100 * M, expectedProfit: 40 * M, revenueShare: 10 * M, turnoverShare: 3 * M } },
    { slug: 'ten', stats: { turnover: M, profit: 100 * M, expectedProfit: 40 * M } }] } } };
  const d = dayOf(snapshot, '2026-11-01', money);
  near(d.games.get('five').profit, 10);
  near(d.games.get('five').expectedStudio, 4);
  near(d.games.get('ten').profit, 10);
  near(d.games.get('ten').expectedStudio, 4);
});

test('the sync adds shares to stored days once, and changes nothing else on them', async () => {
  let calls = 0;
  const stats = { unique: 1, count: 9, turnover: 9, profit: 9, expectedProfit: 9, revenueShare: 4, turnoverShare: 3 };
  const api = { teamStats: async () => { calls++; return { ok: true, data: [{ slug: 'a', name: 'A', stats }] }; } };
  const opts = { api, now, trackingStart: '2026-11-20' };
  const first = await syncDaily(opts);
  const old = first.days['2026-11-22'];
  delete old.shares;
  old.rows = [{ slug: 'a', name: 'A', stats: { unique: 1, count: 5, turnover: 5, profit: 5, expectedProfit: 5 } }];
  const second = await syncDaily({ ...opts, previous: first });
  assert.equal(second.error, null);
  assert.deepEqual(second.days['2026-11-22'].rows[0].stats, { unique: 1, count: 5, turnover: 5, profit: 5, expectedProfit: 5, revenueShare: 4, turnoverShare: 3 });
  const before = calls;
  await syncDaily({ ...opts, previous: second });
  const steady = calls - before;
  calls = 0;
  await syncDaily({ ...opts, previous: second });
  assert.equal(calls, steady);
});

test('the running log records studio P/L at each rate', () => {
  const trails = { games: { ten: [at(0, 500), at(0.25, 600)], five: [at(0, 500), at(0.25, 700)] } };
  near(buildSummary(trails, [], { from: midnight, to: now, money }).studioProfit / M, 20);
});
