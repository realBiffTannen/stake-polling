/**
 * A bump chart: each entity's rank, day by day, 1 at the top.
 *
 * Rank is what a leaderboard reads, and it moves where a stacked total hides
 * the change - a game falling from first to fourth barely dents the stack.
 * A day an entity was not ranked (not measured, or took nothing) breaks its
 * line rather than bridging it. The entities still ranked on the last day are
 * named at the right edge, in text ink beside their coloured end dot: ranks on
 * one day are distinct, so those labels cannot collide.
 */

import { html, raw } from '../html.mjs';
import { linearScale, valid } from './scale.mjs';

const f1 = (n) => Number(n).toFixed(1);
const ROW = 24;
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

/**
 * @param {{ labels: string[], tipLabels?: string[], series: { name: string, colour: string, ranks: (number|null)[] }[],
 *   maxRank: number, title?: string, width?: number }} opts
 */
export function bumpChart({ labels = [], tipLabels = labels, series = [], maxRank = 1, title = '', width = 900 } = {}) {
  const pad = { left: 44, right: 150, top: 14, bottom: 30 };
  const plotW = width - pad.left - pad.right;
  const height = pad.top + Math.max(0, maxRank - 1) * ROW + pad.bottom + 10;
  const xs = linearScale({ domain: [0, Math.max(1, labels.length - 1)], range: [pad.left, pad.left + plotW] });
  const ys = (rank) => pad.top + 5 + (rank - 1) * ROW;
  const every = Math.max(1, Math.ceil(labels.length / 10));
  const ranksShown = Array.from({ length: maxRank }, (_, i) => i + 1);
  const last = labels.length - 1;

  const lines = series.map((s) => {
    const runs = [];
    let run = [];
    s.ranks.forEach((r, i) => {
      if (valid(r)) run.push(`${f1(xs(i))},${f1(ys(r))}`);
      else if (run.length) { runs.push(run); run = []; }
    });
    if (run.length) runs.push(run);
    return html`<g>${runs.map((seg) => html`<path class="series" fill="none" stroke="${s.colour}" stroke-width="2" stroke-linejoin="round" d="${raw(seg.length === 1 ? `M${seg[0]} l0.1,0` : `M${seg.join(' L')}`)}"/>`)}
      ${s.ranks.map((r, i) => (valid(r) ? html`<circle class="bump-dot" cx="${f1(xs(i))}" cy="${f1(ys(r))}" r="${i === last ? 5 : 3.5}" fill="${s.colour}"/>` : null))}
      ${valid(s.ranks[last]) ? html`<text class="axis-label bump-name" x="${f1(xs(last) + 10)}" y="${f1(ys(s.ranks[last]) + 4)}">${clip(s.name, 20)}</text>` : null}</g>`;
  });

  const bandW = plotW / Math.max(1, labels.length - 1);
  const hits = labels.map((label, i) => {
    const ranked = series.filter((s) => valid(s.ranks[i])).sort((a, b) => a.ranks[i] - b.ranks[i]);
    const tip = { label: String(tipLabels[i] ?? label), rows: ranked.map((s) => ({ name: String(s.name), value: `#${s.ranks[i]}`, colour: s.colour })),
      ...(ranked.length ? {} : { note: 'None of these games was ranked this day.' }) };
    return html`<g class="hit" data-tip="${JSON.stringify(tip)}"><rect x="${f1(xs(i) - bandW / 2)}" y="${pad.top - 6}" width="${f1(bandW)}" height="${height - pad.bottom - pad.top + 6}" fill="transparent"/>
      <line class="crosshair" x1="${f1(xs(i))}" x2="${f1(xs(i))}" y1="${pad.top}" y2="${ys(maxRank)}"/></g>`;
  });

  return html`<svg class="chart bump" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}"><title>${title}</title>
    ${ranksShown.map((r) => html`<g><line class="gridline" x1="${pad.left}" x2="${pad.left + plotW}" y1="${f1(ys(r))}" y2="${f1(ys(r))}"/>
      ${maxRank <= 16 || r % 2 === 1 ? html`<text class="axis-label" x="${pad.left - 12}" y="${f1(ys(r) + 4)}" text-anchor="end">#${r}</text>` : null}</g>`)}
    ${labels.map((label, i) => (i % every === 0 || i === last ? html`<text class="axis-label" x="${f1(xs(i))}" y="${height - 10}" text-anchor="middle">${label}</text>` : null))}
    ${lines}
    ${hits}
  </svg>`;
}
