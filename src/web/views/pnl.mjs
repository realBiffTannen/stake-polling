/**
 * The Profit / Loss page: the studio's share of what the house won, drawn
 * every way worth looking at, against what the games' own edge says it
 * should have been.
 *
 * Every figure comes from insights/pnl.mjs (and, for this month's noise
 * bands, conclusions.mjs); this file only chooses how each is drawn. Sign is
 * carried by position - above or below a zero line - before colour; a game's
 * colour is its identity (metric-parts.mjs) and never its sign.
 */

import { html } from '../html.mjs';
import { int, blank, DASH } from '../format.mjs';
import { formatUsd, formatUsdSigned, DEFAULT_MONEY } from '../../money.mjs';
import { shell } from './shell.mjs';
import { numCell } from './parts.mjs';
import { compactUsd, kpi, wide, thin } from './today.mjs';
import { hh, dayName, short, pct, colourOf, pageHref, card, pair, section, versus, spark, rangePicker, gameChips, syncNotices, csvOf, multiples } from './metric-parts.mjs';
import { barsWithLine, signedArea } from '../charts/daily.mjs';
import { divergingStack, waterfall } from '../charts/diverging.mjs';
import { dayCurve } from '../charts/day.mjs';
import { lineChart } from '../charts/line.mjs';
import { columns } from '../charts/columns.mjs';
import { hbars, bandChart, PAIR_COLOURS } from '../charts/hbars.mjs';
import { heatGrid } from '../charts/grid.mjs';
import { emptyChart } from '../charts/interactive.mjs';
import { gameBands, bandHeadline } from '../../insights/conclusions.mjs';
import { pnlModel, pnlRows } from '../../insights/pnl.mjs';

const PATH = '/pnl';
const signed = (v) => (blank(v) ? DASH : formatUsdSigned(v));
const cs = (v) => compactUsd(v, { signed: true });
const tone = (v) => (blank(v) ? '' : v < 0 ? 'bad' : 'good');
const pp = (v, dp = 2) => (blank(v) ? DASH : `${(Number(v) * 100).toFixed(dp)}%`);

/** A /pnl link carrying the range and the picked game. */
export const pnlHref = (args, hash = '') => pageHref(PATH, args, hash);

// ------------------------------------------------------------ the tiles
function tiles(m) {
  const k = m.kpis, w = k.window;
  const monthName = k.month.label.split(' ')[0];
  const streak = k.streak ? ` · ${k.streak.days} ${k.streak.sign > 0 ? 'up' : 'down'} in a row` : '';
  return html`<div class="kpi-grid kpi-6">
    ${kpi({ label: 'Studio P/L today', value: signed(k.today.value), tone: tone(k.today.value),
      change: versus(k.today.value, k.today.yesterday, 'the same hours yesterday', { kind: 'usd' }),
      visual: spark(thin(k.today.points.map((p) => p.value), 64), tone(k.today.value) || 'blue') })}
    ${kpi({ label: `${monthName} to date`, value: signed(k.month.value), tone: tone(k.month.value),
      change: versus(k.month.value, k.month.expected, `${cs(k.month.expected)} expected at the edge`, { kind: 'usd' }) })}
    ${kpi({ label: `Last ${m.range} days`, value: signed(w.total), tone: tone(w.total),
      change: html`<div class="kpi-delta none">${w.up} days up · ${w.down} down${streak}</div>`,
      visual: spark(m.daily.map((d) => d.running), tone(w.total) || 'blue') })}
    ${kpi({ label: `Luck, last ${m.range} days`, value: signed(w.luck), tone: tone(w.luck),
      change: html`<div class="kpi-delta none">house margin ${pp(w.margin)} against a ${pp(w.edge)} edge</div>`,
      visual: spark(m.daily.map((d) => d.luck), tone(w.luck) || 'blue') })}
    ${kpi({ label: 'Best day', value: signed(k.best?.value), tone: tone(k.best?.value),
      change: k.best ? html`<div class="kpi-delta flat">${dayName(k.best.date)}${k.best.current ? ' (so far)' : ''}</div>` : html`<div class="kpi-delta none">no day synced yet</div>` })}
    ${kpi({ label: 'Worst day', value: signed(k.worst?.value), tone: tone(k.worst?.value),
      change: k.worst ? html`<div class="kpi-delta flat">${dayName(k.worst.date)}${k.worst.current ? ' (so far)' : ''}</div>` : html`<div class="kpi-delta none">no day synced yet</div>` })}
  </div>`;
}

