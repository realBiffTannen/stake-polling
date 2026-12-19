import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MONEY } from '../src/money.mjs';
import { planPlayers, foldPlayers, playerRows, MAX_GAP_MS, LAG_MS, MAX_LAG_MS, SETTLE_MS } from '../src/poll/players.mjs';
import { pendingGameDays, syncGameDays } from '../src/insights/gamedays.mjs';
import { sessionsOf, sessionAverages, topPlayersModel, playerModel } from '../src/insights/top-players.mjs';
import { renderPlayers, renderPlayer, duration } from '../src/web/views/players.mjs';

const M = 1_000_000, MIN = 60_000, POLL = 2.5 * MIN;
const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const T0 = Date.UTC(2026, 10, 30, 12);
const lists = (rows, playerCount = Object.keys(rows).length) => ({ stats: [{ mode: 'BASE', profit: 5, expectedReturn: 2 }],
  players: { playerCount, players: { turnover: Object.entries(rows).map(([player, [betCount, turnover, studioProfit]]) => ({ player, betCount, turnover, studioProfit })), bets: [] } } });
const step = (state, now, counts, responses, dayCounts = {}) => {
  const plan = planPlayers({ state, now, counts, dayCounts });
  return { plan, ...foldPlayers({ plan, responses }) };
};

test('the first reading is a baseline, then only new play counts', () => {
  const a = step(null, T0, { g: 10, quiet: 4 }, { g: lists({ p1: [10, 100, 5] }) }, { g: 10, quiet: 0 });
  assert.deepEqual(a.plan.read, ['g']);
  assert.deepEqual(a.events, []);
  const idle = step(a.state, T0 + POLL, { g: 10, quiet: 4 }, {});
  assert.deepEqual(idle.plan.read, [], 'a quiet roster costs no requests');
  const b = step(idle.state, T0 + 2 * POLL, { g: 13, quiet: 5 }, { g: lists({ p1: [12, 130, 6], p2: [1, 9, 1] }), quiet: lists({ p1: [1, 7, 2] }) });
  assert.deepEqual(b.events, [['p1', 'g', 2, 30, 1], ['p2', 'g', 1, 9, 1], ['p1', 'quiet', 1, 7, 2]]);
  const c = step(b.state, T0 + 2 * POLL + LAG_MS + 1 - POLL, b.state.counts, {});
  assert.ok(c.plan.read.includes('g'), 'still read while the lists catch up');
});

test('a player new to a partial list is a baseline, not a day of play at once', () => {
  const a = step(null, T0, { g: 10 }, { g: lists({ p1: [10, 100, 5] }, 40) });
  const b = step(a.state, T0 + POLL, { g: 12 }, { g: lists({ p1: [11, 110, 6], p9: [500, 900, 9] }, 41) });
  assert.deepEqual(b.events.map((e) => e[0]), ['p1']);
  const c = step(b.state, T0 + 2 * POLL, { g: 13 }, { g: lists({ p9: [501, 901, 9] }, 41) });
  assert.deepEqual(c.events, [['p9', 'g', 1, 1, 0]]);
});

test('a failed read loses nothing, a failed baseline invents nothing', () => {
  const a = step(null, T0, { g: 10 }, { g: null });
  assert.deepEqual(step(a.state, T0 + POLL, { g: 11 }, { g: lists({ p1: [11, 110, 6] }) }).events, []);
  const ok = step(null, T0, { g: 10 }, { g: lists({ p1: [10, 100, 5] }) });
  const failed = step(ok.state, T0 + POLL, { g: 11 }, { g: null });
  assert.deepEqual(step(failed.state, T0 + 2 * POLL, { g: 12 }, { g: lists({ p1: [12, 120, 6] }) }).events, [['p1', 'g', 2, 20, 1]]);
});

test('an outage starts a new baseline but keeps the tracking start, and midnight starts the lists again', () => {
  const a = step(null, T0, { g: 10 }, { g: lists({ p1: [10, 100, 5] }) });
  const late = step(a.state, T0 + MAX_GAP_MS + 1, { g: 90 }, { g: lists({ p1: [90, 900, 5] }) });
  assert.deepEqual(late.events, []);
  assert.equal(late.state.since, T0);
  const eve = Date.UTC(2026, 10, 30, 23, 59);
  const n = step(null, eve, { g: 10 }, { g: lists({ p1: [10, 100, 5] }) });
  assert.deepEqual(step(n.state, eve + POLL, { g: 2 }, { g: lists({ p1: [2, 20, 1] }) }).events, [['p1', 'g', 2, 20, 1]]);
});

const behind = (rows, total, played) => { const r = lists(rows); r.players.totalBetCount = total; r.stats = [{ mode: 'BASE', count: played }]; return r; };

