/**
 * The Traffic page: how many people are playing and how much they play -
 * players online, bets and daily players - whatever they stake.
 *
 * Every figure comes from insights/traffic.mjs; this file only chooses how
 * each is drawn. Players online is a level (read at each poll), bets are a
 * count: they are never drawn on one axis. A game's colour is its identity,
 * the same as on the Turnover and Profit / Loss pages (metric-parts.mjs).
 */

import { html } from '../html.mjs';
import { int, blank, DASH, utcHm } from '../format.mjs';
import { DEFAULT_MONEY } from '../../money.mjs';
import { shell } from './shell.mjs';
import { numCell } from './parts.mjs';
import { kpi, wide, thin } from './today.mjs';
import { hh, dayName, short, pct, colourOf, coloured, pageHref, card, pair, section, versus, spark, rangePicker, gameChips, legendRow, syncNotices, csvOf, multiples, weekWords } from './metric-parts.mjs';
import { barsWithLine } from '../charts/daily.mjs';
import { dayCurve } from '../charts/day.mjs';
import { timeLine } from '../charts/time.mjs';
import { lineChart } from '../charts/line.mjs';
import { columns } from '../charts/columns.mjs';
import { stackedBars } from '../charts/bars.mjs';
import { hbars, PAIR_COLOURS } from '../charts/hbars.mjs';
import { OTHER_COLOUR } from '../charts/donut.mjs';
import { heatGrid } from '../charts/grid.mjs';
import { emptyChart, ACCENTS } from '../charts/interactive.mjs';
import { trafficModel, trafficRows } from '../../insights/traffic.mjs';

const PATH = '/traffic';
const TEAL = ACCENTS.online;
const BLUE = ACCENTS.turnover;
const ints = (v) => int(v);
/** Short counts for axes: 950, 1.2k, 15k, 1.1M. */
const compact = (v) => {
  const a = Math.abs(Number(v));
  return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : `${Math.round(v)}`;
};

/** A /traffic link carrying the range and the picked game. */
export const trafficHref = (args, hash = '') => pageHref(PATH, args, hash);

// ------------------------------------------------------------ the tiles
function tiles(m) {
  const k = m.kpis;
  const peak = k.peak.today;
  return html`<div class="kpi-grid kpi-6">
    ${kpi({ label: 'Players online now', value: ints(k.online.value), change: versus(k.online.value, k.online.yesterday, 'this time yesterday'),
      visual: spark(thin(m.curves.online.today.map((p) => p.value), 64), 'blue') })}
    ${kpi({ label: 'Peak online today', value: peak ? ints(peak.value) : DASH,
      change: peak ? html`<div class="kpi-delta flat">at ${utcHm(peak.ts)}${k.peak.yesterday ? html` <span>· yesterday's peak ${ints(k.peak.yesterday.value)} at ${utcHm(k.peak.yesterday.ts)}</span>` : null}</div>` : html`<div class="kpi-delta none">no reading today yet</div>` })}
    ${kpi({ label: 'Bets today', value: ints(k.bets.value), change: versus(k.bets.value, k.bets.yesterday, 'the same hours yesterday'),
      visual: spark(thin(k.bets.points.map((p) => p.value), 64), 'blue') })}
    ${kpi({ label: 'Players a day, last 7 full days', value: ints(k.playersDay.value), change: versus(k.playersDay.value, k.playersDay.prior, 'the 7 before'),
      visual: spark(m.daily.filter((d) => !d.current).map((d) => d.playersAvg), 'blue') })}
    ${kpi({ label: 'Bets a day, last 7 full days', value: ints(k.betsDay.value), change: versus(k.betsDay.value, k.betsDay.prior, 'the 7 before'),
      visual: spark(m.daily.filter((d) => !d.current).map((d) => d.betsAvg), 'blue') })}
    ${kpi({ label: 'Bets per player-day', value: blank(k.window.perPlayer) ? DASH : Number(k.window.perPlayer).toFixed(1),
      change: html`<div class="kpi-delta none">${ints(k.window.bets)} bets by ${ints(k.window.players)} player-days, last ${m.range} days</div>`,
      visual: spark(m.daily.map((d) => d.perPlayer), 'blue') })}
  </div>`;
}