// ------------------------------------------------------------ today
function todayPanel(m) {
  const c = m.curve;
  const last = [...c.today].reverse().find((p) => !blank(p.value));
  return card('Running studio P/L today', last ? html`<b class="${last.value < 0 ? 'bad' : 'good'}">${formatUsdSigned(last.value)}</b> at ${new Date(last.ts).toISOString().slice(11, 16)}Z` : null,
    wide(dayCurve({ id: 'pnl-today', from: c.from, now: m.now, polarity: true, height: 300, format: formatUsdSigned,
      title: 'Running studio P/L since 00:00Z, today against yesterday',
      series: [{ name: 'Today', colour: '#4a8ff5', area: true, points: c.today }, ...(c.yesterday.length ? [{ name: 'Yesterday', ghost: true, points: c.yesterday }] : [])] })),
    { cls: 'today-hero', note: 'Green above zero, red below. The dashed line shows yesterday.' });
}

// ------------------------------------------------------------ day by day
function dayTip(d) {
  return { label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: [{ name: 'studio P/L', value: signed(d.measured ? d.profit : null), colour: d.profit < 0 ? '#ff8796' : '#7fdec1' },
      { name: '7-day average', value: signed(d.avg7), colour: PAIR_COLOURS[1] },
      { name: 'expected at the edge', value: signed(d.expected) }, { name: 'luck', value: signed(d.luck) },
      { name: 'turnover', value: blank(d.turnover) ? DASH : formatUsd(d.turnover) }, { name: 'house margin', value: pp(d.margin) }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) };
}

