/**
 * Top Players (/players) and one player's history (/players/<id>).
 *
 * Every figure comes from insights/top-players.mjs. The id is the only thing
 * Engine says about a player: no name, account or operator.
 */

import { html } from '../html.mjs';
import { int, blank, usd, money, utcHm, DASH } from '../format.mjs';
import { DEFAULT_MONEY } from '../../money.mjs';
import { periodOf } from '../../insights/days.mjs';
import { topPlayersModel, playerModel, SESSION_GAP_MS } from '../../insights/top-players.mjs';
import { shell } from './shell.mjs';
import { numCell } from './parts.mjs';
import { kpi } from './today.mjs';
import { rangePicker, dayName } from './metric-parts.mjs';

const PATH = '/players';
const SHOWN = 100;
const DAY_MS = 86_400_000;
const GAP_MINUTES = SESSION_GAP_MS / 60_000;

/** 4m 30s, or 1h 05m 00s. */
export function duration(ms) {
  if (blank(ms)) return DASH;
  const s = Math.round(Number(ms) / 1000), two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${two(m)}m ${two(s % 60)}s` : `${m}m ${two(s % 60)}s`;
}
const one = (v) => (blank(v) ? DASH : Number(v).toFixed(1));
const dollars = (v) => (blank(v) ? DASH : usd(v));
const plural = (n, word) => `${int(n)} ${word}${n === 1 ? '' : 's'}`;
const stamp = (ts) => `${dayName(new Date(ts).toISOString().slice(0, 10))} ${utcHm(ts)}`;
const note = (text) => html`<div class="kpi-delta none">${text}</div>`;
const every = (p) => (p.everyDays === null ? DASH : `every ${one(p.everyDays)} ${Number(one(p.everyDays)) === 1 ? 'day' : 'days'}`);

const inputs = (state) => ({ gameDays: state.players?.gameDays ?? {}, events: state.players?.events ?? [],
  trackedSince: state.players?.since ?? null, now: Number(state.now) || Date.now(),
  money: state.money ?? DEFAULT_MONEY, pollMs: (Number(state.pollMinutes) || 2.5) * 60_000 });

function labelsOf(state) {
  const out = new Map((state.titles ?? []).map((t) => [t.slug, t.name]));
  for (const r of state.rows ?? []) out.set(r.name, r.label ?? r.name);
  return (slug) => out.get(slug) ?? slug;
}

/** How much of the studio's play the sessions hold. Late lists can put it briefly over 100%. */
function coverNotice(cover) {
  if (!(cover?.studio > 0)) return null;
  const share = Math.min(100, (cover.tracked / cover.studio) * 100);
  return html`<div class="notice${share < 90 ? ' warning' : ''}">Sessions hold ${share.toFixed(0)}% of the studio's bets since coverage was first measured (${int(cover.tracked)} of ${int(cover.studio)}). Engine leaves some play out of its player lists, so a session can be missing, shorter than it was, or hold too few bets.</div>`;
}

const sinceNote = (since) => (since ? `Sessions tracked since ${stamp(since)}` : 'Session tracking starts with the next poll');

function sessionTiles(s, since) {
  const basis = s.sessions ? `${plural(s.sessions, 'finished session')}${s.live ? `, ${int(s.live)} live` : ''}`
    : s.live ? `${plural(s.live, 'live session')}, none finished yet` : 'No finished sessions yet';
  return html`${kpi({ label: 'Average session', value: duration(s.durationMs), change: note(basis) })}
    ${kpi({ label: 'Bets per session', value: one(s.bets), change: note(basis) })}
    ${kpi({ label: 'Average bet in a session', value: dollars(s.avgBet), change: note('Session wagers over session bets') })}
    ${kpi({ label: 'Average session total', value: dollars(s.turnover), change: note(sinceNote(since)) })}`;
}

