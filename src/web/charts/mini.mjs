/**
 * A small multiple: one entity's columns over an ordered axis, on its OWN
 * scale, with no axis at all - small multiples compare shapes, and the card
 * around each prints the figures.
 *
 * Three kinds of slot, never confused: a measured value (a 0 is a hairline on
 * the baseline, so a quiet day still reads as a day); a slot nobody measured
 * (nothing drawn, '-' in its readout); and a slot before the entity existed
 * (`before`, nothing drawn, "not yet live" in its readout).
 */

import { html, raw } from '../html.mjs';
import { valid } from './scale.mjs';

const f1 = (n) => Number(n).toFixed(1);

/**
 * @param {{ values: (number|null)[], labels?: string[], colour: string, format?: (v: number) => string,
 *   title?: string, before?: number, current?: number, width?: number, height?: number }} opts
 *   `current` is the index of a slot still filling, drawn faint.
 */
export function miniBars({ values = [], labels = [], colour, format = String, title = '', before = 0, current = -1, width = 240, height = 56, signed = false, name = 'turnover' } = {}) {
  const got = values.filter(valid).map(Number);
  // Signed, the baseline sits where zero falls between the biggest loss and
  // the biggest gain, and each bar takes its sign's colour.
  const max = Math.max(0, ...got), min = signed ? Math.min(0, ...got) : 0;
  const span = max - min;
  const step = width / Math.max(1, values.length), bar = Math.max(1, step * 0.72);
  const base = span > 0 ? 2 + ((max - 0) / span) * (height - 4) : height - 2;
  const hy = (v) => (span > 0 ? (Math.abs(Number(v)) / span) * (height - 4) : 0);
  const fill = (v) => (signed ? (Number(v) < 0 ? '#ff8796' : '#7fdec1') : colour);
  return html`<svg class="chart mini-bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}" preserveAspectRatio="none"><title>${title}</title>
    <line class="mini-base" x1="0" x2="${width}" y1="${base + 0.5}" y2="${base + 0.5}"/>
    ${values.map((v, i) => {
      const x = step * i + (step - bar) / 2;
      const shown = i < before ? 'not yet live' : valid(v) ? String(format(Number(v))) : '-';
      const tip = { label: `${title} · ${labels[i] ?? i + 1}`, rows: [{ name, value: shown, colour: valid(v) ? fill(v) : colour }],
        ...(i < before ? {} : !valid(v) ? { note: 'Not synced: left empty, not zero.' } : i === current ? { note: 'Still filling.' } : {}) };
      const mark = i < before || !valid(v) ? null
        : html`<rect x="${f1(x)}" y="${f1(Number(v) < 0 ? base : base - Math.max(1, hy(v)))}" width="${f1(bar)}" height="${f1(Math.max(1, hy(v)))}" rx="1" fill="${fill(v)}"${i === current ? raw(' fill-opacity="0.45"') : null}/>`;
      return html`<g class="hit" data-tip="${JSON.stringify(tip)}"><rect x="${f1(step * i)}" y="0" width="${f1(step)}" height="${height}" fill="transparent"/>${mark}</g>`;
    })}</svg>`;
}
