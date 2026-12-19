---
title: Top Players
parent: The web dashboard
nav_order: 2.8
description: "Top players by ID: how often they come back, their sessions, and the games they played."
---

# Top Players
{: .no_toc }

Routes: `/players` and `/players/<id>`

The top 100 players by amount wagered over the picked window. Open one for
every session recorded, with its games, and every day they played.

## Where the figures come from

| Figure | Source |
|---|---|
| Days, return days, bets, wagered, games, studio P/L | Engine's per-game figures for each UTC day, back to tracking start. The first sync after upgrading reads them a few hundred game-days at a time. |
| Sessions | The collector, from when it first ran with this feature. Engine gives no bet times, so earlier sessions cannot be rebuilt. |

**Player ID** is the eight-character ID Engine gives each player. Engine
reports no full GUID and no name.

**A session** is play with no break of 30 minutes or more, across any games.
It is timed by the polls that saw it, so each end is good to about one poll
(2.5 minutes by default), and that is also the shortest session. Averages use
finished sessions only. Engine's player lists can be late, which can
shift a session's times or split it. Play during a collector outage of more than 10 minutes
is in the daily totals but in no session.

**Coverage.** Engine lists each game's top ten players for a day by turnover,
bets, wins and losses. A small player can miss those lists on a busy day.
Engine also leaves some play out of them on any day: on some finished days a
game's lists account for half its bets, whichever operators or play type are
asked for. Those bets cannot be recovered. The page shows the share of bets its
listed players placed, and separately the share its sessions hold.

**Requests.** Each poll makes one extra request for each game that took a bet
in the last 15 minutes, or the last hour while that game's player list is short.

Anyone who can open the dashboard can see these pages. Turn on sign-in in
Settings > Security to restrict them.
