# FABTRACE website review — product overview

Audit date: 11 December 2026  
Application: local FABTRACE V3, contract 2.1.0  
Scenario used for the main walkthrough: Twin tools  
Review method: live interaction in the running browser at `http://localhost:5173/`, supplemented by the repository's public documentation. The application was not modified.

## What FABTRACE does, in plain English

FABTRACE watches the shared ultrapure-water meter in a simulated semiconductor facility. It compares the meter with the water use expected from the production schedule. When the meter is higher than the plan, FABTRACE does not immediately blame a machine. It keeps several possible causes alive, then can ask an operator to approve a small, permitted production change that makes the competing explanations predict different meter readings. After the evidence separates them, FABTRACE can recommend maintenance and then checks fresh readings to see whether the repair actually worked.

The key idea is simple:

> A production schedule can be used as a measurement instrument when the ordinary meter cannot locate the waste.

The visible application communicates that idea through a live factory schematic, a shared-meter chart, possible-cause probabilities, a diagnostic-test card, an operator approval rail, measured recovery, and an explicitly sealed Judge view.

## What opens first

The first screen is an editorial industrial workspace rather than a generic dashboard. It contains:

- a top navigation for Investigate, Evidence, How it works and Judge view;
- a truth-sealed indicator;
- the selected case (`Twin tools`), clock, Reset, Play/Pause, `+1 min`, `Next decision`, simulation speed and pause-on-decision controls;
- a story rail beginning with “Find the water the meter cannot explain”;
- progress stages: Observe, Notice, Test, Identify, Fix, Verify and Outcome;
- the live SVG factory visualization;
- current situation and operator decision content;
- meter measured, plan expected, unexplained water and estimated-volume metrics;
- expandable technical sections for possible causes, test details, plant state and the event log.

At time 0 the state is honest and intentionally sparse: readings are unavailable, estimated volume is `0 L`, no cause is open, and the controller says it sees observations rather than hidden fault truth. The main suggested action is `Advance`.

## What the factory represents

The schematic is driven by the engine topology. It shows fresh supply, the UPW plant, an ultrapure-water tank, the shared M1 header meter, three zones, six tools, a reclaim tank, the utility loop and drain. Pipes have directional flow styling. Equipment is selectable. The selected panel gives measured and expected flow, but also correctly warns that per-tool flow is an engine estimate rather than an individual sensor reading.

The application distinguishes process-grade ultrapure water from utility-grade reclaim. The How it works page explicitly states that reclaim is never silently routed back to UPW users. This is scientifically important, but the reason semiconductor manufacturing needs process-grade water is not explained prominently on the first screen.

## What the user does

The main interaction is to advance the simulation. `+1 min` moves one simulation minute; `Play` runs continuously at the selected simulation-minutes-per-second setting; `Next decision` advances to the next engine decision; and `Reset` returns to time 0 with truth sealed. With pause-on-decisions enabled, the controller stops when an operator decision is required.

In the observed Twin tools run:

1. At `t=0`, the user saw the normal baseline state.
2. `Advance` reached `t=51`, where M1 measured `41.3 L/min` against `37.3 L/min` expected: `4.1 L/min` unexplained. The interface emphasized that this was evidence of a problem, not proof of a particular machine.
3. At `t=54`, FABTRACE proposed moving lot `L112` on `T1` from `92` to `90` minutes. T1 and T2 were `0.0σ` apart without the change and predicted `13.2σ` separation with it. The proposal showed `0 L` extra water, `0 min` delay, expected information gain `0.095 nats`, cost `0.05`, and the permitted window/deadline.
4. After approval, the test ran. At `t=92`, evidence favored T2: T1 moved from `21%` to `0%`, T2 from `21%` to `100%`; uncertainty fell from `1.79` to `0.00 nats`.
5. FABTRACE recommended maintaining T2 for 15 minutes from `t=122`, flushing for 2 minutes, and returning lot `L118` at `139` minutes. It estimated `555 L` saved, with a cautious floor of `522 L`, `20 L` action water and `3 min` delay. The recommendation was separately approved.
6. Recovery was measured rather than assumed. The final result was `0.01 ± 0.46 L/min` abnormal draw versus `3.77 L/min` before; the engine observed all `30` minutes of the planned window and returned `verified`.

## What is essential versus supplementary

Essential for a first-time judge:

- the shared meter is above the schedule-based plan;
- several causes look alike;
- a permitted schedule change creates separating evidence;
- the operator approves a diagnostic action and a repair separately;
- recovery is verified from new readings;
- all values are simulated and truth is sealed until Judge view.

Supplementary but valuable:

- the full possible-cause table and credible set;
- sigma separation and information gain;
- plant tanks, supply and production state;
- event log;
- benchmark confidence intervals and held-out frontier;
- the scientific methodology page.

## First-time-user assessment

The interface is visually distinctive and the live flow is credible. A first-time user can understand that a meter anomaly is being investigated and can operate the simulation. However, the first screen never plainly says “semiconductor factory” or explains why ultrapure water matters. The phrase “Find the water the meter cannot explain” is memorable but abstract. The innovation becomes understandable after reading the diagnostic card or How it works page; it is not fully obvious within the first 10–15 seconds without a presenter.

The strongest communication is the operator decision card and the measured recovery card. The weakest communication is the transition from a normal plant to “why a schedule change is a measurement”: the current UI uses accurate technical language (`σ`, `nats`, lot windows) before giving the simplest possible explanation.

