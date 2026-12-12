# What V4 may and may not claim

Use these sentences as written or weaker. Every number is from the synthetic plant.

## May say

* "In a water shortage, FABTRACE V4 protects the scrubbers' minimum supply: across 150 fresh
  simulated shortages, preventable safety shortfalls fell from 37 runs to 0."
* "The trade-off is reported: protecting the scrubbers costs about 0.3 lots per shortage run
  compared with the V3 rule."
* "Its lot-start plan cut weighted lateness by about 38 weighted minutes per run when the water
  split was held the same (95 % CI 8 to 64)."
* "When a plan meets its lower bound, it is optimal within the planning model. That happened
  for about half of the plans."
* "Against a conventional step test with the same budget of four experiments, FABTRACE was
  equally accurate on clean cases and used half the diagnostic water. On stressed cases it was
  right more often (66.9 % vs 57.6 %) and used about 60 % less diagnostic water. Water lost was
  not clearly different."
* "The step test is slightly better at leaks and faster when it is right; FABTRACE is much
  better at telling apart tools that share a zone."
* "Recycling rate is reported as recycled water used divided by (recycled + fresh), the PUB
  definition. In the shortage benchmark it is about 35 %."

## Must not say

* "Optimal", "globally optimal" or "guaranteed" without "within the planning model" and only
  for a plan whose certificate says so.
* "Saves water" for the allocation optimiser. It uses slightly **more** fresh water per
  completed lot (+5.9 L, CI +3.4 to +8.5) because it gives the scrubbers their minimum.
* Any litre or money saving as a real-fab figure.
* "Beats the industry standard." The step test here is one fixed cycle, a fair but simple
  stand-in for conventional practice.
* Anything about resistivity, TOC or particle limits: water quality is grade compatibility and
  flushing only.
* "Meets PUB's 50 % recycling" or any compliance claim: the simulated rate is about 35 %.

## Corrected or qualified from earlier versions

* Allocation was a fixed priority rule (V3). V4 adds constrained optimisation, opt-in; the
  default is still the V3 rule until Sam decides.
* "Zero hard violations" alone is not a reason to switch the default: V4 also costs lots and
  some lateness. See docs/v4/VALIDATION_REPORT_V4.md §1.
* Diagnosis results depend on the seed set: the V3 fresh stress set gave 80.9 %, the V4 fresh
  stress set 66.9 % for the same policy. Quote both or name the set.