function dayPanels(m) {
  const k = m.kpis;
  const hero = card('Studio P/L per day', !blank(k.pace.value) ? html`<b class="${k.pace.value < 0 ? 'bad' : 'good'}">${cs(k.pace.value)}</b> a day over the last 7 full days` : null,
    wide(barsWithLine({ rows: m.daily.map((d) => ({ label: short(d.date), value: d.measured ? d.profit : null, line: d.avg7, current: d.current, weekend: d.weekday >= 5, tip: dayTip(d) })),
      tone: 'sign', format: cs, barName: 'studio P/L', lineName: '7-day average', title: `Studio P/L per UTC day, last ${m.range} days`, height: 300 })),
    { cls: 'today-hero', note: 'Each UTC day from the daily sync, either side of zero; the faint bar is today, still filling. The line averages the 7 complete days to each date.' });

  const last = [...m.daily].reverse().find((d) => d.running !== null);
  const runningPanel = card('Running P/L against expected', last ? html`luck <b class="${last.running - last.expectedRunning < 0 ? 'bad' : 'good'}">${formatUsdSigned(last.running - last.expectedRunning)}</b>` : null,
    wide(signedArea({ id: 'pnl-running', labels: m.daily.map((d) => short(d.date)), tipLabels: m.daily.map((d) => dayName(d.date)), values: m.daily.map((d) => d.running),
      reference: m.daily.map((d) => d.expectedRunning), name: 'studio P/L', referenceName: 'expected at the edge', format: cs, height: 280,
      title: `Running studio P/L over the last ${m.range} days, against where the games' edge says it should be` })),
    { note: 'Solid: the running total from the start of the window, green above zero and red below. Dashed: the same days at exactly each game\'s edge. The gap between them is luck, which shrinks relative to turnover as play grows.' });

  const dd = card('Drawdown', !blank(k.drawdown) && k.drawdown < 0 ? html`deepest <b class="bad">${formatUsdSigned(k.drawdown)}</b>` : html`<b>none</b>`,
    signedArea({ id: 'pnl-drawdown', labels: m.daily.map((d) => short(d.date)), tipLabels: m.daily.map((d) => dayName(d.date)), values: m.daily.map((d) => d.drawdown),
      name: 'below the peak', format: cs, lossOnly: true, width: 560, height: 240, title: 'How far the running P/L sits below its best point so far' }),
    { note: 'How far the running total sits below its highest point so far in the window (starting from zero). At zero it is at a new high.' });

  const bins = m.histogram;
  const binLabel = (b) => `${cs(b.from)} to ${cs(b.to)}`;
  const hist = card('How the days fall', bins.length ? html`<b>${m.kpis.window.up}</b> up · <b>${m.kpis.window.down}</b> down` : null,
    bins.length ? columns({ rows: bins.map((b) => ({ label: cs(b.from), tipLabel: binLabel(b), value: b.count, tone: b.to <= 0 ? 'neg' : 'pos' })),
      tone: 'neutral', format: (v) => int(v), title: 'Complete days by studio P/L', width: 560, height: 240 }) : emptyChart('No complete day synced yet.'),
    { note: 'Complete days in the window, counted by their P/L. Red bins are losing days, green winning ones; a long left tail is the skew of the payouts.' });

  const marginChart = card('House margin against the edge', blank(k.window.margin) ? null : html`<b>${pp(k.window.margin)}</b> against ${pp(k.window.edge)}`,
    lineChart({ labels: m.daily.map((d) => short(d.date)), tipLabels: m.daily.map((d) => dayName(d.date)), format: (v) => `${Number(v).toFixed(1)}%`, width: 560, height: 260,
      title: 'Running house margin over the window against the expected edge',
      series: [{ name: 'house margin so far', colour: '#4a8ff5', values: m.daily.map((d) => (d.runningMargin === null ? null : d.runningMargin * 100)) },
        { name: 'edge', colour: PAIR_COLOURS[1], dash: true, values: m.daily.map((d) => (d.runningEdge === null ? null : d.runningEdge * 100)) }] }),
    { note: 'Gross house win over turnover from the start of the window to each day, against the edge weighted the same way. A single day swings wildly; the running figure settles towards the edge as play grows - or does not, which is worth a look.' });

  const got = m.weekdays.filter((w) => w.value !== null);
  const bestDay = got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const week = card('Day of the week', bestDay ? html`best <b>${bestDay.name}</b>, ${cs(bestDay.value)} a day` : null,
    columns({ rows: m.weekdays.map((w) => ({ label: w.name, tipLabel: `${w.name} · mean of ${w.n} day${w.n === 1 ? '' : 's'}`, value: w.value })),
      tone: 'sign', format: cs, title: 'Mean studio P/L on each weekday', width: 560, height: 260 }),
    { note: 'The mean of the complete days in the window. A handful of days each, and P/L is mostly luck: read it as a hint at most.' });

  return html`${hero}${runningPanel}${pair(dd, hist)}${pair(marginChart, week)}`;
}