// ------------------------------------------------------------ today
function todayPanels(m) {
  const c = m.curves;
  const got = c.online.today.filter((p) => !blank(p.value));
  const last = got.at(-1);
  const online = card('Players online today', last ? html`<b>${ints(last.value)}</b> online at ${utcHm(last.ts)}` : null,
    wide(dayCurve({ id: 'traffic-online', from: c.from, now: m.now, format: ints, height: 300, title: 'Players online at each poll today, against yesterday',
      series: [{ name: 'Today', colour: TEAL, area: true, points: c.online.today }, ...(c.online.yesterday.length ? [{ name: 'Yesterday', ghost: true, points: c.online.yesterday }] : [])] })),
    { cls: 'today-hero', note: 'Each poll\'s reading on the whole UTC day; yesterday dashed behind. A stretch the collector missed breaks the line.' });
  const lastBets = [...c.bets.today].reverse().find((p) => !blank(p.value));
  const bets = card('Bets through the day', lastBets ? html`<b>${ints(lastBets.value)}</b> by ${utcHm(lastBets.ts)}` : null,
    wide(dayCurve({ id: 'traffic-bets', from: c.from, now: m.now, format: compact, height: 260, title: 'Running bets since 00:00Z, today against yesterday',
      series: [{ name: 'Today', colour: BLUE, area: true, points: c.bets.today }, ...(c.bets.yesterday.length ? [{ name: 'Yesterday', ghost: true, points: c.bets.yesterday }] : [])] })),
    { note: 'The running count of bets since midnight UTC. A steeper line is a busier stretch.' });
  return html`${online}${bets}`;
}

// ------------------------------------------------------------ the last 7 days
function weekPanels(m) {
  const pts = m.online7;
  const got = pts.filter((p) => !blank(p.value));
  const peak = got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const line = card('Players online, the last 7 days', peak ? html`peak <b>${ints(peak.value)}</b> ${dayName(new Date(peak.ts).toISOString().slice(0, 10))} ${utcHm(peak.ts)}` : null,
    wide(timeLine({ points: pts, title: 'players online', format: ints, colour: TEAL, height: 240 })),
    { note: 'Each point is the peak of 15 minutes of polls. A missed stretch breaks the line.' });

  const grid = (hours, { id, title, format, noun, valueRows }) => {
    const byKey = new Map(hours.cells.map((c) => [`${c.day}:${c.hour}`, c]));
    let max = 0;
    const rows = hours.dates.map((date, day) => ({ label: dayName(date), cells: Array.from({ length: 24 }, (_, hour) => {
      const c = byKey.get(`${day}:${hour}`);
      if (!c) return { state: 'future' };
      if (c.value === null) return c.inProgress ? { state: 'future' } : { state: 'missed', value: null };
      max = Math.max(max, c.value);
      return { state: 'measured', value: c.value, note: c.inProgress ? 'This hour is still filling.' : null, rows: valueRows(c) };
    }) }));
    return { any: hours.cells.some((c) => c.value !== null), chart: wide(heatGrid({ id, columns: Array.from({ length: 24 }, (_, i) => hh(i)), rows, max, labelWidth: 110, format, title })), noun };
  };
  const onlineGrid = grid(m.onlineHours, { id: 'traffic-online-hours', title: 'Mean players online in every UTC hour of the last 7 days', format: ints,
    valueRows: (c) => [{ name: 'mean online', value: Number(c.value).toFixed(1) }, { name: 'peak online', value: ints(c.peak) }] });
  const betGrid = grid(m.betHours, { id: 'traffic-bet-hours', title: 'Bets in every UTC hour of the last 7 days', format: compact,
    valueRows: (c) => [{ name: 'bets', value: ints(c.value) }] });
  const busiest = (profile) => { const g = profile.filter((r) => r.value !== null); return g.length ? g.reduce((a, b) => (b.value > a.value ? b : a)) : null; };
  const onlinePeakHour = busiest(m.onlineProfile), betPeakHour = busiest(m.betProfile);
  const onlineHeat = card('Players online, hour by day', onlinePeakHour ? html`busiest hour <b>${hh(onlinePeakHour.hour)}:00Z</b>` : null,
    onlineGrid.any ? onlineGrid.chart : emptyChart('The collector has no players-online readings in the last 7 days yet.'),
    { note: 'The mean of each hour\'s polls; hover for its peak too. An outline is an hour the collector missed.' });
  const betHeat = card('Bets, hour by day', betPeakHour ? html`busiest hour <b>${hh(betPeakHour.hour)}:00Z</b>` : null,
    betGrid.any ? betGrid.chart : emptyChart('The collector\'s trail has no bets in the last 7 days yet.'),
    { note: 'Bets in each hour from the collector\'s trail. An outline is an hour it missed, left empty rather than zero.' });
  const profileRows = (profile, fmt) => profile.map((r) => ({ label: hh(r.hour), tipLabel: `${hh(r.hour)}:00-${r.hour === 23 ? '24' : hh(r.hour + 1)}:00Z, mean of the last 7 days`, value: r.value }));
  const onlineProfile = card('Online by hour of the day', null, columns({ rows: profileRows(m.onlineProfile), tone: 'neutral', format: ints, title: 'Mean players online in each UTC hour, last 7 days', width: 560, height: 240 }),
    { note: 'Each hour averaged over the days that measured it.' });
  const betProfile = card('Bets by hour of the day', null, columns({ rows: profileRows(m.betProfile), tone: 'neutral', format: compact, title: 'Mean bets in each UTC hour, last 7 days', width: 560, height: 240 }),
    { note: 'Each hour averaged over the days that measured it.' });
  return html`${line}${onlineHeat}${betHeat}${pair(onlineProfile, betProfile)}`;
}

