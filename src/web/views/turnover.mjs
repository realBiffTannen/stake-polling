/**
 * The turnover page: what players staked, drawn every way it is worth
 * looking at - day by day, game by game, hour by hour, poll by poll and bet mode by
 * bet mode - with the numbers in a table at the foot.
 *
 * Every figure comes from insights/turnover.mjs (and, for the month's bet
 * modes, conclusions.mjs); this file only chooses how each is drawn.
 *
 * Colour follows the game, never its rank on a given chart: the seven games
 * with the most turnover in the window each keep one colour everywhere on the
 * page - the stacked days, the shares, the ranks, the donut, the small
 * multiples - and the rest share Other's grey. Picking one game to chart
 * alone does not repaint anything.
 */

import { html } from '../html.mjs';
import { int, blank, DASH } from '../format.mjs';
import { formatUsd, DEFAULT_MONEY } from '../../money.mjs';
import { shell } from './shell.mjs';
import { numCell } from './parts.mjs';
import { compactUsd, kpi, wide, thin } from './today.mjs';
import { hh, dayName, short, pct, colourOf, coloured, pageHref, card, pair, section, versus, spark, rangePicker, gameChips as chips, legendRow, syncNotices, csvOf, multiples, weekWords } from './metric-parts.mjs';
import { barsWithLine } from '../charts/daily.mjs';
import { bumpChart } from '../charts/bump.mjs';
import { lineChart } from '../charts/line.mjs';
import { columns } from '../charts/columns.mjs';
import { stackedBars } from '../charts/bars.mjs';
import { hbars, PAIR_COLOURS } from '../charts/hbars.mjs';
import { donut, GAME_COLOURS, OTHER_COLOUR } from '../charts/donut.mjs';
import { heatGrid } from '../charts/grid.mjs';
import { interactiveChart, emptyChart, treemapData, sankeyData, ACCENTS } from '../charts/interactive.mjs';
import { turnoverTree, turnoverFlow } from '../../insights/conclusions.mjs';
import { turnoverModel, turnoverRows } from '../../insights/turnover.mjs';
import { periodMs } from '../../poll/schedule.mjs';

const BLUE = ACCENTS.turnover;
const money = (v) => (blank(v) ? DASH : formatUsd(v));

/** A /turnover link carrying the range and the picked game, each only when it is not the default. */
export const turnoverHref = (args, hash = '') => pageHref('/turnover', args, hash);

/**
 * The month so far as a bullet: the track is the projected month, the bar is
 * what has been staked, and the tick is how much of the month has passed - a
 * bar past its tick is running ahead of the month's clock.
 */
function monthBullet(month, now) {
  if (blank(month.value) || blank(month.projected) || !(month.projected > 0)) return null;
  const w = 160, at = Math.min(1, month.value / month.projected) * w;
  const [y, mo] = month.key.split('-').map(Number);
  const start = Date.UTC(y, mo - 1, 1), end = Date.UTC(y, mo, 1);
  const tick = ((now - start) / (end - start)) * w;
  return html`<svg class="rtp-bullet month-bullet" viewBox="0 0 ${w} 30" role="img" aria-label="Month to date against the projected month"><title>Month to date against the projected month</title>
    <rect class="track" x="0" y="8" width="${w}" height="6" rx="3"/>
    <rect class="bar-blue" x="0" y="8" width="${Math.max(1.5, at).toFixed(1)}" height="6" rx="2"/>
    <line class="tick" x1="${tick.toFixed(1)}" x2="${tick.toFixed(1)}" y1="3" y2="19"/>
    <text class="axis-label" x="${tick.toFixed(1)}" y="29" text-anchor="middle">${Math.round(((now - start) / (end - start)) * 100)}% of the month</text></svg>`;
}

