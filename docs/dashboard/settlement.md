---
title: Settlement
parent: The web dashboard
nav_order: 4
description: "What would be settled if the month ended now, the luck gap, the month-end projection, and whether the endpoints reconcile."
---

# Settlement

Route: `/settlement`

The month as Stake would settle it, how far luck has moved it, and whether the
endpoints agree about it. Every figure here reconciles one upstream response
against another, so this page reads the raw snapshots rather than the
dashboard's derived rows.

## The cards

| Card | Shows |
|---|---|
| Position | The balance endpoint's position, carry included |
| Settled if the month ended now | The account's month P/L (position minus carry), plus carry, with the effective share rate beneath |
| Luck gap | Position against the balance endpoint's own expectation, with this month's expectation beneath |
| Carried forward | Carry from earlier months |

## The panels

- **Luck.** Position; the balance endpoint's expectation (carry included);
  this month's expectation (carry removed); and the luck gap between them.
  Negative means players are ahead of the math so far this month. At real
  volume a gap of thousands can be ordinary variance.
- **What would be settled.** The studio P/L this month as the account books
  it (position minus carry), gross house win this month (the sum of roster
  profit), the effective share rate between them, carry, the result, and what
  would be paid. A month that settles negative pays nothing and carries its
  deficit into the next.
- **Reconciled to the account.** The account's month P/L, the per-game booked
  cuts summed (the roster's `revenueShare`), and the **account adjustment**
  between them. The account figure is the one used everywhere.
- **Where the month is heading.** The median *complete* day so far this month,
  applied to every full day left, gives a studio P/L at month end, and the
  settled figure after carry.
- **Today against yesterday.** Studio P/L since 00:00Z, against the same hours
  of yesterday, read from the collector's trail.

## The account is the source of truth

This month's studio P/L is the account's own figure: the balance endpoint's
position minus carry, as the account page shows it. Each game's P/L is the cut
the account booked for it (`revenueShare`), and any difference between their
sum and the account is shown as an **account adjustment** rather than spread
across games, so a per-game breakdown always adds up to the account.

Games change revenue model during a month - the 10% revenue share to the 5%
GGR split - so no single rate times gross matches the account. The effective
rate shown is the account's month P/L over gross; it moves when a game changes
model. Today against yesterday is the change in position minus carry. See
[Money units](../configuration.md#money-units).

## Do the endpoints agree?

One row per roster game, in gross US dollars:

| Column | From |
|---|---|
| /stats profit | The roster response |
| /games profit | The catalogue response |
| Difference | Between the two |
| Per-mode sum | The game's per-mode response, summed |
| Difference | Between that and the roster |
| Status | **reconciles**, **differs**, or **nothing to compare** |

The three responses are fetched seconds apart in the same poll, so a small gap
on a busy game can be timing. One that persists across polls is not.

## Freshness

When each endpoint was last read successfully, how old that is, and whether it
is **fresh** or **stale**. Stale means older than three of its own polls, so an
endpoint polled every 15 or 60 minutes is judged on its own cadence (see
[`intervals`](../configuration.md#where-to-poll-and-how-often)).
