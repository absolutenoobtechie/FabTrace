# FABTRACE V3 demonstration walkthrough

This is the shortest reliable judge-facing path through the local simulation. All outcomes are simulated.

## Start

1. Launch the project with `npm start` from the project root (`node tools/serve.mjs` is equivalent).
2. Open `http://localhost:5173/`.
3. Leave the case as **Twin tools** and keep **pause on decisions** enabled.
4. Read the first proposition: FABTRACE watches ultrapure water in a simulated semiconductor line and can change the production schedule to create evidence when the shared meter cannot locate waste.

## Observe and investigate

1. Click **Run to first change** or **Next decision**.
2. At the first anomaly, point out the measured M1 reading, plan expectation and unexplained difference. Emphasize that unexplained water is not yet a diagnosis.
3. Show the Possible causes section. The competing equipment probabilities come from the engine and the shared meter’s ambiguity is stated in plain language.

## Experiment: the core innovation

1. Click **Next decision** again.
2. Read the highlighted diagnostic proposal before acting. It identifies the actual lot, tool, old start, proposed start and deadline.
3. Explain: “The schedule change is a measurement instrument. It changes which tools draw water together, so their predicted shared-meter patterns can separate.”
4. Point out the delay, extra water, affected lot and equipment. Approval is optional.
5. Click **Approve test**.
6. Point out the experiment preview: “without change · predictions overlap” and “with change · predictions separate.” The preview comes from the engine after the test starts.

## Diagnose and fix

1. Click **Next decision** and wait for the corrective proposal.
2. Read the engine’s recommendation, expected saving, cautious floor, action water and delay. Mention that costs are illustrative and do not override the water-balance rule.
3. Click **Approve fix**.
4. Show the distinct “executing” state. Say: “Approval started the action; it is not proof that the repair worked.”

## Recover

1. Click **Next decision** until the card says **Checking the fix**.
2. Click **Next decision** once more to reach the recovery outcome.
3. Point out the fresh readings, the verification window and the actual engine verdict. Do not stop at “approved” or “executing.”

## Judge evaluation

1. Open **Judge view** while truth is sealed and show the sealed state.
2. Click **Reveal simulator truth** only when evaluation is intended.
3. Show the hidden component, truth ledger, FABTRACE outcome and constraint violations.
4. Click **Run comparison** and explain that it is a same-scenario, same-noise simulated replay. Use the explicit wording “+600 L vs active,” not “saved by passive.”

## Evidence and method

- **Evidence** separates fresh V3 standard and stress suites, the frozen V2 baseline, No FABTRACE, unnecessary maintenance, diagnostic water, delays, confidence intervals and the V2-held-out frontier.
- **How it works** explains the measured M1 boundary, schedule-as-sensor loop, reclaim boundary, allocation values and glossary.

## Honest alternate paths

- Open **Case → Frozen schedule** to show that the scenario resets and production limits are preserved.
- Return to **Twin tools**, reach the diagnostic proposal and click **Decline**. The engine records the rejection and the investigation remains open rather than implying success.
- For a harder demonstration, try **Dry spell**, **Too faint**, **Two at once**, **On-and-off leak** or **Dirty data**. Present abstention, partial recovery or unresolved outcomes as valid scientific results.

## Language to avoid

Do not say that the application has been validated in a real semiconductor factory, that confidence is certainty, that approval equals repair success, or that reclaim water is interchangeable with ultrapure process water.