// ------------------------------------------------------------ the tiles
function tiles(m) {
  const k = m.kpis;
  const monthName = m.month.label.split(' ')[0];
  const best = k.best;
  return html`<div class="kpi-grid kpi-6">
    ${kpi({ label: 'Turnover today', value: money(k.today.value), change: versus(k.today.value, k.today.yesterday, 'the same hours yesterday'),
      visual: spark(thin(k.today.points.map((p) => p.value), 64)) })}
    ${kpi({ label: `${monthName} to date`, value: money(m.month.value),
      change: blank(m.month.projected) ? html`<div class="kpi-delta none">no pace to project from yet</div>`
        : html`<div class="kpi-delta flat">→ ${compactUsd(m.month.projected)} <span>projected at the 7-day pace</span></div>`,
      visual: monthBullet(m.month, m.now) })}
    ${kpi({ label: `Last ${m.range} days`, value: money(k.window.total),
      change: html`<div class="kpi-delta none">${k.window.days} of ${k.window.of} days synced, today so far included</div>`,
      visual: spark(m.daily.map((d) => d.turnover)) })}
    ${kpi({ label: 'A day, last 7 full days', value: money(k.pace.value), change: versus(k.pace.value, k.pace.prior, 'the 7 before'),
      visual: spark(m.daily.filter((d) => !d.current).map((d) => d.avg7)) })}
    ${kpi({ label: 'Best day', value: best ? money(best.value) : DASH,
      change: best ? html`<div class="kpi-delta flat">${dayName(best.date)}${best.current ? ' (so far)' : ''}${k.pace.value ? html` <span>${(best.value / k.pace.value).toFixed(1)}× the 7-day average</span>` : null}</div>`
        : html`<div class="kpi-delta none">no day synced yet</div>` })}
    ${kpi({ label: 'Average bet', value: blank(k.avgBet) ? DASH : formatUsd(k.avgBet),
      change: html`<div class="kpi-delta none">${int(k.bets)} bets · ${money(k.perPlayer)} per player-day</div>`,
      visual: spark(m.daily.map((d) => d.avgBet)) })}
  </div>`;
}

// ------------------------------------------------------------ day by day
function dayTip(d) {
  return { label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: [{ name: 'turnover', value: money(d.measured ? d.turnover : null), colour: BLUE },
      { name: '7-day average', value: money(d.avg7), colour: PAIR_COLOURS[1] },
      { name: 'bets', value: int(d.bets) }, { name: 'players (summed)', value: int(d.players) }, { name: 'average bet', value: money(d.avgBet) }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) };
}

function dayPanels(m) {
  const k = m.kpis;
  const hero = card('Turnover per day', k.pace.value ? html`<b>${compactUsd(k.pace.value)}</b> a day over the last 7 full days` : null,
    wide(barsWithLine({ rows: m.daily.map((d) => ({ label: short(d.date), value: d.measured ? d.turnover : null, line: d.avg7, current: d.current, weekend: d.weekday >= 5, tip: dayTip(d) })),
      format: (v) => compactUsd(v), barName: 'turnover', lineName: '7-day average', title: `Studio turnover per UTC day, last ${m.range} days`, height: 300 })),
    { cls: 'today-hero', note: 'Each UTC day from the daily sync; the faint bar is today, still filling. The line averages the 7 complete days to each date. Weekends are shaded.' });

  const mo = m.month;
  const end = mo.dates.at(-1);
  const pace = card(`${mo.label.split(' ')[0]} so far`, mo.projected ? html`<b>${compactUsd(mo.projected)}</b> by ${dayName(end)}` : null,
    lineChart({ labels: mo.labels, tipLabels: mo.dates.map(dayName), format: (v) => compactUsd(v), title: `Running turnover through ${mo.label}, with the projection to its end`, width: 560, height: 260,
      series: [{ name: 'month to date', colour: BLUE, values: mo.actual },
        ...(mo.projected ? [{ name: 'at the 7-day pace', colour: PAIR_COLOURS[1], dash: true, values: mo.projection }] : [])] }),
    { note: 'Solid: the running total, ending at the month-to-date figure above. Dashed: that plus the last 7 full days\' average for every day left.' });

  const got = m.weekdays.filter((w) => w.value !== null);
  const busiest = got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const week = card('Day of the week', busiest ? html`<b>${busiest.name}</b> busiest, ${compactUsd(busiest.value)} a day` : null,
    columns({ rows: m.weekdays.map((w) => ({ label: w.name, tipLabel: `${w.name} · mean of ${w.n} day${w.n === 1 ? '' : 's'}`, value: w.value })),
      tone: 'neutral', format: (v) => compactUsd(v), title: 'Mean turnover on each weekday', width: 560, height: 260 }),
    { note: `The mean of the complete days in the last ${m.range}; each weekday stands on ${Math.min(...m.weekdays.map((w) => w.n))}-${Math.max(...m.weekdays.map((w) => w.n))} days, so read it as a hint.` });
  return html`${hero}${pair(pace, week)}`;
}

// ------------------------------------------------------------ game by game
/** Which game took the most on each measured day, and how many days each led. */
function leaders(m) {
  const count = new Map();
  const perDay = m.daily.map((d, i) => {
    if (!d.measured) return null;
    let top = null;
    for (const g of m.games) if (g.daily[i] > 0 && (!top || g.daily[i] > top.daily[i])) top = g;
    if (top) count.set(top, (count.get(top) ?? 0) + 1);
    return top;
  });
  return { perDay, count };
}

function gameChips(m, focus) {
  return chips({ path: '/turnover', range: m.rangeKey, games: m.games, focus, total: m.games.reduce((a, g) => a + g.total, 0), format: compactUsd, anchor: '#by-game' });
}