// ------------------------------------------------------------ game by game
function stackedPanel(m, focus) {
  if (!m.games.length) return card('P/L by game, day by day', null, emptyChart('No game took a bet in these days, or the daily sync has not stored any yet.'), { id: 'by-game' });
  const shown = (focus ? [focus] : m.games).slice().sort((a, b) => a.rank - b.rank);
  const keys = shown.map((g) => g.slug), colours = shown.map(colourOf);
  const rows = m.daily.map((d, i) => (d.measured ? Object.fromEntries(shown.map((g) => [g.slug, g.daily[i]])) : {}));
  const tips = m.daily.map((d, i) => ({ label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: d.measured ? [{ name: focus ? focus.name : 'all games', value: signed(focus ? focus.daily[i] : d.profit) },
      ...(focus ? [] : shown.filter((g) => g.daily[i]).sort((a, b) => b.daily[i] - a.daily[i]).map((g) => ({ name: g.name, value: formatUsdSigned(g.daily[i]), colour: colourOf(g) })))] : [{ name: 'studio P/L', value: DASH }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) }));
  const stat = focus ? html`<b>${focus.name}</b> <span class="${focus.total < 0 ? 'bad' : 'good'}">${formatUsdSigned(focus.total)}</span>` : html`<b>${m.games.filter((g) => g.total > 0).length}</b> games up · <b>${m.games.filter((g) => g.total < 0).length}</b> down`;
  return card('P/L by game, day by day', stat, html`${gameChips({ path: PATH, range: m.rangeKey, games: m.games, focus, total: m.kpis.window.total, format: cs, anchor: '#by-game' })}
    ${wide(divergingStack({ rows, keys, colours, labels: m.daily.map((d) => short(d.date)), tips, format: cs, title: focus ? `Daily studio P/L, ${focus.name}` : 'Daily studio P/L by game', height: 320 }))}`,
  { id: 'by-game', note: `Each game in its own colour: gains stack above zero, losses below, and the white tick is the day's net.${focus ? ` ${focus.name} alone - pick All games for everything.` : ' Pick any game to chart it alone.'}` });
}

function gridPanel(m) {
  let max = 0;
  const rows = m.games.map((g) => ({ label: g.name, href: `/game/${encodeURIComponent(g.slug)}`,
    cells: m.daily.map((d, i) => {
      if (i < g.before) return { state: 'future' };
      const v = g.daily[i];
      if (v === null) return { state: 'missed', value: null };
      max = Math.max(max, Math.abs(v));
      const det = g.detail[i];
      return { state: 'measured', value: v, note: d.current ? 'Today, still filling.' : null,
        rows: [{ name: 'studio P/L', value: formatUsdSigned(v) }, { name: 'turnover', value: formatUsd(det?.turnover ?? 0) },
          { name: 'house margin', value: det?.turnover > 0 ? pp(det.gross / det.turnover) : DASH }] };
    }) }));
  return card('Every game, every day', m.games.length ? html`<b>${m.games.length}</b> games` : null,
    rows.length ? wide(heatGrid({ id: 'pnl-grid', columns: m.daily.map((d) => short(d.date)), rows, max, diverging: true, format: cs,
      title: `Studio P/L by game and UTC day, last ${m.range} days` })) : emptyChart('No game took a bet in these days yet.'),
    { note: 'Green is a gain, red a loss, grey about even; brighter is bigger. A faint cell is a day before the game\'s first bet; an outline a day the sync missed.' });
}

function contributionPanels(m) {
  const order = [...m.games.filter((g) => g.total >= 0), ...m.games.filter((g) => g.total < 0).sort((a, b) => b.total - a.total)];
  const fall = card('How the total is made', blank(m.kpis.window.total) ? null : html`<b class="${m.kpis.window.total < 0 ? 'bad' : 'good'}">${formatUsdSigned(m.kpis.window.total)}</b>`,
    m.games.length ? waterfall({ rows: order.map((g) => ({ label: g.name, value: g.total, colour: colourOf(g), href: `/game/${encodeURIComponent(g.slug)}` })),
      format: cs, title: `Studio P/L built game by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 70 }) : emptyChart('No turnover in these days yet.'),
    { note: 'Winners first, climbing from zero, then the losers taking it back down to the total.' });
  const lucky = [...m.games].sort((a, b) => b.luck - a.luck);
  const luck = card('Luck by game', lucky.length ? html`<b>${lucky.filter((g) => g.luck > 0).length}</b> ahead of their edge` : null,
    lucky.length ? hbars({ rows: lucky.map((g) => ({ key: g.slug, label: g.name, value: g.luck })), tone: 'sign', format: cs,
      title: `Studio P/L above or below expected, by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 70 }) : emptyChart('No turnover in these days yet.'),
    { note: 'Each game\'s studio P/L less what its turnover would have made at exactly its edge. Luck, not skill: it evens out with volume.' });
  return pair(fall, luck);
}

