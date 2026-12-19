import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTurnover, turnoverCsv, turnoverHref } from '../src/web/views/turnover.mjs';
import { datesEnding } from '../src/insights/turnover.mjs';

const money = { unitsPerDollar: 1_000_000, profitShare: 0.1, expectedShare: 0.075 };
const NOW = Date.parse('2026-09-24T12:00:00Z');
const TODAY = '2026-09-24';
const row = (slug, name, usd, bets = 10) => ({ slug, name, stats: { unique: 2, count: bets, turnover: usd * 1e6, profit: 0, expectedProfit: 0 } });
const days = {};
for (const date of datesEnding(TODAY, 30)) {
  if (date === '2026-09-10') continue;
  days[date] = { rows: [row('berry', 'Berry', 100), ...(date >= '2026-09-20' ? [row('pixel-geyser', 'Pixel Geyser', 50, 5)] : [])], fetchedAt: date === TODAY ? NOW - 60_000 : Date.parse(`${date}T23:59:00Z`) };
}
const state = {
  meta: { team: 'acme-studios' }, stale: false, ageMs: 0, now: NOW, money, pollMinutes: 2.5,
  rows: [{ name: 'berry', label: 'Berry', turnoverUsd: 2200 }, { name: 'pixel-geyser', label: 'Pixel Geyser', turnoverUsd: 250 }],
  dailySnapshot: { trackingStart: '2026-07-24', days },
  modeRows: { berry: [{ mode: 'BASE', cost: 1, turnover: 2000e6 }, { mode: 'BONUS', cost: 100, turnover: 200e6 }] },
  modeDays: { berry: { '2026-09-23': { BASE: { turnover: 80e6 }, BONUS: { turnover: 20e6 } } } },
};
const render = (over = {}, args = {}) => String(renderTurnover({ state: { ...state, ...over }, ...args }));
const between = (out, from, to) => { const a = out.indexOf(from); return a === -1 ? '' : out.slice(a, out.indexOf(to, a + from.length)); };

test('the page is the Turnover entry, headed as such, with its range picker', () => {
  const out = render();
  assert.match(out, /<h1>Turnover<span>\.<\/span><\/h1>/);
  assert.match(out, /aria-current="page"[^>]*><span aria-hidden="true">↻<\/span> Turnover/);
  assert.match(out, /href="\/turnover\?days=7"/);
  assert.match(out, /href="\/turnover" class="selected" aria-current="true">30D/);
  assert.match(out, /href="\/turnover\?days=60"[^>]*>60D</);
  assert.match(out, /href="\/turnover\?days=90"[^>]*>90D</);
  assert.match(out, /href="\/turnover\?days=180"[^>]*>6M</, 'the six-month tab is labelled 6M');
  assert.match(out, /href="\/turnover\?days=mtd"[^>]*>MTD</);
  assert.match(out, /href="\/turnover\?days=ytd"[^>]*>YTD</);
  assert.match(out, /href="\/turnover\?days=all"[^>]*>All</);
});