test('a baseline from a late list does not book old bets as new play', () => {
  const a = step(null, T0, { g: 50 }, { g: behind({ p1: [30, 300, 5] }, 30, 50) });
  assert.equal(a.state.games.g.floor, 50);
  const bump = step(a.state, T0 + POLL, { g: 51 }, { g: behind({ p1: [40, 400, 5] }, 40, 51) });
  assert.deepEqual(bump.events, []);
  const caught = step(bump.state, T0 + 2 * POLL, { g: 52 }, { g: behind({ p1: [51, 510, 5] }, 51, 52) });
  assert.deepEqual(caught.events, []);
  assert.equal(caught.state.games.g.floor, undefined);
  assert.deepEqual(step(caught.state, T0 + 3 * POLL, { g: 52 }, { g: behind({ p1: [52, 520, 5] }, 52, 52) }).events, [['p1', 'g', 1, 10, 0]]);
});

test('a list that never catches up stops holding tracking back', () => {
  let r = step(null, T0, { g: 50 }, { g: behind({ p1: [30, 300, 5] }, 30, 50) });
  assert.ok(planPlayers({ state: r.state, now: T0 + POLL, counts: { g: 50 } }).read.includes('g'), 'it is read while it settles');
  for (let now = T0 + POLL; now < T0 + SETTLE_MS; now += POLL) {
    r = step(r.state, now, { g: 50 }, { g: behind({ p1: [30, 300, 5] }, 30, 50) });
    assert.deepEqual(r.events, []);
  }
  r = step(r.state, T0 + SETTLE_MS, { g: 52 }, { g: behind({ p1: [32, 320, 5] }, 32, 52) });
  assert.deepEqual(r.events, [['p1', 'g', 2, 20, 0]]);
});

test('a short game is read for an hour, then its next visit counts in full', () => {
  const short = (bets, played) => behind({ p1: [bets, bets * 10, 5] }, bets, played);
  let s = step(null, T0, { g: 10 }, { g: short(10, 10) }).state;
  s = step(s, T0 + POLL, { g: 11 }, { g: short(10, 11) }).state;
  let now = T0 + POLL, reads = 0;
  while (now < T0 + POLL + MAX_LAG_MS) { now += POLL; const r = step(s, now, { g: 11 }, { g: short(10, 11) }); reads += r.plan.read.length; s = r.state; }
  assert.equal(reads, MAX_LAG_MS / POLL);
  const gone = step(s, now + POLL, { g: 11 }, {});
  assert.deepEqual(gone.plan.read, []);
  assert.deepEqual(step(gone.state, now + 2 * POLL, { g: 14 }, { g: short(13, 14) }).events, [['p1', 'g', 3, 30, 0]]);
});

test('coverage sets tracked bets beside the studio\'s, across a month reset and a lagging count', () => {
  let r = step(null, T0, { g: 1000 }, { g: lists({ p1: [10, 100, 5] }) });
  assert.deepEqual(r.state.cover, { studio: 0, tracked: 0 });
  r = step(r.state, T0 + POLL, { g: 1010 }, { g: lists({ p1: [14, 140, 5] }) });
  assert.deepEqual(r.state.cover, { studio: 10, tracked: 4 });
  r = step(r.state, T0 + 2 * POLL, { g: 1009 }, { g: lists({ p1: [14, 140, 5] }) });
  assert.equal(r.state.cover.studio, 10);
  r = step(r.state, T0 + 3 * POLL, { g: 3 }, { g: lists({ p1: [14, 140, 5] }) });
  assert.equal(r.state.cover.studio, 13);
  const { cover, ...old } = r.state;
  assert.deepEqual(step(old, T0 + 4 * POLL, { g: 5 }, { g: lists({ p1: [16, 160, 5] }) }).state.cover, { studio: 2, tracked: 2 });
});

test('a replica that steps back is never counted twice', () => {
  let r = step(null, T0, { g: 10 }, { g: behind({ p1: [10, 100, 5] }, 10, 10) });
  r = step(r.state, T0 + POLL, { g: 15 }, { g: behind({ p1: [15, 150, 5] }, 15, 15) });
  assert.equal(r.events[0][2], 5);
  r = step(r.state, T0 + 2 * POLL, { g: 15 }, { g: behind({ p1: [10, 100, 5] }, 10, 15) });
  assert.deepEqual(r.events, []);
  assert.deepEqual(step(r.state, T0 + 3 * POLL, { g: 15 }, { g: behind({ p1: [15, 150, 5] }, 15, 15) }).events, []);
});

test('ids that are not plain tokens are dropped', () => {
  assert.deepEqual(Object.keys(playerRows(lists({ ok1: [1, 1, 1], '<b>': [1, 1, 1] })).rows), ['ok1']);
});

const money = { ...DEFAULT_MONEY, rates: { five: 0.05, ten: 0.1 } };
const ev = (min, slug, bets, turnover, gross = 0, player = 'p1') => ({ ts: T0 + min * MIN, player, slug, bets, turnover: turnover * M, gross: gross * M });