function bandPanel(m, state) {
  const labels = Object.fromEntries([...(state.rows ?? []).map((r) => [r.name, r.label ?? r.name]), ...m.games.map((g) => [g.slug, g.name])]);
  const bands = gameBands(state.modeRows ?? {}, state.math ?? {}, labels);
  return card('Luck or fault? This month', bands.length ? bandHeadline(bands, 'games') : null,
    bands.length ? bandChart({ rows: bands, format: (v) => `${(Number(v) * 100).toFixed(1)}%`, title: 'House margin this month against the captured edge' })
      : emptyChart('No per-mode figures this month, or no captured models to judge them against.'),
    { note: 'Dot: this month\'s house margin. Tick: the captured edge. Shaded: ±2 standard errors, built per mode from the captured sigma. Inside the band is luck; far outside it deserves a look.' });
}

function multiplesPanel(m) {
  return card('Each game on its own scale', m.games.length ? html`${m.games.length} games, one a card` : null,
    m.games.length ? multiples({ games: m.games, daily: m.daily, format: (v) => formatUsdSigned(v), signed: true, name: 'studio P/L',
      headline: (g) => html`<span class="${g.total < 0 ? 'bad' : 'good'}">${cs(g.total)}</span>`,
      foot: (g) => html`<span class="up">${g.up} up</span> · <span class="down">${g.down} down</span> · margin ${pp(g.margin, 1)} vs ${pp(g.edge, 1)}` }) : emptyChart('No game took a bet in these days yet.'),
    { note: 'Every card on its own scale, gains above its zero and losses below: compare shapes here, sizes on the waterfall.' });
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
    max = Math.max(max, Math.abs(c.value));
    return { state: 'measured', value: c.value, note: c.inProgress ? 'This hour is still filling.' : null, rows: [{ name: 'studio P/L', value: formatUsdSigned(c.value) }] };
  }) }));
  const any = h.cells.some((c) => c.value !== null);
  const grid = card('Hour by day', h.worst ? html`worst <b class="bad">${cs(h.worst.value)}</b> ${dayName(h.worst.date)} ${hh(h.worst.hour)}:00Z` : null,
    any ? wide(heatGrid({ id: 'pnl-hours', columns: Array.from({ length: 24 }, (_, i) => hh(i)), rows, max, diverging: true, labelWidth: 110, format: cs,
      title: 'Studio P/L in every UTC hour of the last 7 days' })) : emptyChart('The collector\'s trail has no P/L in the last 7 days yet.'),
    { note: `From the collector's trail. ${h.measured} of ${h.of} hours measured${h.best ? `; best ${formatUsdSigned(h.best.value)} on ${dayName(h.best.date)} at ${hh(h.best.hour)}:00Z` : ''}. An outline is an hour it missed.` });
  const profile = card('Hour of the day', null,
    columns({ rows: h.profile.map((r) => ({ label: hh(r.hour), tipLabel: `${hh(r.hour)}:00-${r.hour === 23 ? '24' : hh(r.hour + 1)}:00Z, mean of the last 7 days`, value: r.value })),
      tone: 'sign', format: cs, title: 'Mean studio P/L in each UTC hour, last 7 days', width: 900, height: 240 }),
    { note: 'Each hour averaged over the days that measured it. One big win moves an hour a long way: this is where luck landed, not a pattern to plan by.' });
  return html`${grid}${profile}`;
}

