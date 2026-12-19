---
title: Turnover
parent: The web dashboard
nav_order: 2.5
description: "Turnover by day, by game by day, rank, share, hour by hour and bet mode, over the last 7, 14, 30, 60, 90 or 180 UTC days, with a CSV."
---

# Turnover
{: .no_toc }

Route: `/turnover`

What players staked, drawn every way it is worth looking at. The picker at the
top chooses the window: the last **7**, **14**, **30**, **60**, **90**, **6M** (180), **YTD** or **All** UTC days (the default is 30;
it is everything the daily sync keeps). The window is in the address:
`/turnover?days=7`.

1. TOC
{:toc}

## Where the figures come from

| Figure | Source |
|---|---|
| Every day and every game-day | The daily sync: the studio endpoint's per-game report for each UTC day, the last 180 days |
| Today so far | Engine’s report for the current UTC date |
| Hourly history | The collector's team trail, polled every few minutes |
| Month to date | The roster's month-to-date turnover - the figure the Engine dashboard shows |
| Base play and feature buys | The per-mode daily rollup, forward from the day it started |
| This month by bet mode | The per-game endpoint's month-to-date mode rows |

A day the sync never stored is a gap or a dash, never a zero. A synced day on
which a game took nothing is a measured zero. The days before a game's first
bet are marked apart from both: it was not live.

## The tiles

- **Turnover today** since 00:00Z, against the same hours of yesterday.
- **Month to date**, with where it is heading: that plus the average of the
  last 7 full days for every day left. The bar under it is the month so far
  against that projection; its tick is how much of the month has passed.
- **Last N days**: the window's total, today so far included, and how many of
  its days are synced.
- **A day, last 7 full days**, against the 7 before them.
- **Best day** in the window, as a multiple of the 7-day average.
- **Average bet**: turnover over bets, with the bet count and the turnover per
  player-day.

## Day by day

- **Turnover per day**: a column per UTC day with its 7-day average (complete
  days only, so today, still filling, has no point and is drawn faint).
  Weekends are shaded.
- **The month so far**: the running total day by day, ending on the month to
  date, and the projection dashed to the month's last day.
- **Day of the week**: the mean of each weekday's complete days in the window,
  and how many days each stands on - few, so read it as a hint.

## Game by game

Every game has its own colour - the seven with the most turnover over the whole
six months take the main palette, the next ten the tail palette - and wears it on
every chart here and on the [Profit / Loss](pnl.md) and [Traffic](traffic.md)
pages. Neither the range nor picking a game repaints anything.

- **Turnover by game, day by day**, stacked. Every game in the legend is a
  link that charts it alone, on its own scale: `/turnover?game=<slug>`.
- **Share of each day**: every day as 100%, so the mix shows whatever the size
  of the day.
- **Every game, every day**: a heat grid on a square-root scale. Hover a cell
  for its turnover, bets, players and share of the day.
- **Leaderboard** and **Share of turnover**, with the top three's share and the
  effective number of games (1 / the sum of squared shares: how many equal
  games would be this concentrated).
- **Rank by day**: each coloured game's rank among every game that played that
  day. A break is a day it was not ranked.
- **Week on week**: each game's average day over the last 7 full days against
  the 7 before; games too new for the comparison are left out and counted.
- **Average bet by game**. A feature buy is one bet at many times the stake,
  so a buy-heavy game reads high.
- **Each game on its own scale**: a small multiple per game, to compare shapes.

## Hour by hour

Three finer charts come first, each a bar per bucket with one line on the
same axis, all from the collector's trail:

| Chart | Looks back | Line |
| --- | --- | --- |
| **Turnover per hour** | 48 hours | What that UTC hour took on average over the last 7 days |
| **Turnover per 15 minutes** | 12 hours | The average of the four closed quarters to each point |
| **Turnover per poll** (2.5 minutes by default) | 3 hours | The average of the last half hour of polls |

The bucket still filling is drawn faint. A bucket the collector missed is left
empty, and the reading that follows a missed poll is left out rather than
pinned on one bar. The hourly chart shades every other UTC day, so midnight
shows. The per-poll chart follows the collector's poll interval; the
15-minute chart is dropped when a quarter hour would hold fewer than two polls.
The hours are also in a **By hour** table at the foot of the page.

Then the last 7 days from the collector's trail: an **hour-by-day** heat grid (an
outline is an hour the collector missed) and the **hour of the day**, each
hour averaged over the days that measured it.

## By bet mode

- **Base play and feature buys** per complete day. A mode is a feature buy
  when it costs more than 5 times the base bet; a mode the game no longer
  reports has no cost to go by and is *unclassified*.
- **This month by game and bet mode** as a treemap, and **where this month's
  turnover goes** as a Sankey from the studio through each game to base play
  or feature buys. Both need JavaScript.

## The numbers

A sortable **by game** table, a **by day** table (folded), and
`/turnover.csv` - every game on every synced day of the window, one row each:
`date, game, name, turnover_usd, bets, players, in_progress`.