// ------------------------------------------------------------ day by day
function dayTip(d) {
  return { label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: [{ name: 'bets', value: ints(d.bets), colour: BLUE }, { name: 'players (summed)', value: ints(d.players), colour: TEAL },
      { name: 'new to a game', value: ints(d.newPlayers) }, { name: 'returning', value: ints(d.returning) },
      { name: 'bets per player', value: blank(d.perPlayer) ? DASH : Number(d.perPlayer).toFixed(1) }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) };
}

function dayPanels(m) {
  const k = m.kpis;
  const bets = card('Bets per day', !blank(k.betsDay.value) ? html`<b>${compact(k.betsDay.value)}</b> a day over the last 7 full days` : null,
    wide(barsWithLine({ rows: m.daily.map((d) => ({ label: short(d.date), value: d.measured ? d.bets : null, line: d.betsAvg, current: d.current, weekend: d.weekday >= 5, tip: dayTip(d) })),
      format: compact, colour: BLUE, barName: 'bets', lineName: '7-day average', title: `Bets per UTC day, last ${m.range} days`, height: 280 })),
    { cls: 'today-hero', note: 'Each UTC day from the daily sync; the faint bar is today, still filling. Weekends are shaded.' });
  const players = card('Players per day', !blank(k.playersDay.value) ? html`<b>${compact(k.playersDay.value)}</b> a day over the last 7 full days` : null,
    wide(barsWithLine({ rows: m.daily.map((d) => ({ label: short(d.date), value: d.measured ? d.players : null, line: d.playersAvg, current: d.current, weekend: d.weekday >= 5, tip: dayTip(d) })),
      format: compact, colour: TEAL, barName: 'players', lineName: '7-day average', title: `Players per UTC day, summed across games, last ${m.range} days`, height: 260 })),
    { note: 'Each game\'s unique players that day, summed: one person on two games counts twice.' });
  const keys = ['returning', 'newPlayers'];
  const colours = [ACCENTS.mint, ACCENTS.violet];
  const mix = card('New and returning players', null, html`${legendRow([[colours[0], 'returning'], [colours[1], 'new to a game']])}
    ${wide(stackedBars({ rows: m.daily.map((d) => ({ returning: d.returning, newPlayers: d.newPlayers })), keys, labels: m.daily.map((d) => short(d.date)), colours, legend: false,
      tips: m.daily.map(dayTip), format: compact, title: 'New and returning players per day', width: 900, height: 240 }))}`,
  { note: 'New is a player the game has not seen since tracking began; returning is the rest. A day whose split cannot be worked out draws nothing.' });
  const perPlayer = card('Bets per player', !blank(k.window.perPlayer) ? html`<b>${Number(k.window.perPlayer).toFixed(1)}</b> over the window` : null,
    lineChart({ labels: m.daily.map((d) => short(d.date)), tipLabels: m.daily.map((d) => dayName(d.date)), format: (v) => Number(v).toFixed(0), width: 560, height: 240,
      title: 'Bets per player-day, per day', series: [{ name: 'bets per player', colour: BLUE, values: m.daily.map((d) => d.perPlayer) }] }),
    { note: 'How much each player plays: bets over player-days. It rises when the same players stay longer.' });
  const got = m.weekdays.filter((w) => w.value !== null);
  const top = got.length ? got.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const week = card('Day of the week', top ? html`<b>${top.name}</b> busiest, ${compact(top.value)} bets` : null,
    columns({ rows: m.weekdays.map((w) => ({ label: w.name, tipLabel: `${w.name} · mean of ${w.n} day${w.n === 1 ? '' : 's'}`, value: w.value })),
      tone: 'neutral', format: compact, title: 'Mean bets on each weekday', width: 560, height: 240 }),
    { note: 'The mean of the complete days in the window; a handful of days each, so read it as a hint.' });
  return html`${bets}${players}${mix}${pair(perPlayer, week)}`;
}

