# FABTRACE V3 — Final Judge Demonstration

This is the shortest honest demonstration of both PS09 capabilities: active water forensics and constrained water allocation. All values are simulated.

## 1. Start

```powershell
cd C:\Users\Lenovo\Downloads\FABTRACE_V2_Codex_Ready\fabtrace
npm start
```

Open `http://localhost:5173/`. Leave **pause on decisions** enabled and keep **Truth sealed** until the Judge step.

## 2. Twin tools — the innovation

1. Select **Twin tools** and click **Run to first change**.
2. Point out the shared M1 meter and the schedule-based expected flow. In the verified run the meter showed 41.3 L/min against 37.3 L/min expected, a 4.1 L/min unexplained difference. This is an anomaly, not a diagnosis.
3. Use **Next decision**. Explain that T1, T2 and other hypotheses remain plausible because the shared meter cannot separate tools that run together.
4. Approve the diagnostic experiment only after reading its affected lot, permitted window, expected water and delay. In the verified run FABTRACE moved L112 on T1 from 92 to 90 minutes; predicted separation changed from 0.0σ without the change to 13.2σ with it.
5. Show that approval starts an experiment; it is not proof. Let the experiment execute and observe the updated confidence.
6. When the corrective proposal appears, show the expected saving, cautious floor, action water, delay and safety reasons. Approve **Maintain T2**.
7. Let the recovery period run. Point out the separate verifying state and the subsequent measured verdict. The verified run reported no renewed anomaly for 30 minutes, 0.01 ± 0.46 L/min after versus 3.77 L/min before, with 30/30 readings.
8. Open **Judge view**. Confirm that truth is still sealed, then click **Reveal simulator truth**. Only now show T2, the simulated avoidable loss, maintenance water and the recovery verdict.
9. Run the paired comparison. Explain the row as “versus active reference”; do not call it a guaranteed saving. The verified run showed 240 L active loss versus 840 L passive loss, with a 3-minute active delay.

If the operator declines the experiment or correction, the engine records the rejection and the UI returns to investigation. Do not restart and call that a successful outcome.

## 3. Dry spell — water allocation

1. Change the case to **Dry spell** and start it fresh.
2. Run to the first observation. The verified UI showed an 18.0 L/min fresh allowance, a 13.5 L/min process-grade production cap, a 3,374 L UPW tank, 1,180 L reclaim tank and 30.0 L/min utility coverage from reclaim.
3. Explain the order shown by the live allocation ribbon: fresh water makes process-grade UPW first; reclaim covers compatible utility demand; fresh utility water is used only within the remaining allowance. Reclaim cannot silently substitute for UPW.
4. Open **Plant state** or the Lab log if a hold appears. A held lot is a protection decision, not a hidden failure: FABTRACE will not start a lot that cannot receive its full modeled water requirement and reserve.
5. Point out that the narrative identifies this as a supply limit, not a leak. Any shortfall, delay, missed deadline or scrap remains an engine result.

## 4. Honest boundary cases

- **Frozen schedule:** all lots are fixed. The engine declines unsafe experiments and explains that the available test cannot be performed; uncertainty remains visible.
- **Too faint:** a 0.5 L/min fault under 1.0 L/min meter noise does not force a named cause. The observed run completed without an unsupported maintenance action.
- **Quiet shift:** the normal case ends without an equipment diagnosis.

## 5. Evidence and How it works

Use **Evidence** after the live story. State that the charts are stored paired simulation results, not factory measurements. Show the V3 stress comparison, confidence intervals, diagnostic water, production delay, unresolved runs and the unchanged V2 held-out frontier label. Use **How it works** to explain that the plant models grade compatibility and flushing; it does not simulate detailed resistivity, TOC or particle chemistry.

## 6. Judge language to use

Say “simulated,” “estimated,” “possible cause,” “confidence,” “recommended,” “verified” or “unverified.” Do not say “the sensor saw T2,” “guaranteed savings,” “real-fab validation” or “full global optimization.”
