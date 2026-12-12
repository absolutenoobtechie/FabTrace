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

## Pilot principles

- No new hardware for the browser demonstration; use existing meters and an approved gateway for a pilot.
- Runs in a browser or on a plant PC; works offline once local assets are available.
- Configure the topology once per fab.
- Human approval remains required for every consequential action.

**Next step:** pilot on historical meter data from one fab bay.