test('six tiles: today, the month, the window, the pace, the best day and the average bet', () => {
  const out = render();
  const labels = [...out.matchAll(/<div class="kpi-label">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Turnover today', 'September to date', 'Last 30 days', 'A day, last 7 full days', 'Best day', 'Average bet']);
  assert.match(between(out, 'September to date', '</article>'), /\$2,450\.00/, 'the roster\'s month to date');
  assert.match(between(out, 'September to date', '</article>'), /projected at the 7-day pace/);
  assert.match(between(out, 'Last 30 days', '</article>'), /29 of 30 days synced/);
});

test('every section and chart is on the page', () => {
  const out = render();
  for (const id of ['p-turnover-per-day', 'p-september-so-far', 'p-day-of-the-week', 'by-game', 'p-share-of-each-day', 'p-every-game-every-day',
    'p-leaderboard', 'p-share-of-turnover', 'p-rank-by-day', 'p-week-on-week', 'p-average-bet-by-game', 'p-each-game-on-its-own-scale',
    'p-turnover-per-hour', 'p-turnover-per-15-minutes', 'p-turnover-per-poll', 'turnover-hours-table', 'p-hour-by-day', 'p-hour-of-the-day', 'p-base-play-and-feature-buys', 'p-this-month-by-game-and-bet-mode', 'p-where-this-month-s-turnover-goes', 'turnover-games', 'turnover-days']) {
    assert.match(out, new RegExp(`id="${id}"`), id);
  }
  assert.match(out, /class="chart bars-line"/);
  assert.match(out, /class="chart bump"/);
  assert.match(out, /class="chart mini-bars"/);
  assert.match(out, /data-ichart="treemap"/);
  assert.match(out, /data-ichart="sankey"/);
});

test('the daily chart shades weekends, draws today faint, and says a missed day is not a zero', () => {
  const chart = between(render(), 'id="p-turnover-per-day"', '</section>');
  assert.match(chart, /class="weekend-zone"/);
  assert.match(chart, /fill-opacity="0\.45"/, 'today, still filling');
  assert.match(chart, /Not synced: left empty, not zero\./);
  assert.match(chart, /still filling/);
});

test('picking a game charts it alone and keeps the range in every link; the other games keep their colours', () => {
  const out = render({}, { days: '14', game: 'pixel-geyser' });
  const panel = between(out, 'id="by-game"', '</section>');
  assert.match(panel, /class="selected" aria-current="true">[\s\S]*?Pixel Geyser/);
  assert.match(panel, /Pixel Geyser alone, on its own scale/);
  assert.match(panel, /href="\/turnover\?days=14#by-game"/, 'All games keeps the range');
  assert.match(out, /href="\/turnover\?days=7&amp;game=pixel-geyser"/, 'the range picker keeps the game');
  assert.equal(turnoverHref({ days: 30, game: null }), '/turnover');
  const all = render();
  const swatchOf = (html, name) => html.match(new RegExp(`fill="(#[0-9a-f]{6})"/></svg>${name}`))?.[1];
  assert.equal(swatchOf(panel, 'Pixel Geyser'), swatchOf(between(all, 'id="by-game"', '</section>'), 'Pixel Geyser'));
});

test('an unknown game is ignored rather than charting nothing', () => {
  assert.match(between(render({}, { game: 'nope' }), 'id="by-game"', '</section>'), /class="selected" aria-current="true">[\s\S]*?All games/);
});

test('the grid marks days before a game\'s first bet apart from days the sync missed', () => {
  const grid = between(render(), 'id="p-every-game-every-day"', '</section>');
  assert.match(grid, /class="cell-future"/);
  assert.match(grid, /class="cell-missed"/);
  assert.match(grid, /href="\/game\/pixel-geyser"/);
});

test('the mode split reads base play against feature buys by cost', () => {
  const panel = between(render(), 'id="p-base-play-and-feature-buys"', '</section>');
  assert.match(panel, /feature buys <b>20%<\/b> of turnover/);
});

test('the by-game table is sortable, and offers the CSV for the range picked', () => {
  const out = render({}, { days: '7' });
  const table = between(out, 'id="turnover-games"', '</section>');
  assert.match(table, /data-sortable="turnover-games"/);
  assert.match(table, /href="\/turnover\.csv\?days=7"/);
  assert.match(table, /<td data-value="700">\$700\.00<\/td>/, 'berry over 7 days, today included: 7 x $100');
});

test('an empty snapshot says the sync has stored nothing, and draws empty states rather than failing', () => {
  const out = render({ dailySnapshot: {}, rows: [], modeRows: {}, modeDays: {} });
  assert.match(out, /The daily sync has not stored any days yet/);
  assert.match(out, /Nothing to chart yet/);
  assert.doesNotMatch(out, /NaN|undefined|Infinity/);
});

test('a stale sync is called out', () => {
  const stale = { ...days, [TODAY]: { ...days[TODAY], fetchedAt: NOW - 3 * 3_600_000 } };
  assert.match(render({ dailySnapshot: { days: stale } }), /last fetched today's figures at 09:00Z/);
});

test('untrusted game names from the API cannot inject markup', () => {
  const evil = { ...days, [TODAY]: { rows: [row('x', '<img src=x onerror=alert(1)>', 10)], fetchedAt: NOW } };
  const out = render({ dailySnapshot: { days: evil } });
  assert.doesNotMatch(out, /<img src=x/);
  assert.match(out, /&lt;img src=x/);
});

test('the CSV lists every game on every synced day, and defuses spreadsheet formulas', () => {
  const csv = turnoverCsv({ state, days: '7' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'date,game,name,turnover_usd,bets,players,in_progress');
  assert.equal(lines[1], '2026-09-18,berry,Berry,100,10,2,false');
  assert.match(lines.at(-1), /^2026-09-24,pixel-geyser,Pixel Geyser,50,5,2,true$/);
  const evil = turnoverCsv({ state: { ...state, dailySnapshot: { days: { [TODAY]: { rows: [row('x', '=HYPERLINK("x")', 1)] } } } } });
  assert.match(evil, /,"'=HYPERLINK\(""x""\)",/);
});

test('games past the seventh get a tail colour of their own - card, chip and layer - and only past the tail do they fold into grey Other', async () => {
  const { GAME_COLOURS, TAIL_COLOURS, OTHER_COLOUR } = await import('../src/web/charts/donut.mjs');
  const many = Array.from({ length: GAME_COLOURS.length + TAIL_COLOURS.length + 1 }, (_, i) => row(`g${i}`, `Game ${String(i).padStart(2, '0')}`, 1000 - i * 10));
  const out = render({ dailySnapshot: { days: { [TODAY]: { rows: many, fetchedAt: NOW } } } });
  const card = (name) => between(out, `title="${name}"`, '</article>');
  assert.match(card('Game 00'), new RegExp(`fill="${GAME_COLOURS[0]}"`));
  assert.match(card('Game 07'), new RegExp(`fill="${TAIL_COLOURS[0]}"`), 'the eighth game: the first tail colour, not grey');
  assert.match(card('Game 16'), new RegExp(`fill="${TAIL_COLOURS[9]}"`));
  assert.match(card('Game 17'), new RegExp(`fill="${OTHER_COLOUR}"`), 'past the tail, grey again');
  const chips = between(out, 'class="game-legend"', '</div>');
  assert.match(chips, new RegExp(`fill="${TAIL_COLOURS[0]}"/></svg>Game 07`));
  const stacked = between(out, 'id="by-game"', '</section>');
  assert.match(stacked, new RegExp(`<rect[^>]*fill="${TAIL_COLOURS[9]}"`), 'the seventeenth game is a layer of its own');
  assert.match(stacked, new RegExp(`<rect[^>]*fill="${OTHER_COLOUR}"`), 'the eighteenth is folded into grey Other');
  const share = between(out, 'id="p-share-of-each-day"', '</section>');
  assert.match(share, new RegExp(`<rect[^>]*fill="${TAIL_COLOURS[0]}"`));
  const alone = between(render({ dailySnapshot: { days: { [TODAY]: { rows: many, fetchedAt: NOW } } } }, { game: 'g7' }), 'id="by-game"', '</section>');
  assert.match(alone, new RegExp(`<rect[^>]*fill="${TAIL_COLOURS[0]}"`), 'charted alone in its own colour');
});

test('the tail palette never repeats a main colour or the grey', async () => {
  const { GAME_COLOURS, TAIL_COLOURS, OTHER_COLOUR } = await import('../src/web/charts/donut.mjs');
  assert.equal(new Set([...GAME_COLOURS, ...TAIL_COLOURS, OTHER_COLOUR]).size, GAME_COLOURS.length + TAIL_COLOURS.length + 1);
});
