# 851 L vs 239 L lost per incident (~72% less)

*Twin Tools incident — without FABTRACE vs with FABTRACE.*

- **37 to 0 preventable safety violations** across **150 shortage scenarios**, with more lateness and **46 fewer lots** as the honest trade-off.
- **31 to 7 unnecessary maintenance calls**.
- Less wasted UPW also means less purification energy and chemicals.

Scales with incident frequency: every incident caught early saves about 600 L (simulated).

All results are from our simulation.

---

# DEPLOYMENT — connect the intelligence to the plant

Prototype deployment path: connect existing plant signals to FABTRACE through an approved gateway.

```mermaid
flowchart LR
  M[Existing meters\nflow, tank and process readings]
  G[Data gateway\nOPC UA / MQTT]
  E[FABTRACE engine\nmonitor + investigate + allocate]
  C[Operator console\nExperience / Engineering]
  A[Human approval\nexperiment or corrective action]
  M --> G --> E --> C --> A
  A -. approved action .-> E
```

- No new hardware for the browser demonstration; use existing meters and an approved gateway for a pilot.
- Runs in a browser or on a plant PC; works offline once local assets are available.
- Configure the topology once per fab.
- Human approval remains required for every consequential action.

**Next step:** pilot on historical meter data from one fab bay.

---

# PLAN + ROLES — how the project got here

```text
V1 Detection → V2 Core engine → V3 Active diagnosis + safety
→ V4 Shortage allocation + audit fixes → Frontend redesign
→ 3D twin → With vs Without
```

## Roles

| Workstream | Owner |
|---|---|
| Engine, contracts and scientific logic | [Name] |
| Frontend and operator experience | [Name] |
| 3D twin and factory visualization | [Name] |
| Testing, QA and release verification | [Name] |
| Pitch, demo and judge coordination | [Name] |

---

# WHAT WE IMPROVED — evidence before excitement

- An independent audit found **2 high-severity bugs**. Both were fixed and covered by regression tests.
- Added a fair, equal-budget step-test comparison.
- Added constrained shortage allocation with its trade-off shown beside the protection result.
- Simplified the UI into **Experience** and **Engineering** modes, with paired **With vs Without FABTRACE** proof.
- Corrected claims: no “first” claim, no universal optimality claim, and **“optimal within the model” only when certified**.
