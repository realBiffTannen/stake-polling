import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareRateOf, studioRaw, reconcileMonth, withStudio, withAccrued, gameShare, summaryStudioUsd } from '../src/accounting.mjs';
import { buildState, rosterTotals } from '../src/tui/state.mjs';
import { sumSince } from '../src/window.mjs';
import { normalise } from '../src/poll/poller.mjs';
import { pnlByGame } from '../src/insights/conclusions.mjs';

const money = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const M = 60_000;
const T0 = Date.parse('2026-11-15T00:00:00Z');

// A month in which Neon moved from the 10% revenue share to the 5% split:
// $20,000 gross at 10% ($2,000), then $20,000 at 5% ($1,000). Berry stayed on 10%.
const roster = [
  { name: 'Berry', slug: 'berry', stats: { count: 10, turnover: 500_000_000_000, profit: 30_000_000_000, revenueShare: 3_000_000_000, rate: 1000 } },
  { name: 'Neon', slug: 'neon', stats: { count: 10, turnover: 500_000_000_000, profit: 40_000_000_000, revenueShare: 3_000_000_000, rate: 500 } },
];
const balance = { position: 5_000_000_000, carry: -1_000_000_000, expectedProfit: 0 }; // month: $6,000

test('a game earns at its current rate; without one, its booked ratio; without either, the configured share', () => {
  assert.equal(shareRateOf({ rate: 500, profit: 1, revenueShare: 1 }, money), 0.05);
  close(shareRateOf({ profit: 40_000_000_000, revenueShare: 3_000_000_000 }, money), 0.075);
  assert.equal(shareRateOf({ profit: 10 }, money), 0.1);
});

test('a row\'s studio cut is what the account booked, not gross x a flat 10%', () => {
  assert.equal(studioRaw(roster[1], money), 3_000_000_000);
  assert.equal(studioRaw({ profit: 1_000_000, rate: 500 }, money), 50_000);
  assert.equal(studioRaw({ profit: null }, money), null);
});

test('the month reconciles to the account; the per-game cuts that miss it leave an explicit adjustment', () => {
  const r = reconcileMonth({ balance, rows: roster, money });
  close(r.accountUsd, 6000);
  close(r.attributedUsd, 6000);
  close(r.adjustmentUsd, 0);
  assert.equal(r.reconciled, true);
  assert.equal(r.source, 'account');
  const off = reconcileMonth({ balance: { position: 6_500_000_000, carry: 0 }, rows: roster, money });
  close(off.studioUsd, 6500, 1e-6);
  close(off.adjustmentUsd, 500);
  assert.equal(off.reconciled, false);
});

test('without a balance the month falls back to the per-game cuts, and says so', () => {
  const r = reconcileMonth({ balance: null, rows: roster, money });
  close(r.studioUsd, 6000);
  assert.equal(r.source, 'roster');
  assert.equal(r.adjustmentUsd, null);
});

test('an interval\'s studio P/L is the change in the booked cut, across a change of revenue model', () => {
  const trail = [
    { ts: T0, fields: { profit: 0, revenueShare: 0 } },
    { ts: T0 + M, fields: { profit: 1_000_000, revenueShare: 100_000 } }, // at 10%
    { ts: T0 + 2 * M, fields: { profit: 2_000_000, revenueShare: 150_000 } }, // at 5%
  ];
  const booked = withStudio(trail, 0.05);
  assert.equal(sumSince(booked, 'studio', T0), 150_000);
  assert.equal(sumSince(booked, 'studio', T0 + M), 50_000);
});

test('a reading from before revenueShare was recorded falls back to gross x the game\'s current rate', () => {
  const trail = [
    { ts: T0, fields: { profit: 0 } },
    { ts: T0 + M, fields: { profit: 1_000_000 } },
    { ts: T0 + 2 * M, fields: { profit: 2_000_000, revenueShare: 50_000 } },
    { ts: T0 + 3 * M, fields: { profit: 3_000_000, revenueShare: 100_000 } },
  ];
  assert.equal(sumSince(withStudio(trail, 0.05), 'studio', T0), 50_000 + 50_000 + 50_000);
});

test('the team trail\'s booked P/L is position minus carry at each reading', () => {
  const [a, b] = withAccrued([{ ts: 1, fields: { position: 5, carry: -1 } }, { ts: 2, fields: { position: 7 } }]);
  assert.equal(a.fields.accrued, 6);
  assert.equal(b.fields.accrued, undefined, 'a reading without carry is stepped over');
});

test('a game\'s modes over the month split its booked cut; over a recent span, its current rate applies', () => {
  const row = { profit: 40_000_000_000, revenueShare: 3_000_000_000, shareRate: 0.05 };
  close(gameShare(row, money, { month: true }), 0.075);
  assert.equal(gameShare(row, money), 0.05);
});

test('a summary window shows the booked total, and an old entry without one falls back', () => {
  assert.equal(summaryStudioUsd({ studio: 2_500_000, profit: 99_000_000 }, money), 2.5);
  close(summaryStudioUsd({ profit: 10_000_000 }, money), 1);
});

test('the poller records each game\'s booked cut and rate, and the team\'s balance', () => {
  const out = normalise({ roster, games: [], balance });
  assert.equal(out.games.neon.revenueShare, 3_000_000_000);
  assert.equal(out.games.neon.rate, 500);
  assert.equal(out.team.revenueShare, 6_000_000_000);
  assert.equal(out.team.position, 5_000_000_000);
  assert.equal(out.team.carry, -1_000_000_000);
});

test('end to end: the dashboard\'s month P/L is the account page\'s, and each game shows its booked cut', () => {
  const state = buildState({ roster: { data: roster }, balance: { data: balance }, meta: {} }, { games: {} }, T0, { money, pollMinutes: 2.5 });
  close(rosterTotals(state).profit, 6000);
  const neon = state.rows.find((r) => r.name === 'neon');
  close(neon.profitUsd, 3000, 1e-6); // gross x 10% would have said $4,000
  assert.equal(neon.shareRate, 0.05);
  close(state.account.studioUsd, 6000);
});

test('end to end: an account adjustment is carried into the totals, so they always equal the account', () => {
  const state = buildState({ roster: { data: roster }, balance: { data: { position: 5_250_000_000, carry: -1_000_000_000 } }, meta: {} }, { games: {} }, T0, { money, pollMinutes: 2.5 });
  close(rosterTotals(state).profit, 6250);
  close(state.account.adjustmentUsd, 250);
  const rows = [...state.rows, { name: 'account-adjustment', label: 'Account adjustment', profitUsd: state.account.adjustmentUsd }];
  assert.match(pnlByGame(rows).headline, /Net \+\$6,250\.00/);
});