function stackedPanel(m, focus) {
  if (!m.games.length) return card('Turnover by game, day by day', null, emptyChart('No game took a bet in these days, or the daily sync has not stored any yet.'), { id: 'by-game' });
  const own = m.games.filter(coloured).sort((a, b) => a.rank - b.rank);
  const other = m.games.some((g) => !coloured(g));
  const keys = focus ? [focus.slug] : [...own.map((g) => g.slug), ...(other ? ['other'] : [])];
  const bySlug = new Map(m.games.map((g) => [g.slug, g]));
  const colours = keys.map((key) => (key === 'other' ? OTHER_COLOUR : colourOf(bySlug.get(key))));
  const name = (key) => (key === 'other' ? 'Other' : bySlug.get(key).name);
  const rows = m.daily.map((d, i) => {
    if (!d.measured) return {};
    const row = {};
    for (const g of m.games) {
      const key = focus ? (g === focus ? g.slug : null) : coloured(g) ? g.slug : 'other';
      if (key) row[key] = (row[key] ?? 0) + g.daily[i];
    }
    return row;
  });
  const tips = m.daily.map((d, i) => ({
    label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: d.measured ? [{ name: focus ? focus.name : 'all games', value: money(focus ? focus.daily[i] : d.turnover) },
      ...(focus ? [{ name: 'share of the day', value: d.turnover > 0 ? pct(focus.daily[i] / d.turnover, 1) : DASH }] : keys.filter((key) => rows[i][key] > 0).sort((a, b) => rows[i][b] - rows[i][a])
        .map((key) => ({ name: name(key), value: formatUsd(rows[i][key]), colour: colours[keys.indexOf(key)] })))] : [{ name: 'turnover', value: DASH }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }),
  }));
  const lead = m.games[0];
  const stat = focus ? html`<b>${focus.name}</b> ${compactUsd(focus.total)}, ${pct(focus.share, 1)} of all`
    : html`<b>${lead.name}</b> leads with ${pct(lead.share)}`;
  const note = focus ? `${focus.name} alone, on its own scale. Pick All games for the stacked view.`
    : `Every game has its own colour, kept on every chart on this page${other ? '; past the palette\'s seventeen, the smallest are combined as Other, in grey' : ''}. Pick any game to chart it alone, on its own scale.`;
  return card('Turnover by game, day by day', stat, html`${gameChips(m, focus)}${wide(stackedBars({ rows, keys, labels: m.daily.map((d) => short(d.date)), colours, legend: false,
    tips, format: (v) => compactUsd(v), title: focus ? `Daily turnover, ${focus.name}` : 'Daily turnover by game', width: 900, height: 300 }))}`, { id: 'by-game', note });
}

function sharePanel(m) {
  const own = m.games.filter(coloured).sort((a, b) => a.rank - b.rank);
  const other = m.games.some((g) => !coloured(g));
  const keys = [...own.map((g) => g.slug), ...(other ? ['other'] : [])];
  const colours = keys.map((key) => (key === 'other' ? OTHER_COLOUR : colourOf(own.find((g) => g.slug === key))));
  const names = keys.map((key) => (key === 'other' ? 'Other' : own.find((g) => g.slug === key).name));
  const rows = m.daily.map((d, i) => {
    if (!d.measured || !(d.turnover > 0)) return {};
    const row = {};
    for (const g of m.games) {
      const key = coloured(g) ? g.slug : 'other';
      row[key] = (row[key] ?? 0) + (g.daily[i] / d.turnover) * 100;
    }
    return row;
  });
  const tips = m.daily.map((d, i) => ({ label: dayName(d.date),
    rows: Object.keys(rows[i]).length ? keys.filter((key) => rows[i][key] > 0).sort((a, b) => rows[i][b] - rows[i][a])
      .map((key) => ({ name: names[keys.indexOf(key)], value: `${rows[i][key].toFixed(1)}%`, colour: colours[keys.indexOf(key)] })) : [{ name: 'share', value: DASH }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) }));
  const { count } = leaders(m);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  const days = m.daily.filter((d) => d.measured && d.turnover > 0).length;
  const legend = legendRow(keys.map((key, i) => [colours[i], names[i]]));
  return card('Share of each day', top ? html`<b>${top[0].name}</b> led ${top[1]} of ${days} days` : null,
    keys.length ? html`${legend}${wide(stackedBars({ rows, keys, labels: m.daily.map((d) => short(d.date)), colours, legend: false, tips,
      format: (v) => `${Math.round(v)}%`, title: 'Each game\'s share of each day\'s turnover', width: 900, height: 260 }))}` : emptyChart('No day with turnover yet.'),
    { note: 'Every day is 100%: how the mix moves, whatever the size of the day. A new game arriving shows as a new band.' });
}