// ------------------------------------------------------------ game by game
function onlinePanels(m) {
  const now = m.games.filter((g) => g.online !== null).sort((a, b) => b.online - a.online || (b.peak24 ?? 0) - (a.peak24 ?? 0));
  const bars = card('Online now, by game', now.length ? html`<b>${now.filter((g) => g.online > 0).length}</b> games with players on` : null,
    now.length ? hbars({ rows: now.map((g) => ({ key: g.slug, label: g.name, value: g.online })), tone: 'neutral', format: ints, title: 'Players online in each game at the last poll', width: 480, labelWidth: 130, valueWidth: 50 })
      : emptyChart('No game reports players online yet.'),
    { note: 'At the last poll. A game can have players on and no bets yet, or bets and nobody on by the time the poll reads it.' });
  const peaks = m.games.filter((g) => g.peak24 !== null).sort((a, b) => b.peak24 - a.peak24);
  const peak = card('Peak online, last 24 hours', peaks.length ? html`<b>${peaks[0].name}</b> ${ints(peaks[0].peak24)}` : null,
    peaks.length ? hbars({ rows: peaks.map((g) => ({ key: g.slug, label: g.name, value: g.peak24 })), tone: 'neutral', format: ints, title: 'Most players online in each game at any poll in the last 24 hours', width: 480, labelWidth: 130, valueWidth: 50 })
      : emptyChart('No game trail reaches back 24 hours yet.'),
    { note: 'The highest reading of each game\'s trail over the last 24 hours.' });

  let max = 0;
  const rows = m.games.filter((g) => g.hours.some((h) => h.value !== null)).map((g) => ({ label: g.name, href: `/game/${encodeURIComponent(g.slug)}`,
    cells: g.hours.map((h) => {
      if (h.value === null) return h.inProgress ? { state: 'future' } : { state: 'missed', value: null };
      max = Math.max(max, h.value);
      return { state: 'measured', value: h.value, note: h.inProgress ? 'This hour is still filling.' : null,
        rows: [{ name: 'mean online', value: Number(h.value).toFixed(1) }, { name: 'peak online', value: ints(h.peak) }] };
    }) }));
  const grid = card('Online by game, last 24 hours', rows.length ? html`<b>${rows.length}</b> games watched` : null,
    rows.length ? wide(heatGrid({ id: 'traffic-game-hours', columns: m.gameHours.map((ts) => `${hh(new Date(ts).getUTCHours())}`), rows, max, format: ints,
      title: 'Mean players online in each game, each hour of the last 24' })) : emptyChart('No game trail has players-online readings yet.'),
    { note: 'Each cell is the mean of that hour\'s polls for the game; the right-hand column is the hour now filling.' });
  return html`${pair(bars, peak)}${grid}`;
}