const definitions = (pollMs) => html`<section class="panel definitions"><div class="section-heading"><h2>How these are counted</h2></div>
  <div class="definition-grid">
    <div><h3>Player ID</h3><p>The eight-character ID Engine gives each player, the same in every game. It is all Engine reports: no full GUID, name or operator.</p></div>
    <div><h3>Coming back</h3><p>Return days are the UTC days a player played on after their first in the window. "How often" is the average gap between those days.</p></div>
    <div><h3>Sessions</h3><p>Play with no break of ${GAP_MINUTES} minutes or more, across any games. Engine gives no bet times, so a session is timed by the polls that saw it. Each end is good to about ${duration(pollMs)}, which is also the shortest session. Engine's player lists can be late, which can shift a session's times or split it, and they leave some play out altogether. Play during a collector outage is in the daily totals but in no session.</p></div>
    <div><h3>Session averages</h3><p>Finished sessions only, and only since tracking began: earlier sessions cannot be rebuilt. Average bet is all wagers over all bets.</p></div>
    <div><h3>Who is listed</h3><p>Engine lists each game's top ten by turnover, bets, wins and losses for a day. A small player can miss those lists on a busy day, and Engine leaves some play out of them on any day. Totals and return days can be low.</p></div>
    <div><h3>Player result and studio P/L</h3><p>Player result is wins less wagers. Studio P/L is the other side of it at each game's share on that day, 10% or 5%.</p></div>
  </div></section>`;

export function renderPlayers({ state, days = null }) {
  const input = inputs(state);
  const snapshot = state.dailySnapshot ?? {};
  const period = periodOf(days, { now: input.now, trackingStart: snapshot.trackingStart });
  const from = new Date(input.now - (period.days - 1) * DAY_MS).toISOString().slice(0, 10);
  const m = topPlayersModel({ ...input, snapshot, from });
  const { wanted, read, bets } = m.coverage;
  const rows = m.players.slice(0, SHOWN);
  const body = html`<div class="page-heading"><div><div class="eyebrow">WHO PLAYS, AND HOW OFTEN</div><h1>Top Players<span>.</span></h1>
      <p>Players by amount wagered over the last ${plural(period.days, 'UTC day')}. Open a player for their sessions and the games they played.</p></div>${rangePicker(PATH, period.key)}</div>
  ${read < wanted ? html`<div class="notice warning">Player history is still loading: ${int(read)} of ${int(wanted)} game-days read. Totals and return days are low until it finishes.</div>` : null}
  ${coverNotice(state.players?.cover)}
  <div class="kpi-grid kpi-6">
    ${kpi({ label: 'Players listed', value: int(m.players.length), change: note(bets === null ? 'No player history yet' : `They placed ${(bets * 100).toFixed(1)}% of the bets on the days read`) })}
    ${kpi({ label: 'Came back another day', value: int(m.returning), change: note(m.players.length ? `${(m.returning / m.players.length * 100).toFixed(0)}% of listed players` : 'No players yet') })}
    ${sessionTiles(m.sessions, m.trackedSince)}
  </div>
  <section class="panel"><div class="section-heading"><div><h2>Players</h2><p>The top ${int(rows.length)} of ${int(m.players.length)} by amount wagered. Click a heading to sort these.</p></div><span class="tag">UTC</span></div>
    ${rows.length ? html`<div class="scroll"><table data-sortable="top-players"><thead><tr><th data-sort="text">Player ID</th><th data-sort="number">Days played</th><th data-sort="number">Return days</th><th data-sort="number">How often</th><th data-sort="number">Last played</th><th data-sort="number">Sessions</th><th data-sort="number">Avg session</th><th data-sort="number">Bets / session</th><th data-sort="number">Avg bet in session</th><th data-sort="number">Avg session total</th><th data-sort="number">All bets</th><th data-sort="number">Avg bet, all play</th><th data-sort="number">Wagered</th><th data-sort="number">Games</th><th data-sort="number">Studio P/L</th></tr></thead>
      <tbody>${rows.map((p) => html`<tr><td><a class="game-link" href="${PATH}/${encodeURIComponent(p.id)}"><code>${p.id}</code></a></td>
        ${numCell(p.activeDays, int(p.activeDays))}${numCell(p.returns, int(p.returns))}${numCell(p.everyDays, every(p))}
        ${numCell(p.last ? Date.parse(p.last) : null, p.last ? dayName(p.last) : DASH)}
        ${numCell(p.session.sessions, `${int(p.session.sessions)}${p.session.live ? ' + live' : ''}`)}${numCell(p.session.durationMs, duration(p.session.durationMs))}
        ${numCell(p.session.bets, one(p.session.bets))}${numCell(p.session.avgBet, dollars(p.session.avgBet))}${numCell(p.session.turnover, dollars(p.session.turnover))}
        ${numCell(p.bets, int(p.bets))}${numCell(p.avgBet, dollars(p.avgBet))}${numCell(p.turnover, usd(p.turnover))}${numCell(p.games, int(p.games))}
        ${numCell(p.studio, money(p.studio, { signed: true }))}</tr>`)}</tbody></table></div>`
      : html`<p class="empty">No player history yet. It loads with the daily sync.</p>`}</section>
  ${definitions(input.pollMs)}`;
  return shell({ state, body, active: 'players', title: 'Top Players' });
}

