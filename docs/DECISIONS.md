# Decision record

Short notes on the main architectural and scientific choices, and why.

**1. One zero-dependency JavaScript engine, shared everywhere.** The simulation, inference, experiment design, recovery and benchmark are plain ES modules. The browser app, a Web Worker, the Node test runner and the evaluation CLI all import the same files. Alternatives considered:
- A Python/NumPy backend with a web frontend — two runtimes, a network hop and a server to keep alive during the demo.
- A WebAssembly core — opaque for undergraduate teammates.

The problems here are small (six tools, 6×6 matrices, 360 steps), so plain JS is fast enough: about 0.1–0.4 s per full simulated shift, and 60 fps during playback. Nothing needs installing, nothing needs the internet, and the live demo and the evaluation cannot drift apart.

**2. No UI framework.** The interface has four views and one canvas renderer. A framework would add a build step and dependencies without changing what the product can do. Canvas 2D draws the timeline; the DOM handles text and controls.

**3. Bayesian model comparison instead of machine learning.** There is no training data, and the judges need explanations. Each hypothesis is a linear-Gaussian model of the meter residual, so evidence can be computed exactly and explained in σ units. ML anomaly detectors would add opacity and nothing we need.

**4. Per-tool draw mismatch integrated out, not ignored.** Real tools never draw exactly the nominal amount. Treating every minute as independent noise made the detector raise false alarms and made confidence too high. Marginalising a Gaussian per-tool mismatch (Woodbury identity) makes rows correctly correlated. The same posterior also drives online calibration during quiet periods.

**5. CUSUM on innovations.** A CUSUM on raw residuals raised a false alarm in development (seed 7) because of systematic draw mismatch. Running it on one-step-ahead innovations of the calibrated model fixed that. This was found by testing, not assumed.

**6. Fault onset is unknown, so it is integrated over.** An early version fixed the onset at the CUSUM change-point estimate. When that estimate was off by a few minutes, a correct leak model looked inconsistent and FABTRACE wrongly abstained. Onset is now a minute-resolution grid over the pre-alarm window.

**7. Experiment value = information bound minus cost.** We use the pairwise Bhattacharyya lower bound on mutual information for Gaussian mixtures (Kolchinsky & Tracey 2017). It is cheap, explainable as "how far apart the futures are", and goes to zero when explanations predict identical futures. Monte-Carlo expected information gain was rejected as slower and noisier for the same purpose.

**8. Isolation step tests added beside pressure steps.** The brief suggests ±5% pressure experiments. With a realistic leakage exponent (~1.2), a 5% step changes a leak by only ~6%, often below meter noise. That is physics, and it is kept and shown. In development, leak cases were therefore almost never localised. Briefly valving off an idle zone (a standard district step test) is far more informative, so it was added as a separate experiment type with its own constraint (Z2 may not be isolated). The schedule-only baseline shows how much of the gain comes from it.

**9. Counter-based randomness.** Every random number is a function of (seed, stream, minute, channel). A policy that takes more actions therefore cannot receive different sensor noise. This is required for fair paired comparisons and is covered by test 19.

**10. Hidden truth lives in one module.** Only `sim.js` reads the fault. The controller modules do not import it (test 5a scans for this), receive deep-copied observations, and produce identical decisions for identical observation streams whatever the fault is labelled (test 6).

**11. Maintenance and repair durations (15 and 25 min).** With 44-minute lot cycles and 30-minute recipes, a 30-minute maintenance window almost never existed. Shorter, explicitly synthetic durations make recovery schedulable without lot cancellations. Both values are documented as modelling assumptions.

**12. Development and held-out separation.** Thresholds (CUSUM h = 9, identify at P ≥ 0.95, fit rejection at 4.5σ) and experiment costs were tuned only on seeds 5000–5099 and a handful of preset seeds. Reported results use seeds 900000–900099, which were not looked at during tuning.