// ------------------------------------------------------------ the numbers
function tables(m) {
  const games = html`<section class="panel" id="pnl-games"><div class="section-heading"><div><h2>By game</h2><p>The last ${m.range} UTC days, today so far included. Click a column to sort.</p></div>
    <div class="panel-actions"><a class="button secondary small" href="/pnl.csv${m.rangeKey === 30 ? '' : `?days=${m.rangeKey}`}" download>CSV ↓</a></div></div>
    ${m.games.length ? html`<div class="scroll"><table data-sortable="pnl-games"><thead><tr><th data-sort="text">Game</th><th data-sort="number">Studio P/L</th><th data-sort="number">Expected</th><th data-sort="number">Luck</th><th data-sort="number">Gross win</th><th data-sort="number">Turnover</th><th data-sort="number">House margin</th><th data-sort="number">Edge</th><th data-sort="number">Days up</th><th data-sort="number">Best day</th><th data-sort="number">Worst day</th></tr></thead>
      <tbody>${m.games.map((g) => html`<tr><td><a href="/game/${encodeURIComponent(g.slug)}">${g.name}</a></td>${numCell(g.total, html`<span class="${g.total < 0 ? 'bad' : 'good'}">${formatUsdSigned(g.total)}</span>`)}${numCell(g.expected, formatUsdSigned(g.expected))}
        ${numCell(g.luck, formatUsdSigned(g.luck))}${numCell(g.gross, formatUsdSigned(g.gross))}${numCell(g.turnover, formatUsd(g.turnover))}${numCell(g.margin, pp(g.margin))}${numCell(g.edge, pp(g.edge))}
        ${numCell(g.up, `${g.up} of ${g.up + g.down}`)}${numCell(g.best?.value, g.best ? html`${formatUsdSigned(g.best.value)} <span class="dim">${short(g.best.date)}</span>` : DASH)}${numCell(g.worst?.value, g.worst ? html`${formatUsdSigned(g.worst.value)} <span class="dim">${short(g.worst.date)}</span>` : DASH)}</tr>`)}</tbody></table></div>`
      : html`<p class="dim">No game took a bet in these days yet.</p>`}</section>`;
  const days = html`<section class="panel" id="pnl-days"><details class="fold" id="pnl-days-fold"><summary><h2>By day</h2><span class="conclusion">Every UTC day in the window, newest first.</span><span class="fold-arrow" aria-hidden="true"></span></summary>
    <div class="fold-body"><div class="scroll"><table><thead><tr><th>Date</th><th>Studio P/L</th><th>Expected</th><th>Luck</th><th>Running</th><th>Turnover</th><th>House margin</th><th>Edge</th></tr></thead>
      <tbody>${[...m.daily].reverse().map((d) => html`<tr><td>${dayName(d.date)} ${d.current ? html`<span class="tag live-tag">In progress</span>` : !d.measured ? html`<span class="tag">Not synced</span>` : null}</td>
        <td class="${d.profit < 0 ? 'bad' : ''}">${signed(d.measured ? d.profit : null)}</td><td>${signed(d.expected)}</td><td>${signed(d.luck)}</td><td>${signed(d.running)}</td>
        <td>${blank(d.turnover) ? DASH : formatUsd(d.turnover)}</td><td>${pp(d.margin)}</td><td>${pp(d.edge)}</td></tr>`)}</tbody></table></div></div></details></section>`;
  return html`${games}${days}`;
}