/** One player's page, or null when nobody has played under the id. */
export function renderPlayer({ state, id }) {
  const input = inputs(state);
  const p = playerModel({ ...input, id });
  if (!p) return null;
  const label = labelsOf(state);
  const gameLink = (slug) => html`<a class="game-link" href="/game/${encodeURIComponent(slug)}">${label(slug)}</a>`;
  const games = (list) => list.map((g) => html`<div>${gameLink(g.slug)} <span class="dim">${plural(g.bets, 'bet')}, ${usd(g.turnover)}</span></div>`);
  const body = html`<div class="page-heading"><div><div class="eyebrow">PLAYER</div><h1>${p.id}<span>.</span></h1>
      <p>${p.first ? `First seen ${dayName(p.first)}, last played ${dayName(p.last)}. ` : ''}${plural(p.games, 'game')} played. ${sinceNote(p.trackedSince)}.</p></div>
    <a class="button secondary" href="${PATH}">All players</a></div>
  ${coverNotice(state.players?.cover)}
  <div class="kpi-grid kpi-6">
    ${kpi({ label: 'Return days', value: int(p.returns), change: note(p.returns ? `${plural(p.activeDays, 'day')} played, ${every(p)}` : `${plural(p.activeDays, 'day')} played`) })}
    ${kpi({ label: 'Wagered, all play', value: usd(p.turnover), change: note(`${plural(p.bets, 'bet')}, ${dollars(p.avgBet)} average`) })}
    ${sessionTiles(p.session, p.trackedSince)}
  </div>
  <section class="panel" id="sessions"><div class="section-heading"><div><h2>Recent sessions</h2><p>Newest first. A break of ${GAP_MINUTES} minutes starts a new session.</p></div><span class="tag">${plural(p.recent.length, 'session')}</span></div>
    ${p.recent.length ? html`<div class="scroll"><table><thead><tr><th>Started (UTC)</th><th>Duration</th><th>Bets</th><th>Avg bet</th><th>Wagered</th><th>Player result</th><th>Games played</th></tr></thead>
      <tbody>${p.recent.map((s) => html`<tr><td>${stamp(s.start)} ${s.live ? html`<span class="tag live-tag">Live</span>` : null}</td><td>${duration(s.durationMs)}</td><td>${int(s.bets)}</td>
        <td>${dollars(s.avgBet)}</td><td>${usd(s.turnover)}</td><td>${money(-s.gross, { signed: true })}</td><td>${games(s.games)}</td></tr>`)}</tbody></table></div>`
      : html`<p class="empty">No sessions seen since tracking began. Earlier play is listed by day below.</p>`}</section>
  <section class="panel" id="days"><div class="section-heading"><div><h2>Days played</h2><p>Engine's daily totals back to the start of tracking, including play from before sessions were recorded.</p></div><span class="tag">UTC</span></div>
    ${p.days.length ? html`<div class="scroll"><table><thead><tr><th>Date</th><th>Bets</th><th>Avg bet</th><th>Wagered</th><th>Player result</th><th>Studio P/L</th><th>Games played</th></tr></thead>
      <tbody>${p.days.map((d) => {
        const sum = (key) => d.games.reduce((a, g) => a + g[key], 0);
        return html`<tr><td>${dayName(d.date)}</td><td>${int(sum('bets'))}</td><td>${usd(sum('turnover') / sum('bets'))}</td><td>${usd(sum('turnover'))}</td>
          <td>${money(-sum('gross'), { signed: true })}</td><td>${money(sum('studio'), { signed: true })}</td><td>${games(d.games)}</td></tr>`;
      })}</tbody></table></div>` : html`<p class="empty">Today's totals arrive with the next sync.</p>`}</section>
  ${definitions(input.pollMs)}`;
  return shell({ state, body, active: 'players', title: p.id, crumbs: [{ label: p.id }] });
}