function gridPanel(m) {
  let max = 0;
  const rows = m.games.map((g) => ({
    label: g.name, href: `/game/${encodeURIComponent(g.slug)}`,
    cells: m.daily.map((d, i) => {
      if (i < g.before) return { state: 'future' };
      const v = g.daily[i];
      if (v === null) return { state: 'missed', value: null };
      max = Math.max(max, v);
      const detail = g.detail[i];
      return { state: 'measured', value: v, note: d.current ? 'Today, still filling.' : null,
        rows: [{ name: 'turnover', value: formatUsd(v) }, { name: 'bets', value: int(detail?.bets) }, { name: 'players', value: int(detail?.players) },
          { name: 'share of the day', value: d.turnover > 0 ? pct(v / d.turnover, 1) : DASH }] };
    }),
  }));
  const stat = m.games.length ? html`<b>${m.games.length}</b> games took bets` : null;
  return card('Every game, every day', stat, rows.length ? wide(heatGrid({ id: 'turnover-grid', columns: m.daily.map((d) => short(d.date)), rows, max,
    format: (v) => compactUsd(v), title: `Turnover by game and UTC day, last ${m.range} days` })) : emptyChart('No game took a bet in these days yet.'),
    { note: 'Brighter is more. A faint cell is a day before the game\'s first bet; an outline is a day the sync missed; a dark cell is a measured quiet day.' });
}