const definitions = html`<section class="panel definitions"><div class="section-heading"><h2>How these are counted</h2></div>
  <div class="definition-grid">
    <div><h3>Studio P/L</h3><p>The studio's share of the gross house win (bets taken less wins paid), at each game's own rate: 10%, or 5% for a split game. Engine's reported share is used wherever it gives one. Positive when the house won. The daily sync reads Engine’s UTC-day report. The seven-day hourly history comes from the collector.</p></div>
    <div><h3>Expected, and luck</h3><p>Expected is the same share of turnover times each game's edge: what the studio would have made had every game paid out exactly its RTP. Luck is P/L less expected. Engine's own "Expected" column is three quarters of this (7.5%, or 3.75% for a split game); this page uses the studio's full share so the two compare.</p></div>
    <div><h3>House margin and edge</h3><p>Margin is the gross house win over turnover; edge is the games' own expectation of it (one less RTP), weighted by turnover. Over enough play the margin settles on the edge.</p></div>
    <div><h3>Month to date</h3><p>The roster's month-to-date studio P/L - the Engine dashboard's figure. What is actually settled also carries last month's deficit: see Settlement.</p></div>
    <div><h3>Drawdown</h3><p>How far the running total sits below the best it has been in the window, starting from zero.</p></div>
    <div><h3>Not measured</h3><p>A day the sync missed or an hour the collector missed is a gap or a dash, never a zero. A measured day that broke even is a zero.</p></div>
  </div></section>`;

// ------------------------------------------------------------ the page
/** The Profit / Loss page, from the dashboard state. `days` is the range (7, 14 or 30), `game` a game to chart alone. */
export function renderPnl({ state, days = null, game = null }) {
  const now = Number(state.now) || Date.now();
  const money = state.money ?? DEFAULT_MONEY;
  const m = pnlModel({ snapshot: state.dailySnapshot ?? {}, now, money, days, rows: state.rows ?? [], teamTrail: state.teamTrail ?? [], history: state.history?.team ?? [] });
  const focus = m.games.find((g) => g.slug === game) ?? null;
  const body = html`<div class="page-heading"><div><div class="eyebrow">WHAT THE STUDIO KEPT</div><h1>Profit / Loss<span>.</span></h1>
      <p>The studio's share of what the house won, at each game's own rate - by day, by game and by hour - against what the games' own edge says it should be. The last ${m.range} UTC days, today still filling.</p></div>${rangePicker(PATH, m.rangeKey, focus?.slug)}</div>
  ${syncNotices(m.daily, m.range, m.stale)}
  ${tiles(m)}
  ${section('TODAY', 'Since midnight', 'Today\'s running P/L on the whole UTC day, yesterday behind it.')}
  ${todayPanel(m)}
  ${section('DAY BY DAY', 'Up, down, and against the edge', 'Every UTC day, the running total against what the edge expects, the drawdowns and the spread of days.')}
  ${dayPanels(m)}
  ${section('GAME BY GAME', 'Who won it, who gave it back', 'Each game\'s share of the P/L, day by day, and how much of it is luck.')}
  ${stackedPanel(m, focus)}
  ${gridPanel(m)}
  ${contributionPanels(m)}
  ${bandPanel(m, state)}
  ${multiplesPanel(m)}
  ${section('HOUR BY HOUR', 'When it swung', 'The last 7 days, hour by hour, from the collector\'s trail.')}
  ${hourPanels(m)}
  ${section('THE NUMBERS', 'Every figure above', 'The tables behind the charts, and a CSV of every game on every day.')}
  ${tables(m)}
  ${definitions}`;
  return shell({ state, body, active: 'pnl', title: 'Profit / Loss' });
}

/** Every game on every synced day of the range, as CSV. */
export function pnlCsv({ state, days = null }) {
  const now = Number(state.now) || Date.now();
  const rows = pnlRows({ snapshot: state.dailySnapshot ?? {}, now, money: state.money ?? DEFAULT_MONEY, days });
  const fix = (v) => (v === null || v === undefined ? null : Number(Number(v).toFixed(6)));
  return csvOf(['date', 'game', 'name', 'studio_pnl_usd', 'gross_win_usd', 'expected_usd', 'turnover_usd', 'in_progress'],
    rows.map((r) => [r.date, r.slug, r.name, fix(r.profit), fix(r.gross), fix(r.expected), fix(r.turnover), r.current]));
}
