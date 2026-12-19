---
title: Profit / Loss
parent: The web dashboard
nav_order: 2.6
description: "The studio's P/L by day, by game and by hour, against what the games' own edge expects - luck, drawdown, a waterfall by game - with a CSV."
---

# Profit / Loss
{: .no_toc }

Route: `/pnl`

The studio's share of what the house won, and how far it sits from what the
games' own edge says it should be. The picker chooses the window - the last
**7**, **14**, **30**, **60**, **90**, **6M** (six months), **YTD** or **All** UTC days (`/pnl?days=90`) - and any game can be charted
alone (`/pnl?game=<slug>`).

1. TOC
{:toc}

## What the figures are

| Figure | Meaning |
|---|---|
| Studio P/L | Each game's share (10% or 5%) of the gross house win (bets taken less wins paid). Positive when the house won. |
| Expected | The same share of turnover x each game's edge: what the studio would have made had every game paid out exactly its RTP. |
| Luck | Studio P/L less expected. It shrinks relative to turnover as play grows. |
| House margin | Gross house win over turnover; the edge is one less RTP, weighted by turnover. |

Engine's own "Expected" column is three quarters of that (7.5%, or 3.75% for a 5% game); this
page uses the studio's full share so the actual and expected lines compare. Days come
from the daily sync, including today’s running P/L. The seven-day hourly history uses the collector’s trail. A day the
sync missed is a gap or a dash, never a zero.

## The tiles

P/L today against the same hours of yesterday; the month to date (the roster's
figure, the Engine dashboard's) against its expectation; the window's total
with the days up and down and the current streak; luck over the window with the
house margin against the edge; the best day and the worst.

## Today and day by day

- **Running studio P/L today** against yesterday, on the whole UTC day.
- **Studio P/L per day** either side of zero, with its 7-day average.
- **Running P/L against expected**: the running total filled green above zero
  and red below, with the expected total dashed behind. The gap is luck.
- **Drawdown**: how far the running total sits below its best point so far.
- **How the days fall**: a histogram of the complete days' P/L.
- **House margin against the edge**: the running margin over the window, which
  settles towards the edge as play grows.
- **Day of the week**: the mean P/L of each weekday.

## Game by game

Every game has its own colour, the same on Turnover and Traffic.

- **P/L by game, day by day**: diverging stacked bars - each game's gain above
  zero, its loss below, and a tick at the day's net. The legend is also the
  picker.
- **Every game, every day**: a heat grid on a diverging scale, loss red through
  a grey zero to gain green.
- **How the total is made**: a waterfall from zero through each game's P/L,
  winners first, to the total.
- **Luck by game**: each game's P/L less its expectation.
- **Luck or fault? This month**: each game's house margin against its captured
  edge and a band of two standard errors, as on the Analysis page.
- **Each game on its own scale**: a signed small multiple per game.

## Hour by hour and the numbers

The last 7 days hour by day on the diverging scale, and the mean P/L of each
hour of the day. Then sortable **by game** and **by day** tables and
`/pnl.csv`: `date, game, name, studio_pnl_usd, gross_win_usd, expected_usd,
turnover_usd, in_progress`.
