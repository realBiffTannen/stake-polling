import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barsWithLine } from '../src/web/charts/daily.mjs';
import { bumpChart } from '../src/web/charts/bump.mjs';
import { miniBars } from '../src/web/charts/mini.mjs';
import { lineChart } from '../src/web/charts/line.mjs';

const fmt = (v) => `$${Number(v).toFixed(0)}`;
const tips = (out) => [...String(out).matchAll(/data-tip="([^"]+)"/g)].map((m) => JSON.parse(m[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#39;', "'")));

// ------------------------------------------------------------ barsWithLine
const days = [
  { label: '09-19', value: 100, line: null, weekend: true },
  { label: '09-20', value: null, line: null, weekend: true },
  { label: '09-21', value: 300, line: 200 },
  { label: '09-22', value: 50, line: 150, current: true },
];
const combo = (over = {}) => String(barsWithLine({ rows: days, format: fmt, title: 'Turnover per day', barName: 'turnover', lineName: '7-day average', ...over }));

test('a missed day draws no column, and a day still filling is drawn faint', () => {
  const out = combo();
  // Columns are drawn to a tenth of a pixel; the legend swatch is a whole 10.
  assert.equal((out.match(/<rect x="[^"]+" y="[^"]+" width="\d+\.\d" height="[^"]+" rx="2" fill="#4a8ff5"/g) ?? []).length, 3);
  assert.equal((out.match(/fill-opacity="0\.45"/g) ?? []).length, 1);
});

test('the average line breaks where it has no value and ends on a dot', () => {
  const out = combo({ rows: [...days, { label: '09-23', value: 10, line: null }, { label: '09-24', value: 10, line: 120 }] });
  assert.equal((out.match(/<path class="series"/g) ?? []).length, 2);
  assert.match(out, /class="now-dot"/);
});

test('weekends are shaded, both marks are in the legend, and every day has a readout', () => {
  const out = combo();
  assert.equal((out.match(/class="weekend-zone"/g) ?? []).length, 2);
  assert.match(out, />turnover</);
  assert.match(out, />7-day average</);
  const all = tips(out);
  assert.equal(all.length, 4);
  assert.equal(all[1].rows[0].value, '-', 'a missed day is not zero');
});

test('a readout given per day replaces the default one', () => {
  const out = combo({ rows: [{ label: 'x', value: 5, tip: { label: 'Custom', rows: [{ name: 'bets', value: '9' }] } }] });
  assert.equal(tips(out)[0].label, 'Custom');
});

// ------------------------------------------------------------ bumpChart
const series = [
  { name: 'Berry', colour: '#4a8ff5', ranks: [1, 1, 2, null, 1] },
  { name: 'Pixel Geyser', colour: '#cc7d22', ranks: [null, 2, 1, 1, 2] },
];
const bump = (over = {}) => String(bumpChart({ labels: ['a', 'b', 'c', 'd', 'e'], series, maxRank: 2, title: 'Rank by day', ...over }));

test('ranks run top to bottom, a missing day breaks the line, and the last day\'s games are named at the edge', () => {
  const out = bump();
  assert.match(out, />#1</);
  assert.match(out, />#2</);
  assert.equal((out.match(/<path class="series"/g) ?? []).length, 3, 'Berry breaks once; Pixel Geyser runs whole');
  assert.match(out, /class="axis-label bump-name"[^>]*>Berry</);
  assert.match(out, /class="axis-label bump-name"[^>]*>Pixel Geyser</);
});

test('each day\'s readout lists the ranked games in rank order', () => {
  const all = tips(bump());
  assert.deepEqual(all[2].rows.map((r) => [r.name, r.value]), [['Pixel Geyser', '#1'], ['Berry', '#2']]);
  assert.equal(all[0].rows.length, 1);
});

test('the chart grows with the ranks it shows', () => {
  const h = (out) => Number(out.match(/viewBox="0 0 900 (\d+(?:\.\d+)?)"/)[1]);
  assert.ok(h(bump({ maxRank: 10 })) > h(bump()));
});

test('hostile names in a bump chart cannot inject markup', () => {
  const out = bump({ series: [{ name: '<script>x</script>', colour: '#4a8ff5', ranks: [1, 1, 1, 1, 1] }] });
  assert.doesNotMatch(out, /<script>x/);
});

// ------------------------------------------------------------ miniBars
test('a small multiple tells a measured zero, a missed day and a day before launch apart', () => {
  const out = String(miniBars({ values: [null, 5, 0, null, 10], labels: ['a', 'b', 'c', 'd', 'e'], colour: '#4a8ff5', format: fmt, title: 'Berry', before: 1, current: 4 }));
  const all = tips(out);
  assert.equal(all[0].rows[0].value, 'not yet live');
  assert.equal(all[2].rows[0].value, '$0', 'a quiet day is measured');
  assert.equal(all[3].rows[0].value, '-');
  assert.equal(all[3].note, 'Not synced: left empty, not zero.');
  assert.equal(all[4].note, 'Still filling.');
  assert.equal((out.match(/rx="1" fill="#4a8ff5"/g) ?? []).length, 3, 'bars for 5, 0 (a hairline) and 10');
});

// ------------------------------------------------------------ lineChart dash
test('a dashed line series is dashed on the chart and in its legend', () => {
  const out = String(lineChart({ labels: ['1', '2', '3'], series: [{ name: 'actual', colour: '#4a8ff5', values: [1, 2, null] },
    { name: 'projected', colour: '#cc7d22', dash: true, values: [null, 2, 3] }] }));
  assert.match(out, /stroke="#cc7d22" stroke-width="2" stroke-dasharray="6 4"/);
  assert.match(out, /<line[^>]*stroke="#cc7d22"[^>]*stroke-dasharray="4 3"/);
  assert.doesNotMatch(out, /stroke="#4a8ff5" stroke-width="2" stroke-dasharray/);
});

// ------------------------------------------------------------ signed charts (Profit / Loss)
import { signedArea } from '../src/web/charts/daily.mjs';
import { divergingStack, waterfall } from '../src/web/charts/diverging.mjs';
import { heatGrid, divergingColour, DIVERGING } from '../src/web/charts/grid.mjs';
import { columns } from '../src/web/charts/columns.mjs';

test('signed bars stand either side of a zero line and take their colour from their sign', () => {
  const out = String(barsWithLine({ rows: [{ label: 'a', value: 5 }, { label: 'b', value: -3 }], tone: 'sign', format: fmt }));
  assert.match(out, /class="zero-line"/);
  assert.match(out, /<rect class="bar-pos"/);
  assert.match(out, /<rect class="bar-neg"/);
});

test('a running total fills green above zero and red below, with its expectation dashed behind', () => {
  const out = String(signedArea({ id: 'run', labels: ['a', 'b', 'c', 'd'], values: [2, -1, null, 3], reference: [1, 2, 3, 4], format: fmt, title: 't' }));
  assert.match(out, /<clipPath id="run-above">/);
  assert.match(out, /class="area-gain"/);
  assert.match(out, /class="area-loss"/);
  assert.match(out, /class="series ghost"/);
  assert.equal((out.match(/<path class="series" fill="none" stroke="#c5d0de"/g) ?? []).length, 2, 'the missed point breaks the line');
  assert.equal(tips(out)[2].rows[0].value, '-');
  assert.doesNotMatch(String(signedArea({ id: 'dd', labels: ['a', 'b'], values: [0, -2], lossOnly: true, format: fmt })), /class="area-gain"/);
});

test('diverging stacks put gains above zero and losses below, each in its key\'s colour, with a net tick', () => {
  const out = String(divergingStack({ rows: [{ a: 5, b: -2 }, {}], keys: ['a', 'b'], colours: ['#111111', '#222222'], labels: ['d1', 'd2'], format: fmt }));
  assert.match(out, /fill="#111111"/);
  assert.match(out, /fill="#222222"/);
  assert.equal((out.match(/class="net-tick"/g) ?? []).length, 1, 'a day with nothing measured has no net');
  assert.equal(tips(out)[1].rows[0].value, '-');
});

test('a waterfall walks from zero through each part to the total, and a missing part reads as a dash', () => {
  const out = String(waterfall({ rows: [{ label: 'Berry', value: 10, colour: '#111111' }, { label: 'Geyser', value: -4 }, { label: 'Nest', value: null }], format: fmt }));
  const all = tips(out);
  assert.equal(all[0].rows[1].value, '$10');
  assert.equal(all[1].rows[1].value, '$6');
  assert.equal(all[2].rows[0].value, '-');
  assert.equal(all.at(-1).rows[0].value, '$6', 'the total');
  assert.equal((out.match(/class="waterfall-link"/g) ?? []).length, 2, 'a link below each measured part but the last row');
});

test('a diverging heat grid runs loss red through a grey zero to gain green', () => {
  assert.equal(divergingColour(0), DIVERGING.neutral);
  assert.equal(divergingColour(1), DIVERGING.pos);
  assert.equal(divergingColour(-1), DIVERGING.neg);
  const out = String(heatGrid({ columns: ['a', 'b'], rows: [{ label: 'x', cells: [{ state: 'measured', value: -4 }, { state: 'measured', value: 4 }] }], max: 4, diverging: true, format: fmt }));
  assert.match(out, new RegExp(`fill="${DIVERGING.neg}"`));
  assert.match(out, new RegExp(`fill="${DIVERGING.pos}"`));
  assert.match(out, />\$-4</, 'the legend runs from the biggest loss');
});

test('a column can carry its own tone, whatever its value', () => {
  const out = String(columns({ rows: [{ label: 'a', value: 3, tone: 'neg' }], tone: 'neutral', format: fmt }));
  assert.match(out, /class="bar-neg"/);
});

test('a signed small multiple draws losses below its own zero in the loss colour', () => {
  const out = String(miniBars({ values: [4, -2], colour: '#4a8ff5', format: fmt, title: 'Berry', signed: true, name: 'studio P/L' }));
  assert.match(out, /fill="#7fdec1"/);
  assert.match(out, /fill="#ff8796"/);
  assert.equal(tips(out)[1].rows[0].name, 'studio P/L');
});
