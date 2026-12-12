# V4 water allocation: method, certificate and limits

Code: `engine/scheduler.js` (pure functions), wired in `engine/controller.js`.
Tests: `tests/v4.test.mjs` V4-1 to V4-6 and V4-8.

## What problem is solved

During a fresh-water restriction, three users compete for a fixed allowance:

| Stage | Need | Kind | Source |
|---|---|---|---|
| Exhaust scrubbers | 15 L/min | **hard minimum** (safety) | reclaim, then fresh |
| UPW make-up (production) | enough to keep the 8 m³ tank above its 600 L reserve for the lots that start | soft, drives throughput | fresh only (grade rule) |
| Cooling-tower make-up | 15 L/min | soft | reclaim, then fresh |

The 15 + 15 L/min split of the 30 L/min utility load is a **synthetic assumption**. The PUB
guide [1] gives the fab-wide split (about 11 % scrubbers, 12 % cooling) but no per-stage minimum.

V3 handled this with a fixed rule: UPW first, utility from what is left, and a myopic check that
holds a lot due now if starting it would breach the reserve. V4 adds two layers.

## Layer A: flow split each minute (closed form)

A lexicographic linear programme with one constraint per resource. Priority order: scrubber
minimum, then UPW make-up toward the V3 target, then cooling, then least fresh water. For a
problem of this shape (one shared budget, nested priorities, linear costs) a priority fill is
exactly optimal; V4-1 checks it against a brute-force grid on 120 random states.

The reclaim level is a noisy reading. The scrubbers count on reclaim only down to a 12 L margin
(two sensor standard deviations) and fresh water covers the rest. Reclaim is still requested up
to the reading plus the margin, so no reclaimed water is left unused when the reading is low.

If supply plus reliable reclaim cannot cover 15 L/min, the minute is marked `hardInfeasible`,
everything goes to the scrubbers, and the event `allocation.stage-infeasible` says so. That
shortfall is counted as **unavoidable**. Shortfall at any minute where supply that the
controller could see would have covered the minimum is counted as **preventable**.

## Layer B: lot-start plan (rolling horizon)

Every minute that lots are due and supply is restricted (or the V3 rule would hold a lot), the
controller plans start times for every pending lot in the next 90 minutes (plus a 32-minute tail
for lots already running):

* **Decision.** A start minute for each lot, never earlier than scheduled (V4 only delays lots,
  through the same hold/release mechanism V3 uses). A lot may be deferred beyond the window.
* **Constraint.** The UPW tank, simulated minute by minute with the forecast production rate
  and every lot's recipe profile, stays at or above 600 L.
* **Objective.** Weighted lateness past each lot's latest start: hot (locked) lots weigh 10,
  others 1, plus 0.001 per minute of any delay. A deferred lot is charged as if it started at the
  end of the window plus a 60-minute penalty, so deferring is never free.
* **Search.** Lots are decoded in a priority order by a serial schedule-generation scheme (each
  lot at its earliest feasible start on a 5-minute grid plus event minutes). The V3 order
  (earliest deadline first) is the starting incumbent, so the plan is never worse than that
  order under the model. With at most 7 competing lots, branch and bound over all orders runs
  with a 600-node limit. With more than 7 lots, only the deadline order is decoded: the gain
  over V3 then comes from looking 90 minutes ahead (placing each lot at its first start that
  keeps the reserve for everything already planned) rather than from reordering. A local
  search over orders for large plans is a possible next step; it was not added after the
  benchmark was pre-registered.
* **Speed.** Plans take a few milliseconds; the slowest on the development seeds took 57 ms.

## Certificate (what "optimal" may mean)

A lower bound is computed for every plan: for each lot alone, the cheapest feasible start
(scanned over every minute) with every other lot's draw removed. This is valid for every
feasible plan, not only the ones the decoder can produce, because the tank update
`V' = min(V + P − D, (1 − k)V + kS)` is non-decreasing in the level V and non-increasing in the
draw D: removing other lots can only raise the tank. V4-3 checks the bound against an exhaustive
search over all start vectors on small cases.

* If the plan's cost equals the bound, it is reported as **optimal within the planning model**.
* Otherwise it is reported as **best plan found, at most X weighted minutes above the bound**.
* When the bound is zero (many lots competing), no optimality claim is made at all.

"Within the planning model" matters: the plan assumes the current supply cap persists for 90
minutes and that recipes draw their nominal profile. It is not a claim about the real plant.

## Dormancy

With no restriction and no lot the V3 rule would hold, optimized mode returns exactly the V3
allocation. V4-5 checks that runs are bit-identical to V3 on unrestricted seeds and that the
stored V3 evidence rows are reproduced.

## Ablations used in the benchmark

`plan-only` (plan, V3 flows), `flows-only` (stage flows, V3 admission) and `no-admission`
(every due lot starts) separate the two layers' effects. They are not offered in the UI.

## Known limits

* Single shared supply; no multi-source pricing, tank-to-tank transfers or reclaim-to-UPW
  treatment (the grade rule forbids it in this model).
* The plan never moves a lot earlier and never changes a tool assignment.
* Supply forecasts are "current cap persists". A restriction that lifts early makes the plan
  conservative; one that deepens makes it optimistic. Plans are refreshed every minute lots are
  due, so this is corrected quickly.
* Water quality is not part of the allocation in this release (see LIMITATIONS_V4.md).

[1] PUB Singapore, water-efficiency guide for wafer fabrication and semiconductor plants (v2).
