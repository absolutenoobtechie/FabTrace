# V4 limitations

All V3 limitations (docs/v3/LIMITATIONS_V3.md) still apply. V4 adds these.

1. **Simulation only.** Every V4 number comes from the synthetic plant. Nothing was measured in a fab.
2. **Synthetic stage minimums.** The 15 L/min scrubber minimum and 15 L/min cooling need are
   assumptions chosen to split the existing 30 L/min utility load. Real minimums depend on the
   exhaust design and the cooling load.
3. **Optimality is model-scoped.** A plan is called optimal only when its cost meets a lower bound
   that is valid for every feasible start schedule of the planning model. The planning model
   assumes the current supply cap persists for 90 minutes and nominal recipe draws. When many
   lots compete, the bound is often zero and no claim is made.
4. **Large plans are not reordered.** With more than 7 competing lots the plan keeps the
   deadline order (see ALLOCATION_METHOD.md).
5. **Trade-off, not a free gain.** Protecting the scrubber minimum takes fresh water from UPW
   make-up. In some shortages that costs lots or adds lateness compared with the V3 rule. The
   benchmark reports this.
6. **Lots are only delayed.** The plan never starts a lot early or moves it to another tool.
7. **Water quality is not modelled in V4.** The plan proposed resistivity limits with flushing
   before a zone may return to production. It was left out of this release to protect
   stability. Any future thresholds (for example 18 MΩ·cm for UPW) are simulation assumptions,
   and a zone whose flush reaches its maximum without meeting the threshold must stay blocked.
8. **Step-test baseline is one fixed cycle.** `stepTest` stands for the conventional practice
   of isolating zones in turn (district-metering-style step tests). Real operators adapt the
   order; a smarter manual sequence could do better than this baseline.
9. **Default unchanged.** The engine default is still the V3 allocation rule.