function stackedPanel(m, focus) {
  if (!m.games.length) return card('Bets by game, day by day', null, emptyChart('No game took a bet in these days, or the daily sync has not stored any yet.'), { id: 'by-game' });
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
  const tips = m.daily.map((d, i) => ({ label: `${dayName(d.date)}${d.current ? ' · still filling' : ''}`,
    rows: d.measured ? [{ name: focus ? focus.name : 'all games', value: ints(focus ? focus.daily[i] : d.bets) },
      ...(focus ? [{ name: 'players', value: ints(focus.detail[i]?.players) }] : keys.filter((key) => rows[i][key] > 0).sort((a, b) => rows[i][b] - rows[i][a])
        .map((key) => ({ name: name(key), value: ints(rows[i][key]), colour: colours[keys.indexOf(key)] })))] : [{ name: 'bets', value: DASH }],
    ...(d.measured ? {} : { note: 'Not synced: left empty, not zero.' }) }));
  const lead = m.games[0];
  const stat = focus ? html`<b>${focus.name}</b> ${compact(focus.total)} bets, ${pct(focus.share, 1)} of all` : html`<b>${lead.name}</b> takes ${pct(lead.share)} of bets`;
  return card('Bets by game, day by day', stat, html`${gameChips({ path: PATH, range: m.rangeKey, games: m.games, focus, total: m.kpis.window.bets, format: compact, anchor: '#by-game' })}
    ${wide(stackedBars({ rows, keys, labels: m.daily.map((d) => short(d.date)), colours, legend: false, tips, format: compact, title: focus ? `Daily bets, ${focus.name}` : 'Daily bets by game', width: 900, height: 300 }))}`,
  { id: 'by-game', note: focus ? `${focus.name} alone, on its own scale. Pick All games for everything.` : 'Every game in its own colour, the same as on Turnover and Profit / Loss. Pick any game to chart it alone.' });
}

