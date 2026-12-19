import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPnl, pnlCsv } from '../src/web/views/pnl.mjs';
import { renderTraffic, trafficCsv } from '../src/web/views/traffic.mjs';
import { renderTurnover } from '../src/web/views/turnover.mjs';
import { datesEnding } from '../src/insights/days.mjs';

const money = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };
const NOW = Date.parse('2026-09-24T12:00:00Z');
const TODAY = '2026-09-24';
const row = (slug, name, { turnover, gross, expected = 0, bets = 10, unique = 2 }) =>
  ({ slug, name, stats: { unique, count: bets, turnover: turnover * 1e6, profit: gross * 1e6, expectedProfit: expected * 1e6 } });
const days = {};
for (const [i, date] of datesEnding(TODAY, 30).entries()) {
  if (date === '2026-09-10') continue;
  days[date] = { rows: [row('berry', 'Berry', { turnover: 1000, gross: i % 2 ? -30 : 50, expected: 40, bets: 100, unique: 20 }),
    ...(date >= '2026-09-20' ? [row('pixel-geyser', 'Pixel Geyser', { turnover: 100, gross: -200, expected: 4, bets: 50, unique: 5 })] : [])],
  fetchedAt: date === TODAY ? NOW - 60_000 : Date.parse(`${date}T23:59:00Z`) };
}
const state = {
  meta: { team: 'acme-studios' }, stale: false, ageMs: 0, now: NOW, money, pollMinutes: 2.5, online: 6,
  rows: [{ name: 'berry', label: 'Berry', profitUsd: 12, expectedUsd: 7.5, online: 4 }, { name: 'pixel-geyser', label: 'Pixel Geyser', profitUsd: -20, expectedUsd: 0.75, online: 2 }],
  dailySnapshot: { trackingStart: '2026-07-24', days },
};
const between = (out, from, to) => { const a = out.indexOf(from); return a === -1 ? '' : out.slice(a, out.indexOf(to, a + from.length)); };
const pnl = (over = {}, args = {}) => String(renderPnl({ state: { ...state, ...over }, ...args }));
const traffic = (over = {}, args = {}) => String(renderTraffic({ state: { ...state, ...over }, ...args }));

