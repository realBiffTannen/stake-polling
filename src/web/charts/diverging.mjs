/**
 * Signed parts of a whole: stacked bars that grow both ways from zero, and a
 * waterfall that walks from nothing to a total one part at a time.
 *
 * Both are for money that can be lost as well as won - studio P/L by game.
 * A part's colour is its entity's (the game's), never its sign: the sign is
 * carried by which side of the zero line the part stands on. A slot nobody
 * measured draws nothing and reads '-', never a zero.
 */

import { html } from '../html.mjs';
import { linearScale, niceAxis, labelGutter, valid } from './scale.mjs';

const f1 = (n) => Number(n).toFixed(1);
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

/**
 * One bar per row: the keys with a gain stack up from zero, the keys with a
 * loss stack down from it, and a tick marks the row's net.
 *
 * @param {{ rows: Record<string, number|null>[], keys: string[], colours: string[], labels: string[],
 *   tips?: object[], format?: (v: number) => string, title?: string, width?: number, height?: number }} opts
 */
export function divergingStack({ rows = [], keys = [], colours = [], labels = [], tips = null, format = String, title = '', width = 900, height = 300 } = {}) {
  const ups = rows.map((r) => keys.reduce((a, k) => a + (valid(r[k]) && r[k] > 0 ? Number(r[k]) : 0), 0));
  const downs = rows.map((r) => keys.reduce((a, k) => a + (valid(r[k]) && r[k] < 0 ? Number(r[k]) : 0), 0));
  const lo = Math.min(0, ...downs), hi = Math.max(0, ...ups);
  const axis = niceAxis(lo, hi === lo ? lo + 1 : hi, 4);
  const pad = { left: labelGutter(axis.ticks.map(format), 60), right: 16, top: 14, bottom: 30 };
  const plotW = width - pad.left - pad.right, plotH = height - pad.top - pad.bottom;
  const ys = linearScale({ domain: axis.domain, range: [pad.top + plotH, pad.top] });
  const step = plotW / Math.max(1, rows.length), bar = Math.min(26, step * 0.66);
  const every = Math.max(1, Math.ceil(rows.length / 12));
  return html`<svg class="chart diverging" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}"><title>${title}</title>
    ${axis.ticks.map((t) => html`<g><line class="gridline" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(t))}" y2="${f1(ys(t))}"/>
      <text class="axis-label" x="${pad.left - 8}" y="${f1(ys(t) + 4)}" text-anchor="end">${format(t)}</text></g>`)}
    <line class="zero-line" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(0))}" y2="${f1(ys(0))}"/>
    ${rows.map((row, i) => {
      const x = pad.left + step * (i + 0.5) - bar / 2;
      let up = 0, down = 0;
      const parts = keys.map((k, j) => {
        if (!valid(row[k]) || Number(row[k]) === 0) return null;
        const v = Number(row[k]);
        const from = v > 0 ? up : down, to = from + v;
        if (v > 0) up = to; else down = to;
        return html`<rect x="${f1(x)}" y="${f1(Math.min(ys(from), ys(to)))}" width="${f1(bar)}" height="${f1(Math.max(0.5, Math.abs(ys(from) - ys(to))))}" rx="1.5" fill="${colours[j]}"/>`;
      });
      const any = keys.some((k) => valid(row[k]));
      const net = up + down;
      const tip = tips?.[i] ?? { label: String(labels[i] ?? ''), rows: [{ name: 'net', value: any ? String(format(net)) : '-' }] };
      return html`<g class="hit" data-tip="${JSON.stringify(tip)}"><rect x="${f1(pad.left + step * i)}" y="${pad.top}" width="${f1(step)}" height="${plotH}" fill="transparent"/>
        ${parts}${any ? html`<line class="net-tick" x1="${f1(x - 3)}" x2="${f1(x + bar + 3)}" y1="${f1(ys(net))}" y2="${f1(ys(net))}"/>` : null}
        ${i % every === 0 || i === rows.length - 1 ? html`<text class="axis-label" x="${f1(x + bar / 2)}" y="${height - 10}" text-anchor="middle">${labels[i]}</text>` : null}</g>`;
    })}
  </svg>`;
}