function leaderPanels(m) {
  const bets = card('Bets by game', m.games.length ? html`<b>${m.games.length}</b> games` : null,
    m.games.length ? hbars({ rows: m.games.map((g) => ({ key: g.slug, label: g.name, value: g.total })), tone: 'neutral', format: ints, title: `Bets by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 70 })
      : emptyChart('No bets in these days yet.'));
  const byPlayers = [...m.games].sort((a, b) => b.players - a.players);
  const players = card('Players by game', byPlayers.length ? html`<b>${byPlayers[0].name}</b> ${compact(byPlayers[0].players)} player-days` : null,
    byPlayers.length ? hbars({ rows: byPlayers.map((g) => ({ key: g.slug, label: g.name, value: g.players })), tone: 'neutral', format: ints, title: `Player-days by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 70 })
      : emptyChart('No players in these days yet.'),
    { note: 'Each day\'s unique players in the game, summed over the window.' });
  const depth = [...m.games].filter((g) => g.perPlayer !== null).sort((a, b) => b.perPlayer - a.perPlayer);
  const perPlayer = card('Bets per player, by game', depth.length ? html`<b>${depth[0].name}</b> ${Number(depth[0].perPlayer).toFixed(0)}` : null,
    depth.length ? hbars({ rows: depth.map((g) => ({ key: g.slug, label: g.name, value: g.perPlayer })), tone: 'neutral', format: (v) => Number(v).toFixed(1), title: `Bets per player-day by game, last ${m.range} days`, width: 480, labelWidth: 130, valueWidth: 50 })
      : emptyChart('No players in these days yet.'),
    { note: 'How long a player stays at the game: its bets over its player-days.' });
  const moved = m.games.filter((g) => g.week.change !== null).sort((a, b) => b.week.change - a.week.change);
  const up = moved.filter((g) => g.week.change > 0).length;
  const wow = card('Week on week', moved.length ? html`<b>${up}</b> up · <b>${moved.length - up}</b> down` : null,
    moved.length ? hbars({ rows: moved.map((g) => ({ key: g.slug, label: g.name, value: g.week.change * 100 })), tone: 'sign', format: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`,
      title: 'Bets a day, last 7 full days against the 7 before', width: 480, labelWidth: 130, valueWidth: 60 }) : emptyChart('Not enough full days yet for a week-on-week comparison.'),
    { note: 'A game\'s average day of bets over the last 7 full days against the 7 before; games too new for it are left out.' });
  return html`${pair(bets, players)}${pair(perPlayer, wow)}`;
}

function multiplesPanel(m) {
  return card('Each game on its own scale', m.games.length ? html`${m.games.length} games, one a card` : null,
    m.games.length ? multiples({ games: m.games, daily: m.daily, format: ints, name: 'bets', headline: (g) => `${compact(g.total)} bets`,
      foot: (g) => html`${weekWords(g.week)} · ${compact(g.players)} player-days${g.online !== null ? ` · ${g.online} on now` : ''}` }) : emptyChart('No game took a bet in these days yet.'),
    { note: 'Every card has its own scale: compare shapes here and sizes on the leaderboards.' });
}

// ------------------------------------------------------------ the numbers
function tables(m) {
  const games = html`<section class="panel" id="traffic-games"><div class="section-heading"><div><h2>By game</h2><p>The last ${m.range} UTC days, today so far included; online figures from the collector. Click a column to sort.</p></div>
    <div class="panel-actions"><a class="button secondary small" href="/traffic.csv${m.rangeKey === 30 ? '' : `?days=${m.rangeKey}`}" download>CSV ↓</a></div></div>
    ${m.games.length ? html`<div class="scroll"><table data-sortable="traffic-games"><thead><tr><th data-sort="text">Game</th><th data-sort="number">Bets</th><th data-sort="number">Share</th><th data-sort="number">Player-days</th><th data-sort="number">Bets per player</th><th data-sort="number">Bets a day, last 7 full</th><th data-sort="number">Week on week</th><th data-sort="number">Online now</th><th data-sort="number">Peak online, 24h</th></tr></thead>
      <tbody>${m.games.map((g) => html`<tr><td><a href="/game/${encodeURIComponent(g.slug)}">${g.name}</a></td>${numCell(g.total, ints(g.total))}${numCell(g.share, pct(g.share, 1))}${numCell(g.players, ints(g.players))}
        ${numCell(g.perPlayer, blank(g.perPlayer) ? DASH : Number(g.perPlayer).toFixed(1))}${numCell(g.week.value, ints(g.week.value))}
        ${numCell(g.week.change, g.week.change === null ? 'new' : `${g.week.change > 0 ? '+' : ''}${Math.round(g.week.change * 100)}%`)}${numCell(g.online, ints(g.online))}${numCell(g.peak24, ints(g.peak24))}</tr>`)}</tbody></table></div>`
      : html`<p class="dim">No game took a bet in these days yet.</p>`}</section>`;
  const days = html`<section class="panel" id="traffic-days"><details class="fold" id="traffic-days-fold"><summary><h2>By day</h2><span class="conclusion">Every UTC day in the window, newest first.</span><span class="fold-arrow" aria-hidden="true"></span></summary>
    <div class="fold-body"><div class="scroll"><table><thead><tr><th>Date</th><th>Bets</th><th>Players (summed)</th><th>New to a game</th><th>Returning</th><th>Bets per player</th></tr></thead>
      <tbody>${[...m.daily].reverse().map((d) => html`<tr><td>${dayName(d.date)} ${d.current ? html`<span class="tag live-tag">In progress</span>` : !d.measured ? html`<span class="tag">Not synced</span>` : null}</td>
        <td>${ints(d.bets)}</td><td>${ints(d.players)}</td><td>${ints(d.newPlayers)}</td><td>${ints(d.returning)}</td><td>${blank(d.perPlayer) ? DASH : Number(d.perPlayer).toFixed(1)}</td></tr>`)}</tbody></table></div></div></details></section>`;
  return html`${games}${days}`;
}

const definitions = html`<section class="panel definitions"><div class="section-heading"><h2>How these are counted</h2></div>
  <div class="definition-grid">
    <div><h3>Players online</h3><p>The number the studio endpoint reports at each poll: a level, not a count of people over a day. An hour's figure is the mean of its polls, with its peak beside it.</p></div>
    <div><h3>Bets</h3><p>Rounds played, feature buys included. Daily totals come from Engine’s UTC-day report. The seven-day hourly history comes from the collector.</p></div>
    <div><h3>Players and player-days</h3><p>Each game's unique players on a UTC day, summed across games and days - one person on two games, or on two days, counts twice.</p></div>
    <div><h3>New and returning</h3><p>New is a player the game has not seen since tracking began; returning is the rest of that day's players. Neither is a new account.</p></div>
    <div><h3>Bets per player</h3><p>Bets over player-days: how much each player plays in a day, not how much they stake - that is on Turnover.</p></div>
    <div><h3>Not measured</h3><p>A day the sync missed, or a poll or hour the collector missed, is a gap or a dash, never a zero.</p></div>
  </div></section>`;

// ------------------------------------------------------------ the page
/** The Traffic page, from the dashboard state. `days` is the range (7, 14 or 30), `game` a game to chart alone. */
export function renderTraffic({ state, days = null, game = null }) {
  const now = Number(state.now) || Date.now();
  const money = state.money ?? DEFAULT_MONEY;
  const m = trafficModel({ snapshot: state.dailySnapshot ?? {}, now, money, days, rows: state.rows ?? [], online: state.online ?? null,
    onlineTrail: state.onlineSince ?? state.onlineTrail ?? [], teamTrail: state.teamTrail ?? [], history: state.history ?? {}, gameTrails: state.gameTrails ?? {} });
  const focus = m.games.find((g) => g.slug === game) ?? null;
  const body = html`<div class="page-heading"><div><div class="eyebrow">WHO IS PLAYING</div><h1>Traffic<span>.</span></h1>
      <p>Players online, bets and daily players, whatever they stake - today, over the last 7 days hour by hour, and the last ${m.range} UTC days game by game.</p></div>${rangePicker(PATH, m.rangeKey, focus?.slug)}</div>
  ${syncNotices(m.daily, m.range, m.stale)}
  ${tiles(m)}
  ${section('TODAY', 'Right now, and since midnight', 'Players online and bets through the UTC day, yesterday behind them.')}
  ${todayPanels(m)}
  ${section('THE LAST 7 DAYS', 'When they play', 'Every poll and every hour of the last week, from the collector\'s trail.')}
  ${weekPanels(m)}
  ${section('DAY BY DAY', 'How many, and how much', `Bets and players per UTC day, new against returning, over the last ${m.range} days.`)}
  ${dayPanels(m)}
  ${section('GAME BY GAME', 'Where they are', 'Who is on now, where the bets go, and how long players stay at each game.')}
  ${onlinePanels(m)}
  ${stackedPanel(m, focus)}
  ${leaderPanels(m)}
  ${multiplesPanel(m)}
  ${section('THE NUMBERS', 'Every figure above', 'The tables behind the charts, and a CSV of every game on every day.')}
  ${tables(m)}
  ${definitions}`;
  return shell({ state, body, active: 'traffic', title: 'Traffic' });
}

/** Every game on every synced day of the range, as CSV. */
export function trafficCsv({ state, days = null }) {
  const now = Number(state.now) || Date.now();
  const rows = trafficRows({ snapshot: state.dailySnapshot ?? {}, now, money: state.money ?? DEFAULT_MONEY, days });
  return csvOf(['date', 'game', 'name', 'bets', 'players', 'turnover_usd', 'in_progress'],
    rows.map((r) => [r.date, r.slug, r.name, r.bets, r.players, r.turnover === null ? null : Number(r.turnover.toFixed(6)), r.current]));
}