test('the Profit / Loss page is its own tab, with six tiles and every section', () => {
  const out = pnl();
  assert.match(out, /<h1>Profit \/ Loss<span>\.<\/span><\/h1>/);
  assert.match(out, /aria-current="page"[^>]*><span aria-hidden="true">±<\/span> Profit \/ Loss/);
  const labels = [...out.matchAll(/<div class="kpi-label">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Studio P/L today', 'September to date', 'Last 30 days', 'Luck, last 30 days', 'Best day', 'Worst day']);
  for (const id of ['p-running-studio-p-l-today', 'p-studio-p-l-per-day', 'p-running-p-l-against-expected', 'p-drawdown', 'p-how-the-days-fall',
    'p-house-margin-against-the-edge', 'p-day-of-the-week', 'by-game', 'p-every-game-every-day', 'p-how-the-total-is-made', 'p-luck-by-game',
    'p-luck-or-fault-this-month', 'p-each-game-on-its-own-scale', 'p-hour-by-day', 'p-hour-of-the-day', 'pnl-games', 'pnl-days']) {
    assert.match(out, new RegExp(`id="${id}"`), id);
  }
  assert.match(out, /class="chart diverging"/);
  assert.match(out, /class="chart hbars waterfall"/);
  assert.match(out, /class="chart signed-area"/);
});

test('P/L tiles carry signs in words and colour, and the month compares with its expectation at the same 10%', () => {
  const out = pnl();
  const month = between(out, 'September to date', '</article>');
  assert.match(month, /class="kpi-value bad">-\$8\.00</);
  assert.match(month, /-\$19\.00 <span>vs \+\$11 expected at the edge/);
});

test('picking a game on the P/L page charts it alone and keeps the range', () => {
  const out = pnl({}, { days: '7', game: 'pixel-geyser' });
  const panel = between(out, 'id="by-game"', '</section>');
  assert.match(panel, /class="selected" aria-current="true">[\s\S]*?Pixel Geyser/);
  assert.match(out, /href="\/pnl\?days=14&amp;game=pixel-geyser"/);
});

test('a game wears the same colour on Turnover, Profit / Loss and Traffic', () => {
  const chip = (html, name) => between(html, 'class="game-legend"', '</div>').match(new RegExp(`fill="(#[0-9a-f]{6})"/></svg>${name}`))?.[1];
  const t = String(renderTurnover({ state }));
  assert.ok(chip(t, 'Pixel Geyser'));
  assert.equal(chip(pnl(), 'Pixel Geyser'), chip(t, 'Pixel Geyser'));
  assert.equal(chip(traffic(), 'Pixel Geyser'), chip(t, 'Pixel Geyser'));
  assert.equal(chip(pnl({}, { days: '7' }), 'Berry'), chip(t, 'Berry'), 'the range does not repaint it');
});

test('the Traffic page is its own tab, with six tiles and every section', () => {
  const out = traffic();
  assert.match(out, /<h1>Traffic<span>\.<\/span><\/h1>/);
  assert.match(out, /aria-current="page"[^>]*><span aria-hidden="true">⇅<\/span> Traffic/);
  const labels = [...out.matchAll(/<div class="kpi-label">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Players online now', 'Peak online today', 'Bets today', 'Players a day, last 7 full days', 'Bets a day, last 7 full days', 'Bets per player-day']);
  for (const id of ['p-players-online-today', 'p-bets-through-the-day', 'p-players-online-the-last-7-days', 'p-players-online-hour-by-day', 'p-bets-hour-by-day',
    'p-online-by-hour-of-the-day', 'p-bets-by-hour-of-the-day', 'p-bets-per-day', 'p-players-per-day', 'p-new-and-returning-players', 'p-bets-per-player',
    'p-online-now-by-game', 'p-peak-online-last-24-hours', 'p-online-by-game-last-24-hours', 'by-game', 'p-bets-by-game', 'p-players-by-game',
    'p-bets-per-player-by-game', 'p-week-on-week', 'traffic-games', 'traffic-days']) {
    assert.match(out, new RegExp(`id="${id}"`), id);
  }
});

test('traffic figures: players online now from the roster, bets per player-day over the window', () => {
  const out = traffic();
  assert.match(between(out, 'Players online now', '</article>'), /<div class="kpi-value">6<\/div>/);
  assert.match(between(out, 'Bets per player-day', '</article>'), />5\.2</, '(29 x 100 + 5 x 50) bets / (29 x 20 + 5 x 5) player-days = 3150 / 605');
  const now = between(out, 'id="p-online-now-by-game"', '</section>');
  assert.match(now, /Berry[\s\S]*?>4</);
});

test('both pages say when the sync has stored nothing, and neither prints NaN or undefined', () => {
  for (const out of [pnl({ dailySnapshot: {}, rows: [] }), traffic({ dailySnapshot: {}, rows: [], online: null })]) {
    assert.match(out, /The daily sync has not stored any days yet/);
    assert.doesNotMatch(out, /NaN|undefined|Infinity/);
  }
});

test('untrusted game names cannot inject markup on either page', () => {
  const evil = { days: { [TODAY]: { rows: [row('x', '<img src=x onerror=alert(1)>', { turnover: 10, gross: 1 })], fetchedAt: NOW } } };
  for (const out of [pnl({ dailySnapshot: evil }), traffic({ dailySnapshot: evil })]) {
    assert.doesNotMatch(out, /<img src=x/);
    assert.match(out, /&lt;img src=x/);
  }
});

test('the P/L and traffic CSVs carry their own columns and defuse formulas', () => {
  const p = pnlCsv({ state, days: '7' }).trim().split('\r\n');
  assert.equal(p[0], 'date,game,name,studio_pnl_usd,gross_win_usd,expected_usd,turnover_usd,in_progress');
  assert.match(p.find((l) => l.startsWith('2026-09-21,pixel-geyser')), /,-20,-200,0\.4,100,false$/);
  const t = trafficCsv({ state, days: '7' }).trim().split('\r\n');
  assert.equal(t[0], 'date,game,name,bets,players,turnover_usd,in_progress');
  assert.equal(t.find((l) => l.startsWith('2026-09-21,berry')), '2026-09-21,berry,Berry,100,20,1000,false');
  const evil = pnlCsv({ state: { ...state, dailySnapshot: { days: { [TODAY]: { rows: [row('x', '=cmd', { turnover: 1, gross: 1 })] } } } } });
  assert.match(evil, /,'=cmd,/);
});
