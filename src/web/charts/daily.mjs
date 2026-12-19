/**
 * Columns with a line over them on the SAME axis: a daily figure and its own
 * moving average - one measure, drawn two ways. Never two measures: those
 * belong in two charts, each on its own scale.
 *
 * A day nobody measured draws no column and its readout says '-'; a day still
 * filling is drawn faint, so it never reads as a bad day. Weekends are shaded
 * behind, as context for the rhythm of the week; a row can ask for the same
 * shade (`shade`) to mark any other band, such as every other day of hours.
 */

import { html, raw } from '../html.mjs';
import { linearScale, niceAxis, labelGutter, valid } from './scale.mjs';

const f1 = (n) => Number(n).toFixed(1);

/**
 * @param {{ rows: { label: string, value: number|null, line?: number|null, current?: boolean, weekend?: boolean,
 *   tip?: { label: string, rows: object[], note?: string } }[], format?: (v: number) => string, title?: string,
 *   barName?: string, lineName?: string, colour?: string, lineColour?: string, width?: number, height?: number }} opts
 */
export function barsWithLine({ rows = [], format = String, title = '', barName = 'value', lineName = 'average',
  colour = '#4a8ff5', lineColour = '#cc7d22', width = 900, height = 280, tone = 'neutral' } = {}) {
  const vals = rows.flatMap((r) => [r.value, r.line]).filter(valid).map(Number);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const axis = niceAxis(lo, hi === lo ? lo + 1 : hi, 4);
  // Signed bars stand either side of a zero line, and take their colour from
  // their sign: a loss reads as a loss by position first.
  const signed = tone === 'sign';
  const pad = { left: labelGutter(axis.ticks.map(format), 56), right: 16, top: 30, bottom: 30 };
  const plotW = width - pad.left - pad.right, plotH = height - pad.top - pad.bottom;
  const ys = linearScale({ domain: axis.domain, range: [pad.top + plotH, pad.top] });
  const step = plotW / Math.max(1, rows.length), bar = Math.min(26, step * 0.66);
  const cx = (i) => pad.left + step * (i + 0.5);
  const every = Math.max(1, Math.ceil(rows.length / 12));

  const runs = [];
  let run = [];
  rows.forEach((r, i) => {
    if (valid(r.line)) run.push(`${f1(cx(i))},${f1(ys(r.line))}`);
    else if (run.length) { runs.push(run); run = []; }
  });
  if (run.length) runs.push(run);
  const lastLine = rows.findLastIndex((r) => valid(r.line));

  return html`<svg class="chart bars-line" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}"><title>${title}</title>
    ${rows.map((r, i) => (r.weekend || r.shade ? html`<rect class="weekend-zone" x="${f1(pad.left + step * i)}" y="${pad.top}" width="${f1(step)}" height="${plotH}"/>` : null))}
    ${axis.ticks.map((t) => html`<g><line class="gridline" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(t))}" y2="${f1(ys(t))}"/>
      <text class="axis-label" x="${pad.left - 8}" y="${f1(ys(t) + 4)}" text-anchor="end">${format(t)}</text></g>`)}
    ${lo < 0 ? html`<line class="zero-line" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(0))}" y2="${f1(ys(0))}"/>` : null}
    ${rows.map((r, i) => (valid(r.value) ? html`<rect${signed ? raw(` class="${r.value < 0 ? 'bar-neg' : 'bar-pos'}"`) : null} x="${f1(cx(i) - bar / 2)}" y="${f1(Math.min(ys(r.value), ys(0)))}" width="${f1(bar)}" height="${f1(Math.max(1, Math.abs(ys(0) - ys(r.value))))}" rx="2"${signed ? null : raw(` fill="${colour}"`)}${r.current ? raw(' fill-opacity="0.45"') : null}/>` : null))}
    ${runs.map((seg) => html`<path class="series" fill="none" stroke="${lineColour}" stroke-width="2" d="${raw(seg.length === 1 ? `M${seg[0]} l0.1,0` : `M${seg.join(' L')}`)}"/>`)}
    ${lastLine >= 0 ? html`<circle class="now-dot" cx="${f1(cx(lastLine))}" cy="${f1(ys(rows[lastLine].line))}" r="4" fill="${lineColour}"/>` : null}
    ${rows.map((r, i) => (i % every === 0 || i === rows.length - 1 ? html`<text class="axis-label" x="${f1(cx(i))}" y="${height - 10}" text-anchor="middle">${r.label}</text>` : null))}
    <g class="legend">${signed ? html`<rect class="bar-pos" x="${pad.left}" y="4" width="5" height="10" rx="1"/><rect class="bar-neg" x="${pad.left + 5}" y="4" width="5" height="10" rx="1"/>` : html`<rect x="${pad.left}" y="4" width="10" height="10" rx="2" fill="${colour}"/>`}<text class="axis-label" x="${pad.left + 16}" y="13">${barName}</text>
      <line x1="${pad.left + 40 + String(barName).length * 6.5}" x2="${pad.left + 56 + String(barName).length * 6.5}" y1="9" y2="9" stroke="${lineColour}" stroke-width="2"/>
      <text class="axis-label" x="${pad.left + 62 + String(barName).length * 6.5}" y="13">${lineName}</text></g>
    ${rows.map((r, i) => {
      const tip = r.tip ?? { label: String(r.label), rows: [{ name: barName, value: valid(r.value) ? String(format(r.value)) : '-', colour }, { name: lineName, value: valid(r.line) ? String(format(r.line)) : '-', colour: lineColour }] };
      return html`<g class="hit" data-tip="${JSON.stringify(tip)}"><rect x="${f1(pad.left + step * i)}" y="${pad.top}" width="${f1(step)}" height="${plotH}" fill="transparent"/>
        <line class="crosshair" x1="${f1(cx(i))}" x2="${f1(cx(i))}" y1="${pad.top}" y2="${pad.top + plotH}"/></g>`;
    })}
  </svg>`;
}

/**
 * A running total over an ordered axis (days), its area filled green above
 * zero and red below - split by two clip paths at the zero line, as the day
 * curve does - with an optional reference drawn dashed behind it on the same
 * axis (the same measure: what the total would be at the expected rate).
 *
 * A point nobody measured breaks the line. `id` must be unique on the page.
 */
export function signedArea({ id, labels = [], tipLabels = labels, values = [], name = 'value', reference = null, referenceName = 'expected',
  format = String, title = '', width = 900, height = 280, lossOnly = false } = {}) {
  const vals = [...values, ...(reference ?? [])].filter(valid).map(Number);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const axis = niceAxis(lo, hi === lo ? lo + 1 : hi, 4);
  const legend = !!reference;
  const pad = { left: labelGutter(axis.ticks.map(format), 56), right: 18, top: legend ? 30 : 14, bottom: 30 };
  const plotW = width - pad.left - pad.right, plotH = height - pad.top - pad.bottom;
  const xs = (i) => pad.left + (labels.length > 1 ? (i / (labels.length - 1)) * plotW : plotW / 2);
  const ys = linearScale({ domain: axis.domain, range: [pad.top + plotH, pad.top] });
  const zero = ys(0);
  const runsOf = (list) => {
    const runs = [];
    let run = [];
    list.forEach((v, i) => { if (valid(v)) run.push([xs(i), ys(v)]); else if (run.length) { runs.push(run); run = []; } });
    if (run.length) runs.push(run);
    return runs;
  };
  const path = (run) => (run.length === 1 ? `M${f1(run[0][0])},${f1(run[0][1])} l0.1,0` : `M${run.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L')}`);
  const runs = runsOf(values);
  const fills = runs.filter((r) => r.length > 1).map((r) => `${path(r)} L${f1(r.at(-1)[0])},${f1(zero)} L${f1(r[0][0])},${f1(zero)} Z`);
  const every = Math.max(1, Math.ceil(labels.length / 10));
  const last = values.findLastIndex(valid);
  const bandW = plotW / Math.max(1, labels.length - 1);
  return html`<svg class="chart signed-area" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}"><title>${title}</title>
    <defs><clipPath id="${id}-above"><rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${f1(Math.max(0, zero - pad.top))}"/></clipPath>
      <clipPath id="${id}-below"><rect x="${pad.left}" y="${f1(zero)}" width="${plotW}" height="${f1(Math.max(0, pad.top + plotH - zero))}"/></clipPath></defs>
    ${axis.ticks.map((t) => html`<g><line class="gridline" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(t))}" y2="${f1(ys(t))}"/>
      <text class="axis-label" x="${pad.left - 8}" y="${f1(ys(t) + 4)}" text-anchor="end">${format(t)}</text></g>`)}
    ${labels.map((l, i) => (i % every === 0 || i === labels.length - 1 ? html`<text class="axis-label" x="${f1(xs(i))}" y="${height - 10}" text-anchor="middle">${l}</text>` : null))}
    ${axis.domain[0] < 0 && axis.domain[1] > 0 ? html`<line class="zero-line" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(zero)}" y2="${f1(zero)}"/>` : null}
    ${fills.map((d) => html`${lossOnly ? null : html`<path class="area-gain" d="${raw(d)}" clip-path="url(#${id}-above)"/>`}<path class="area-loss" d="${raw(d)}" clip-path="url(#${id}-below)"/>`)}
    ${reference ? runsOf(reference).map((r) => html`<path class="series ghost" fill="none" stroke="#6b778a" stroke-width="1.5" stroke-dasharray="5 4" d="${raw(path(r))}"/>`) : null}
    ${runs.map((r) => html`<path class="series" fill="none" stroke="${lossOnly ? '#ff8796' : '#c5d0de'}" stroke-width="2" d="${raw(path(r))}"/>`)}
    ${last >= 0 ? html`<circle class="now-dot" cx="${f1(xs(last))}" cy="${f1(ys(values[last]))}" r="4.5" fill="${values[last] < 0 ? '#ff8796' : '#7fdec1'}"/>
      <text class="now-value" x="${f1(xs(last) - 9)}" y="${f1(Math.max(pad.top + 10, ys(values[last]) - 9))}" text-anchor="end">${format(Number(values[last]))}</text>` : null}
    ${legend ? html`<g class="legend"><line x1="${pad.left}" x2="${pad.left + 16}" y1="10" y2="10" stroke="#c5d0de" stroke-width="2"/><text class="axis-label" x="${pad.left + 22}" y="14">${name}</text>
      <line x1="${pad.left + 40 + String(name).length * 6.5}" x2="${pad.left + 56 + String(name).length * 6.5}" y1="10" y2="10" stroke="#6b778a" stroke-width="2" stroke-dasharray="4 3"/>
      <text class="axis-label" x="${pad.left + 62 + String(name).length * 6.5}" y="14">${referenceName}</text></g>` : null}
    ${labels.map((l, i) => {
      const rows = [{ name, value: valid(values[i]) ? String(format(Number(values[i]))) : '-', colour: valid(values[i]) && values[i] < 0 ? '#ff8796' : '#7fdec1' }];
      if (reference) rows.push({ name: referenceName, value: valid(reference[i]) ? String(format(Number(reference[i]))) : '-', colour: '#6b778a' });
      return html`<g class="hit" data-tip="${JSON.stringify({ label: String(tipLabels[i] ?? l), rows })}"><rect x="${f1(xs(i) - bandW / 2)}" y="${pad.top}" width="${f1(bandW)}" height="${plotH}" fill="transparent"/>
        <line class="crosshair" x1="${f1(xs(i))}" x2="${f1(xs(i))}" y1="${pad.top}" y2="${pad.top + plotH}"/></g>`;
    })}
  </svg>`;
}
