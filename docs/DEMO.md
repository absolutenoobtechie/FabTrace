# Five-minute judge demo

Everything below runs on the real simulation and controller. Preset scenarios are ordinary seeds. Judges can change any parameter and get new results.

**Before you start:** run `node tools/serve.mjs` and open `http://localhost:5173/` full-screen; 1280×720 or larger works. Keep "pause on decisions" ticked. Do the whole run once beforehand: it is deterministic, so it will behave the same live.

## 0:00 — Opening: one meter, six tools (30 s)
Preset **Twin tools** loads by default.
> "Six wet tools share one UPW meter. FABTRACE predicts that meter minute by minute from the production schedule. Look at T1 and T2 in the schedule lanes — they start together every time. If one of them over-draws, the meter can't say which."

Point at the tool lanes and the flat residual inside the grey noise band.

## 0:30 — Discovery (45 s)
Press **Next decision**. At t ≈ 49 the residual jumps and an ALARM line appears.
> "Detection says *something* is wrong. It doesn't say where."

In the case file, show T1, T2, T3, T4 and "meter bias" all plausible. Read the purple line: *"Indistinguishable on the evidence so far: … T1 ≡ T2 …"*.

Optional: ask a judge to open **Scenario → change** and pick a different hidden fault instead. The rest of the flow adapts.

## 1:15 — The experiment: the key moment (60 s)
The same pause shows *Experiment 1: move lot L112 on T1 −2 min*.
> "Instead of waiting, FABTRACE searched every permitted change. This one moves one lot two minutes earlier, inside its allowed window, with no extra water, no extra cycle and the deadline still met. Watch the two predictions."

The blue (T1) and magenta (T2) predicted traces split. Read the dek: *"0.0σ apart … separate by 11.1σ"*. Open **options weighed** in the log to show the alternatives and the rejected ones (hot lots, busy zones).

## 2:15 — Diagnosis and recovery (45 s)
**Next decision** → t = 92: *Identified: T2 over-consuming, P > 0.999, 3.9 L/min, fit within noise.* T1's isolated two minutes were clean; T2 then started and the excess appeared.
> "It doesn't stop at a label. It plans maintenance at T2's next idle point, moves the lot that was in the way within its window, and keeps running lots protected."

**Next decision** twice more → *Recovery verified: re-measured abnormal draw 0.02 L/min (was 3.88)*.
> "It measured the result instead of assuming it."

Press **T** (Truth) to show that T2 really was the faulty tool, and the true loss so far.

## 3:00 — Compare with passive monitoring (40 s)
Open **Compare** (passive diagnosis is pre-selected).
> "Same plant, same fault, same noise at every minute. Passive diagnosis has the same maths but never experiments. It is still stuck between T1 and T2."

Point at the loss chart: FABTRACE ~240 L against passive ~840 L by end of shift. Lots and deadlines are identical.

## 3:40 — Resource management (30 s)
Scenario → **Dry spell**. Press **Next decision** a few times.
> "Fresh supply is capped at 18 L/min. The tank falls, but the meter matches the schedule, so this is a supply limit, not a leak. UPW goes to production first. Reclaimed water serves utility users first. When a lot can't be fully supplied it waits — it is never run short — and late lots are reported, not hidden."

## 4:10 — Limits (25 s)
Scenario → **Frozen schedule** (every lot is a hot lot), then **Next decision** twice.
> "Here no experiment is allowed. FABTRACE says so, lists what it rejected and why, and abstains instead of guessing."

Optionally show **Two at once**: two simultaneous faults are outside the model, the fit test fails, and it abstains.

## 4:35 — Evidence (25 s)
Open **Evidence**.
> "100 held-out paired scenarios. All policies share the detector, inference and recovery — only the experimenting differs. Here's how often each one names the right source, the paired loss difference with confidence intervals, and the detectability frontier: where faults become too small or too noisy to call. These are simulated results, and we say so."

## If something goes wrong
- The app is offline and deterministic: **Reset** (R) returns to t = 0.
- If the browser tab misbehaves, reload; presets are built in.
- Evidence view says "No stored results": run `node tools/bench.mjs --n 30` (about 40 s) or use the in-browser re-run button.