/**
 * A horizontal waterfall: each row a floating bar from the running total
 * before it to the total after it, then a final bar from zero to the total.
 * Gains are passed first and losses after, so the walk climbs then falls.
 *
 * @param {{ rows: { label: string, value: number|null, colour?: string, href?: string }[], total?: string,
 *   format?: (v: number) => string, title?: string, width?: number, labelWidth?: number, valueWidth?: number }} opts
 */
export function waterfall({ rows = [], totalLabel = 'Total', format = String, title = '', width = 900, labelWidth = 150, valueWidth = 90 } = {}) {
  const ROW = 24, BAR = 14, top = 6;
  const steps = [];
  let run = 0;
  for (const r of rows) {
    if (!valid(r.value)) { steps.push({ ...r, from: null, to: null }); continue; }
    steps.push({ ...r, from: run, to: run + Number(r.value) });
    run += Number(r.value);
  }
  const all = [0, run, ...steps.flatMap((s) => (s.from === null ? [] : [s.from, s.to]))];
  const lo = Math.min(...all), hi = Math.max(...all);
  const xs = linearScale({ domain: hi === lo ? [lo, lo + 1] : [lo, hi], range: [labelWidth + 10, width - valueWidth - 10] });
  const height = top * 2 + (steps.length + 1) * ROW;
  const kind = (v) => (v < 0 ? 'bar-neg' : 'bar-pos');
  return html`<svg class="chart hbars waterfall" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}"><title>${title}</title>
    <line class="zero" x1="${f1(xs(0))}" x2="${f1(xs(0))}" y1="${top}" y2="${height - top}"/>
    ${steps.map((s, i) => {
      const y = top + i * ROW;
      const shown = s.from === null ? '-' : format(Number(s.value));
      const tip = { label: String(s.label), rows: [{ name: 'studio P/L', value: String(shown), colour: s.colour }, { name: 'running total', value: s.from === null ? '-' : String(format(s.to)) }] };
      const text = html`<text class="axis-label bar-label" x="${labelWidth}" y="${y + ROW / 2 + 4}" text-anchor="end">${clip(s.label, 22)}</text>`;
      return html`<g class="hit" data-tip="${JSON.stringify(tip)}"><rect x="0" y="${y}" width="${width}" height="${ROW}" fill="transparent"/>
        ${s.href ? html`<a href="${s.href}">${text}</a>` : text}
        ${s.from === null ? null : html`<rect class="${kind(s.value)}" x="${f1(Math.min(xs(s.from), xs(s.to)))}" y="${y + (ROW - BAR) / 2}" width="${f1(Math.max(1, Math.abs(xs(s.to) - xs(s.from))))}" height="${BAR}" rx="2"/>
          ${s.colour ? html`<rect x="${f1(Math.min(xs(s.from), xs(s.to)))}" y="${y + (ROW - BAR) / 2}" width="3" height="${BAR}" fill="${s.colour}"/>` : null}
          ${i < steps.length - 1 ? html`<line class="waterfall-link" x1="${f1(xs(s.to))}" x2="${f1(xs(s.to))}" y1="${y + (ROW + BAR) / 2}" y2="${y + ROW + (ROW - BAR) / 2}"/>` : null}`}
        <text class="axis-label bar-value" x="${width - 4}" y="${y + ROW / 2 + 4}" text-anchor="end">${shown}</text></g>`;
    })}
    <g class="hit" data-tip="${JSON.stringify({ label: String(totalLabel), rows: [{ name: 'studio P/L', value: String(format(run)) }] })}">
      <text class="axis-label bar-label waterfall-total" x="${labelWidth}" y="${top + steps.length * ROW + ROW / 2 + 4}" text-anchor="end">${totalLabel}</text>
      <rect class="${kind(run)} waterfall-total-bar" x="${f1(Math.min(xs(0), xs(run)))}" y="${top + steps.length * ROW + (ROW - BAR) / 2}" width="${f1(Math.max(1, Math.abs(xs(run) - xs(0))))}" height="${BAR}" rx="2"/>
      <text class="axis-label bar-value waterfall-total" x="${width - 4}" y="${top + steps.length * ROW + ROW / 2 + 4}" text-anchor="end">${format(run)}</text></g>
  </svg>`;
}