test('sessions span games, split on a 30-minute break, and leave live ones out of averages', () => {
  const events = [ev(0, 'five', 10, 20, 100), ev(10, 'ten', 30, 20, 100), ev(42.5, 'ten', 5, 50), ev(200, 'ten', 1, 1)];
  const s = sessionsOf(events, { now: T0 + 201 * MIN, pollMs: POLL, money });
  assert.equal(s.length, 3);
  assert.equal(s[0].live, true);
  const first = s[2];
  assert.equal(first.durationMs, 12.5 * MIN);
  assert.deepEqual(first.games.map((g) => [g.slug, g.bets]), [['five', 10], ['ten', 30]]);
  near(first.avgBet, 1);
  near(first.studio, 15); // 5 + 10, each game at its own rate
  const avg = sessionAverages(s);
  assert.equal(avg.sessions, 2);
  assert.equal(avg.live, 1);
  near(avg.durationMs, 7.5 * MIN);
  near(avg.bets, 22.5);
  near(avg.turnover, 45);
  near(avg.avgBet, 2);
  assert.equal(sessionAverages([]).durationMs, null);
  assert.equal(sessionsOf([ev(0, 'ten', 1, 1), ev(32, 'ten', 1, 1)], { now: T0 + 999 * MIN, pollMs: POLL, money }).length, 1);
});

const day = (players, count) => ({ count, through: T0, complete: true, players, modes: {} });
const gameDays = {
  '2026-11-20': { five: day({ p1: [10, 100 * M, 40 * M] }, 10) },
  '2026-11-24': { ten: day({ p1: [10, 300 * M, 40 * M], p2: [5, 5 * M, 0] }, 20) },
  '2026-11-30': { ten: day({ p1: [20, 400 * M, -10 * M] }, 20) },
};
const snapshot = { trackingStart: '2026-07-25', days: Object.fromEntries(Object.entries(gameDays).map(([d, g]) =>
  [d, { rows: Object.entries(g).map(([slug, x]) => ({ slug, stats: { count: x.count } })) }])) };

test('players rank by turnover, with return days, the gap between them, and dated shares', () => {
  const m = topPlayersModel({ gameDays, snapshot, events: [], now: T0, money, from: '2026-11-01', pollMs: POLL });
  const [p1, p2] = m.players;
  assert.deepEqual([p1.id, p1.activeDays, p1.returns, p1.everyDays, p1.games, p2.id, p2.returns, p2.everyDays], ['p1', 3, 2, 5, 2, 'p2', 0, null]);
  near(p1.avgBet, 20);
  near(p1.studio, 5);
  near(p1.playerResult, -70);
  assert.equal(m.returning, 1);
  assert.deepEqual([m.coverage.wanted, m.coverage.read], [3, 3]);
  near(m.coverage.bets, 45 / 50);
  assert.equal(topPlayersModel({ gameDays, snapshot, now: T0, money, from: '2026-11-25', pollMs: POLL }).players.length, 1);
  assert.equal(playerModel({ id: 'nobody', gameDays, events: [], now: T0, money, pollMs: POLL }), null);
});

test('the pages list players and drill down to sessions and games', () => {
  const state = { now: T0 + 300 * MIN, money, pollMinutes: 2.5, rows: [{ name: 'five', label: 'Five Alive' }], titles: [], meta: {}, dailySnapshot: snapshot,
    players: { gameDays, events: [ev(0, 'five', 10, 20)], since: T0 - 60 * MIN, cover: { studio: 40, tracked: 10 } } };
  const list = String(renderPlayers({ state, days: '30' }));
  assert.match(list, /href="\/players\/p1"/);
  assert.match(list, /every 5\.0 days/);
  assert.match(list, /2m 30s/);
  assert.match(list, /Sessions hold 25%/);
  const one = String(renderPlayer({ state, id: 'p1' }));
  assert.match(one, /Recent sessions/);
  assert.match(one, /Five Alive/);
  assert.match(one, /11:57Z/);
  assert.doesNotMatch(one + list, /ZZ/);
  assert.equal(renderPlayer({ state, id: 'nobody' }), null);
  assert.equal(duration(3_900_000), '1h 05m 00s');
  assert.equal(duration(null), '-');
});

test('the backfill reads each game-day once, and carries on after a failure', async () => {
  const now = Date.UTC(2026, 11, 5);
  const store = {}, saved = [];
  let calls = 0, failAt = 2;
  const api = { gameStats: async (slug, range) => {
    assert.equal(range.start, range.end);
    return ++calls === failAt ? { ok: false, error: { code: 'SERVER' } } : { ok: true, data: lists({ p1: [1, 1, 1] }) };
  } };
  const run = () => syncGameDays({ api, snapshot, gameDays: store, now, save: async (date) => saved.push(date) });
  assert.deepEqual(await run(), { done: 1, left: 2, error: 'SERVER' });
  failAt = 0;
  assert.deepEqual(await run(), { done: 2, left: 0, error: null });
  assert.deepEqual(saved, ['2026-11-30', '2026-11-24', '2026-11-20']);
  assert.deepEqual(pendingGameDays({ snapshot, gameDays: store, now }), []);
  assert.deepEqual(store['2026-11-20'].five.modes, { BASE: [5, 2] });
  store['2026-11-30'].ten.through = Date.UTC(2026, 10, 30, 20);
  assert.equal(pendingGameDays({ snapshot, gameDays: store, now }).length, 1, 'a day read before it ended is read again');
});
