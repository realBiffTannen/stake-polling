/**
 * Trails with a `studio` field: the studio's share of profit, in raw units, as
 * a month-to-date counter that differences the way `profit` does.
 */

const measured = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

/** One game's trail at that game's share of GGR. */
export function shareTrail(trail, share) {
  return (Array.isArray(trail) ? trail : []).map((s) => (measured(s?.fields?.profit)
    ? { ...s, fields: { ...s.fields, studio: Number(s.fields.profit) * share } } : s));
}

/**
 * The team trail, from Engine's own balance: position less carry. The team's
 * gross mixes games on different rates, so no single share converts it, while
 * position has each game's rate applied, including one changed mid-month.
 *
 * A sample whose balance read failed has no `studio`, so the next step spans
 * it. Mixing in gross x share there would book the gap between the two as
 * play. Only a trail with no balance at all falls back to the configured share.
 */
export function teamStudioTrail(trail, money) {
  const list = Array.isArray(trail) ? trail : [];
  if (!list.some((s) => measured(s?.fields?.position))) return shareTrail(list, money?.profitShare ?? 0.1);
  return list.map((s) => (measured(s?.fields?.position)
    ? { ...s, fields: { ...s.fields, studio: Number(s.fields.position) - (measured(s.fields.carry) ? Number(s.fields.carry) : 0) } } : s));
}
