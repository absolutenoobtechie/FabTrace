# FABTRACE V3 in plain words (for the team)

**What FABTRACE does.** Six fab tools share one water meter. When more ultrapure water disappears than the production schedule explains, FABTRACE works out where it is going, sometimes by asking the operator to shift a lot or step a pressure, then proposes a fix and checks that the fix worked. It never gets to peek at the simulator's hidden answer.

**What was wrong with V2.** In realistic, messy conditions it blamed equipment on a healthy plant far too often (about one healthy run in three), because it did not know that every production lot uses slightly different amounts of water. It also could not name faults that switch on and off, and it sometimes said a good repair had failed.

**What V3 changes.**
1. It learns how much lots normally differ and does not call a lot-sized wobble a fault.
2. It recognises on-and-off faults and reports their pattern (for example "3 L/min, on half the time").
3. It checks a meter fault properly against the tank level.
4. Before proposing a fix it asks whether the fix would save more water than it uses.
5. After a fix it only says "verified" or "failed" when there is enough data; otherwise it says so.

**Results on 150 new, unseen stressed scenarios (simulation only):**
- Healthy plants wrongly blamed: **0 of 35** (V2: 11 of 35).
- Faults correctly found first time: **81 %** (V2: 51 %).
- Needless maintenance jobs: **7** (V2: 31).
- About **48 L less water lost per shift** than V2 (confidence range 23–76 L), and 187 L less than with no FABTRACE.
- On clean scenarios V3 and V2 perform the same.

**What did not work or still falls short.** Some V3 parts showed no measurable benefit on the new scenarios (the single-lot check and the "is it worth fixing now?" check, which even cost 0.5 L). One in five stressed faults is still not found first time, and fewer than half of the parts of multi-part faults are found. V3 is two to three times slower (about 2 seconds per simulated stressed shift on a laptop).

**Important.** Everything is simulated. Nothing has been tested on a real fab. Money figures use placeholder prices. This historical handover was written before the official PS09 text was supplied; current traceability is in the root `PS09_TRACEABILITY.md`.

**For the frontend.** Nothing in the frontend has to change. New information (on/off pattern, "worth fixing now?", verification quality, lot variation) is available if Codex wants to show it.
