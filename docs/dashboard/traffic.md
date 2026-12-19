---
title: Traffic
parent: The web dashboard
nav_order: 2.7
description: "Players online and bets: today against yesterday, the last 7 days hour by hour, day by day and game by game, with a CSV."
---

# Traffic
{: .no_toc }

Route: `/traffic`

How many people are playing and how much they play - players online, bets and
daily players - whatever they stake. The picker chooses the window for the
day-by-day and game-by-game charts - the last **7**, **14**, **30**, **60**, **90**, **6M** (six months), **YTD** or **All** UTC days
(`/traffic?days=7`) - and any game can be charted alone (`/traffic?game=<slug>`).

1. TOC
{:toc}

## What the figures are

| Figure | Meaning |
|---|---|
| Players online | The level the studio endpoint reports at each poll. An hour's figure is the mean of its polls, with the peak beside it. |
| Bets | Rounds played, feature buys included. |
| Players, player-days | Each game's unique players on a UTC day, summed across games and days: one person on two games counts twice. |
| New and returning | New is a player the game has not seen since tracking began; returning is the rest. |
| Bets per player | Bets over player-days: how much each player plays, not how much they stake. |

Players online and bets are never drawn on one axis. Days come from the daily
sync, including today’s running bet count. The hourly history and players online use the collector’s trails. A day,
poll or hour nobody measured is a gap or a dash, never a zero.

## The tiles

Players online now against this time yesterday; today's peak against
yesterday's; bets today against the same hours of yesterday; players and bets a
day over the last 7 full days against the 7 before; bets per player-day.

## Today and the last 7 days

- **Players online today** and **Bets through the day**, each on the whole UTC
  day with yesterday dashed behind.
- **Players online, the last 7 days**: every poll, as 15-minute peaks.
- **Players online** and **Bets**, hour by day: heat grids of the last 7 days.
- **Online** and **Bets by hour of the day**: each hour averaged over the days
  that measured it.

## Day by day

Bets per day and players per day with their 7-day averages, new against
returning players, bets per player, and the day of the week.

## Game by game

Every game has its own colour, the same on Turnover and Profit / Loss.

- **Online now** and **Peak online over the last 24 hours**, by game, and a
  game-by-hour grid of players online over those 24 hours.
- **Bets by game, day by day**, stacked; the legend is also the picker.
- **Bets**, **players** and **bets per player** by game, and **week on week**.
- **Each game on its own scale**: a small multiple of its bets.

## The numbers

Sortable **by game** and **by day** tables and `/traffic.csv`: `date, game,
name, bets, players, turnover_usd, in_progress`.