function rankPanels(m) {
  const k = m.concentration;
  const board = card('Leaderboard', m.games.length ? html`<b>${m.games.length}</b> games` : null,
    m.games.length ? hbars({ rows: m.games.map((g) => ({ key: g.slug, label: g.name, value: g.total })), tone: 'neutral', format: (v) => formatUsd(v, { decimals: 0 }),
      title: `Turnover by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 90 }) : emptyChart('No turnover in these days yet.'));
  const slotted = m.games.filter((g) => g.slot !== null).sort((a, b) => a.rank - b.rank);
  const rest = m.games.filter((g) => g.slot === null);
  const slices = [...slotted.map((g) => ({ key: g.slug, label: g.name, value: g.total, colour: colourOf(g) })),
    ...(rest.length ? [{ key: 'other', label: `Other (${rest.length})`, value: rest.reduce((a, g) => a + g.total, 0), colour: OTHER_COLOUR }] : [])];
  const total = m.games.reduce((a, g) => a + g.total, 0);
  const ring = card('Share of turnover', k ? html`top 3 <b>${pct(k.top3)}</b> · ${k.effective.toFixed(1)} effective games` : null,
    donut({ slices, title: `Share of turnover by game, last ${m.range} days`, format: (v) => formatUsd(v), centre: total ? compactUsd(total) : '' }),
    { note: 'Effective games: how many equal games would be this concentrated (1 / the sum of squared shares). One game taking everything is 1.' });
  return pair(board, ring);
}

function bumpPanel(m) {
  const series = m.ranks.series.map((s) => ({ name: s.name, colour: GAME_COLOURS[s.slot], ranks: s.ranks }));
  const { perDay } = leaders(m);
  const lastAt = m.daily.findLastIndex((d, i) => d.measured && perDay[i]);
  const legend = legendRow(series.map((s) => [s.colour, s.name]));
  const stat = lastAt >= 0 ? html`<b>${perDay[lastAt].name}</b> #1 on ${dayName(m.daily[lastAt].date)}${m.daily[lastAt].current ? ' so far' : ''}` : null;
  return card('Rank by day', stat, series.length ? html`${legend}${wide(bumpChart({ labels: m.daily.map((d) => short(d.date)), tipLabels: m.daily.map((d) => dayName(d.date)),
    series, maxRank: m.ranks.maxRank, title: 'Each colour-keyed game\'s turnover rank, day by day' }))}` : emptyChart('No game has been ranked yet.'),
  { note: 'Rank among every game that took a bet that day, 1 the biggest. A break is a day the game was not ranked: not synced, not live yet, or nothing taken.' });
}

function movementPanels(m) {
  const moved = m.games.filter((g) => g.week.change !== null).sort((a, b) => b.week.change - a.week.change);
  const fresh = m.games.filter((g) => g.week.change === null).length;
  const up = moved.filter((g) => g.week.change > 0).length;
  const wow = card('Week on week', moved.length ? html`<b>${up}</b> up · <b>${moved.length - up}</b> down` : null,
    moved.length ? hbars({ rows: moved.map((g) => ({ key: g.slug, label: g.name, value: g.week.change * 100 })), tone: 'sign',
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`, title: 'Turnover a day, last 7 full days against the 7 before', width: 480, labelWidth: 130, valueWidth: 70 })
      : emptyChart('Not enough full days yet for a week-on-week comparison.'),
    { note: `A game's average day over the last 7 full days against the 7 before them.${fresh ? ` ${fresh} game${fresh === 1 ? ' is' : 's are'} too new for the comparison and left out.` : ''}` });
  const bets = m.games.filter((g) => g.avgBet !== null).sort((a, b) => b.avgBet - a.avgBet);
  const avg = card('Average bet by game', blank(m.kpis.avgBet) ? null : html`studio <b>${formatUsd(m.kpis.avgBet)}</b>`,
    bets.length ? hbars({ rows: bets.map((g) => ({ key: g.slug, label: g.name, value: g.avgBet })), tone: 'neutral', format: (v) => formatUsd(v),
      title: `Average bet by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 70 }) : emptyChart('No bets in these days yet.'),
    { note: 'Turnover divided by bets. A feature buy is one bet at many times the base stake, so a buy-heavy game reads high.' });
  return pair(wow, avg);
}

function multiplesPanel(m) {
  return card('Each game on its own scale', m.games.length ? html`${m.games.length} games, one a card` : null,
    m.games.length ? multiples({ games: m.games, daily: m.daily, format: (v) => formatUsd(v), headline: (g) => compactUsd(g.total),
      foot: (g) => html`${weekWords(g.week)} · best ${g.best ? html`${compactUsd(g.best.value)} ${short(g.best.date)}` : DASH}` }) : emptyChart('No game took a bet in these days yet.'),
    { note: 'Every card has its own scale, so a small game\'s shape shows as clearly as a big one\'s: compare shapes here and sizes on the leaderboard.' });
}

// ------------------------------------------------------------ hour by hour
function hourPanels(m) {
  const h = m.hours;
  const byKey = new Map(h.cells.map((c) => [`${c.day}:${c.hour}`, c]));
  let max = 0;
  const rows = h.dates.map((date, day) => ({ label: dayName(date), cells: Array.from({ length: 24 }, (_, hour) => {
    const c = byKey.get(`${day}:${hour}`);
    if (!c) return { state: 'future' };
    if (c.value === null) return c.inProgress ? { state: 'future' } : { state: 'missed', value: null };
    max = Math.max(max, c.value);
    return { state: 'measured', value: c.value, note: c.inProgress ? 'This hour is still filling.' : null,
      rows: [{ name: 'turnover', value: formatUsd(c.value) }] };
  }) }));
  const any = h.cells.some((c) => c.value !== null);
  const grid = card('Hour by day', h.peak ? html`peak <b>${compactUsd(h.peak.value)}</b> ${dayName(h.peak.date)} ${hh(h.peak.hour)}:00Z` : null,
    any ? wide(heatGrid({ id: 'turnover-hours', columns: Array.from({ length: 24 }, (_, i) => hh(i)), rows, max, labelWidth: 110,
      format: (v) => compactUsd(v), title: 'Studio turnover in every UTC hour of the last 7 days' })) : emptyChart('The collector\'s trail has no turnover in the last 7 days yet.'),
    { note: `From the collector's trail. ${h.measured} of ${h.of} hours measured; an outline is an hour it missed, left empty rather than zero.` });
  const profile = card('Hour of the day', h.busiest ? html`busiest <b>${hh(h.busiest.hour)}:00Z</b>, quietest ${hh(h.quietest.hour)}:00Z` : null,
    columns({ rows: h.profile.map((r) => ({ label: hh(r.hour), tipLabel: `${hh(r.hour)}:00-${r.hour === 23 ? '24' : hh(r.hour + 1)}:00Z, mean of the last 7 days`, value: r.value })),
      tone: 'neutral', format: (v) => compactUsd(v), title: 'Mean turnover in each UTC hour, last 7 days', width: 900, height: 240 }),
    { note: 'Each hour averaged over the days that measured it: when the money moves, not how much of it there was.' });
  return html`${grid}${profile}`;
}

// ------------------------------------------------------------ poll by poll
const clock = (ts) => new Date(ts).toISOString().slice(11, 16);
const dateOf = (ts) => new Date(ts).toISOString().slice(0, 10);
/** 2.5 for a 150-second poll, 5 for a five-minute one. */
const minutesOf = (ms) => String(Math.round((ms / 60_000) * 100) / 100);

/** One fine series as bars with its line: a bar per bucket, the one still filling drawn faint, a missed one left empty. */
function fineChart(s, { lineName, title, shade = () => false }) {
  return wide(barsWithLine({ rows: s.points.map((p, i) => ({ label: clock(p.from), value: p.value, line: s.line[i], current: p.current, shade: shade(p),
    tip: { label: `${dayName(dateOf(p.from))} ${clock(p.from)}-${clock(p.to)}Z${p.current ? ' · still filling' : ''}`,
      rows: [{ name: 'turnover', value: money(p.value), colour: BLUE }, { name: lineName, value: money(s.line[i]), colour: PAIR_COLOURS[1] }],
      ...(p.value === null ? { note: 'Not measured: left empty, not zero.' } : {}) } })),
  format: (v) => compactUsd(v), barName: 'turnover', lineName, title, height: 260 }));
}

function finePanels(m) {
  const r = m.recent;
  const none = (hours) => emptyChart(`The collector's trail has no turnover in the last ${hours} hours yet.`);
  const gaps = (s, unit) => (s.measured < s.of ? ` ${s.measured} of ${s.of} ${unit} measured; the rest are left empty, not zero.` : '');
  const stat = (s, words) => (s.latest ? html`<b>${money(s.latest.value)}</b> ${words} ${clock(s.latest.to)}Z` : null);
  // Every other UTC day of hours is shaded, so midnight shows without a label.
  const day = (p) => Math.floor(p.from / 86_400_000) % 2 === 0;

  const hourly = card('Turnover per hour', stat(r.hourly, 'in the hour to'),
    r.hourly.total !== null ? fineChart(r.hourly, { lineName: 'usual for the hour', title: `Studio turnover per UTC hour, last ${r.hourly.hours} hours`, shade: day }) : none(r.hourly.hours),
    { note: `Each UTC hour of the last ${r.hourly.hours}, from the collector's trail; the faint bar is this hour, still filling, and the shading changes at 00:00Z. The line is what that hour of the day took on average over the last 7 days.${gaps(r.hourly, 'hours')}` });

  const quarter = r.quarter ? card('Turnover per 15 minutes', stat(r.quarter, 'in the quarter to'),
    r.quarter.total !== null ? fineChart(r.quarter, { lineName: 'average of the last hour', title: `Studio turnover per quarter hour, last ${r.quarter.hours} hours` }) : none(r.quarter.hours),
    { note: `Each quarter hour of the last ${r.quarter.hours} hours. The line averages the four closed quarters to each point.${gaps(r.quarter, 'quarter hours')}` }) : null;

  const mins = minutesOf(r.polls.slotMs);
  const span = minutesOf(r.polls.slotMs * r.polls.window);
  const polls = card(`Turnover per ${mins}-minute poll`, stat(r.polls, 'in the poll to'),
    r.polls.total !== null ? fineChart(r.polls, { lineName: `average of the last ${span} minutes`, title: `Studio turnover per ${mins}-minute poll, last ${r.polls.hours} hours` }) : none(r.polls.hours),
    { id: 'p-turnover-per-poll', note: `One bar per poll over the last ${r.polls.hours} hours: what was staked between one reading and the next. A missed poll leaves a gap, and the reading after it is left out rather than pinned on one bar.${gaps(r.polls, 'polls')}` });
  return html`${hourly}${quarter}${polls}`;
}

// ------------------------------------------------------------ by bet mode
function modePanels(m, state, money) {
  const md = m.modes;
  const keys = ['base', 'buys', ...(md.totals.unclassified > 0 ? ['unclassified'] : [])];
  const names = { base: 'Base play', buys: 'Feature buys', unclassified: 'Unclassified' };
  // The Sankey's own base-play and feature-buy colours: never a game's.
  const colours = [ACCENTS.mint, ACCENTS.violet, OTHER_COLOUR];
  const tips = md.rows.map((r) => {
    const total = r.base + r.buys + r.unclassified;
    return { label: dayName(r.date), rows: [{ name: 'turnover', value: formatUsd(total) },
      ...keys.map((key, i) => ({ name: names[key], value: `${formatUsd(r[key])} (${pct(total > 0 ? r[key] / total : null)})`, colour: colours[i] }))] };
  });
  const legend = legendRow(keys.map((key, i) => [colours[i], names[key]]));
  const split = card('Base play and feature buys', md.buyShare === null ? null : html`feature buys <b>${pct(md.buyShare)}</b> of turnover`,
    md.rows.length ? html`${legend}${wide(stackedBars({ rows: md.rows, keys, labels: md.rows.map((r) => short(r.date)), colours: colours.slice(0, keys.length), legend: false, tips,
      format: (v) => compactUsd(v), title: 'Daily turnover, base play against feature buys', width: 900, height: 260 }))}`
      : emptyChart('The per-mode daily rollup has no complete day in this window yet. It runs forward from the day it started, one day at a time.'),
    { note: `Complete days from the per-mode rollup${md.rows.length ? `, ${md.rows.length} of them in this window` : ''}. A mode is a feature buy when it costs more than 5 times the base bet; a mode the game no longer reports has no cost to go by and is left unclassified.` });

  // Every tile and node is labelled with its game, so each takes its own
  // colour, tail included - the same one it wears everywhere else here.
  const bySlug = new Map(m.games.map((g) => [g.slug, g]));
  const gameColour = (slug) => colourOf(bySlug.get(slug));
  const labels = Object.fromEntries([...(state.rows ?? []).map((r) => [r.name, r.label ?? r.name]), ...m.games.map((g) => [g.slug, g.name])]);
  const tree = turnoverTree(state.modeRows ?? {}, labels, money, { span: 'this month' });
  const flow = turnoverFlow(state.modeRows ?? {}, labels, money, { span: 'this month' });
  const treemap = card('This month by game and bet mode', tree.total ? html`<b>${compactUsd(tree.total)}</b> this month` : null,
    tree.total ? interactiveChart({ id: 'turnover-tree', kind: 'treemap', title: 'Turnover by game and bet mode, this month', data: treemapData(tree, gameColour) })
      : emptyChart('No per-mode turnover this month yet.'),
    { note: `${tree.headline ?? ''} Each tile's area is its turnover; hover for the figures, click a game to zoom into its modes.` });
  const sankey = card('Where this month\'s turnover goes', flow.total && flow.buys !== null ? html`<b>${pct(flow.total > 0 ? flow.buys / flow.total : null)}</b> into feature buys` : null,
    flow.total ? interactiveChart({ id: 'turnover-flow', kind: 'sankey', title: 'Studio turnover by game, then base play or feature buys, this month', data: sankeyData(flow, gameColour) })
      : emptyChart('No per-mode turnover this month yet.'),
    { note: flow.headline ?? '' });
  return html`${split}${treemap}${sankey}`;
}

// ------------------------------------------------------------ the numbers
function tables(m) {
  const games = html`<section class="panel" id="turnover-games"><div class="section-heading"><div><h2>By game</h2><p>The last ${m.range} UTC days, today so far included. Click a column to sort.</p></div>
    <div class="panel-actions"><a class="button secondary small" href="/turnover.csv${m.rangeKey === 30 ? '' : `?days=${m.rangeKey}`}" download>CSV ↓</a></div></div>
    ${m.games.length ? html`<div class="scroll"><table data-sortable="turnover-games"><thead><tr><th data-sort="text">Game</th><th data-sort="number">Turnover</th><th data-sort="number">Share</th><th data-sort="number">Bets</th><th data-sort="number">Average bet</th><th data-sort="number">Per player-day</th><th data-sort="number">A day, last 7 full</th><th data-sort="number">Week on week</th><th data-sort="number">Best day</th></tr></thead>
      <tbody>${m.games.map((g) => html`<tr><td><a href="/game/${encodeURIComponent(g.slug)}">${g.name}</a></td>${numCell(g.total, formatUsd(g.total))}${numCell(g.share, pct(g.share, 1))}${numCell(g.bets, int(g.bets))}
        ${numCell(g.avgBet, money(g.avgBet))}${numCell(g.perPlayer, money(g.perPlayer))}${numCell(g.week.value, money(g.week.value))}
        ${numCell(g.week.change, g.week.change === null ? 'new' : `${g.week.change > 0 ? '+' : ''}${Math.round(g.week.change * 100)}%`)}${numCell(g.best?.value, g.best ? html`${formatUsd(g.best.value)} <span class="dim">${short(g.best.date)}</span>` : DASH)}</tr>`)}</tbody></table></div>`
      : html`<p class="dim">No game took a bet in these days yet.</p>`}</section>`;
  const h = m.recent.hourly;
  const hours = html`<section class="panel" id="turnover-hours-table"><details class="fold" id="turnover-hours-fold"><summary><h2>By hour</h2><span class="conclusion">Every UTC hour of the last ${h.hours}, newest first.</span><span class="fold-arrow" aria-hidden="true"></span></summary>
    <div class="fold-body"><div class="scroll"><table><thead><tr><th>Hour (UTC)</th><th>Turnover</th><th>Usual for the hour</th></tr></thead>
      <tbody>${h.points.map((p, i) => [p, h.line[i]]).reverse().map(([p, usual]) => html`<tr><td>${dayName(dateOf(p.from))} ${clock(p.from)}-${clock(p.to)}Z ${p.current ? html`<span class="tag live-tag">In progress</span>` : p.value === null ? html`<span class="tag">Not measured</span>` : null}</td>
        <td>${money(p.value)}</td><td>${money(usual)}</td></tr>`)}</tbody></table></div></div></details></section>`;
  const days = html`<section class="panel" id="turnover-days"><details class="fold" id="turnover-days-fold"><summary><h2>By day</h2><span class="conclusion">Every UTC day in the window, newest first.</span><span class="fold-arrow" aria-hidden="true"></span></summary>
    <div class="fold-body"><div class="scroll"><table><thead><tr><th>Date</th><th>Turnover</th><th>7-day average</th><th>Bets</th><th>Players (summed)</th><th>Average bet</th></tr></thead>
      <tbody>${[...m.daily].reverse().map((d) => html`<tr><td>${dayName(d.date)} ${d.current ? html`<span class="tag live-tag">In progress</span>` : !d.measured ? html`<span class="tag">Not synced</span>` : null}</td>
        <td>${money(d.measured ? d.turnover : null)}</td><td>${money(d.avg7)}</td><td>${int(d.bets)}</td><td>${int(d.players)}</td><td>${money(d.avgBet)}</td></tr>`)}</tbody></table></div></div></details></section>`;
  return html`${games}${days}${hours}`;
}

const definitions = html`<section class="panel definitions"><div class="section-heading"><h2>How these are counted</h2></div>
  <div class="definition-grid">
    <div><h3>Turnover</h3><p>The total staked: every bet's cost, feature buys included. Per UTC day from the studio endpoint through the daily sync, which keeps the last six months.</p></div>
    <div><h3>Today and the hours</h3><p>Today’s total comes from Engine’s UTC-day report. The hourly history uses the collector’s poll readings.</p></div>
    <div><h3>Month to date</h3><p>The roster's month-to-date turnover, the figure the Engine dashboard shows. The projection adds the last 7 full days' average for every day left.</p></div>
    <div><h3>Players</h3><p>Summed across games, so one person playing two games counts twice: per player-day, not per person.</p></div>
    <div><h3>Feature buys</h3><p>A bet mode that costs more than 5 times the base bet. The split comes from the per-mode rollup, which runs forward from the day it started.</p></div>
    <div><h3>Not measured</h3><p>A day the sync missed or an hour the collector missed is a gap or a dash, never a zero. A quiet day that was measured is a zero.</p></div>
  </div></section>`;

// ------------------------------------------------------------ the page
/** The turnover page, from the dashboard state. `days` is the range picked (7, 14 or 30), `game` a game to chart alone. */
export function renderTurnover({ state, days = null, game = null }) {
  const now = Number(state.now) || Date.now();
  const money = state.money ?? DEFAULT_MONEY;
  const m = turnoverModel({ snapshot: state.dailySnapshot ?? {}, now, money, days, rows: state.rows ?? [], teamTrail: state.teamTrail ?? [],
    history: state.history?.team ?? [], modeDays: state.modeDays ?? {}, modeRows: state.modeRows ?? {}, slotMs: periodMs(state.pollMinutes ?? 2.5) });
  const focus = m.games.find((g) => g.slug === game) ?? null;
  const picker = rangePicker('/turnover', m.rangeKey, focus?.slug);

  const body = html`<div class="page-heading"><div><div class="eyebrow">WHAT PLAYERS STAKED</div><h1>Turnover<span>.</span></h1>
      <p>Every dollar bet across the studio - by day, by game, by hour and by bet mode. The last ${m.range} UTC days, today still filling.</p></div>${picker}</div>
  ${syncNotices(m.daily, m.range, m.stale)}
  ${tiles(m)}
  ${section('DAY BY DAY', 'How much, and when', 'Every UTC day, the month so far and where it is heading, and the shape of the week.')}
  ${dayPanels(m)}
  ${section('GAME BY GAME', 'Where it comes from', 'Which games take the money, how the mix moves, and who is rising or falling.')}
  ${stackedPanel(m, focus)}
  ${sharePanel(m)}
  ${gridPanel(m)}
  ${rankPanels(m)}
  ${bumpPanel(m)}
  ${movementPanels(m)}
  ${multiplesPanel(m)}
  ${section('HOUR BY HOUR', 'When it moves', 'The last 48 hours by the hour, the last 12 by the quarter hour and the last 3 poll by poll; then the last 7 days, hour by hour. All from the collector\'s trail.')}
  ${finePanels(m)}
  ${hourPanels(m)}
  ${section('BY BET MODE', 'What it buys', 'Base play against feature buys, and where this month\'s turnover goes.')}
  ${modePanels(m, state, money)}
  ${section('THE NUMBERS', 'Every figure above', 'The tables behind the charts, and a CSV of every game on every day.')}
  ${tables(m)}
  ${definitions}`;
  return shell({ state, body, active: 'turnover', title: 'Turnover' });
}

/** Every game on every synced day of the range, as CSV. */
export function turnoverCsv({ state, days = null }) {
  const now = Number(state.now) || Date.now();
  const rows = turnoverRows({ snapshot: state.dailySnapshot ?? {}, now, money: state.money ?? DEFAULT_MONEY, days });
  return csvOf(['date', 'game', 'name', 'turnover_usd', 'bets', 'players', 'in_progress'],
    rows.map((r) => [r.date, r.slug, r.name, r.turnover === null ? null : Number(r.turnover.toFixed(6)), r.bets, r.players, r.current]));
}
