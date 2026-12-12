export const METHOD_HTML = `
<h2>How FABTRACE thinks</h2>
<p>A shared meter can tell you that water is being wasted. It often cannot tell you where. FABTRACE treats the production schedule as a measurement instrument: when the evidence cannot separate two explanations, it looks for a permitted change to future operations that makes them predict different readings — then runs it, watches, and updates.</p>
<div class="loop"><span>observe</span><span>detect</span><span>list explanations</span><span class="key">design an experiment</span><span class="key">act within constraints</span><span>observe again</span><span>update</span><span>recover or abstain</span><span>verify the effect</span></div>

<h3>The simulated section</h3>
<p>Six wet-process tools in three distribution zones draw ultrapure water (UPW) from one tank through one shared header meter. UPW is made from fresh water (75% recovery; the reject stream goes to a reclaim tank). Rinse water partly returns to reclaim. Utility users (scrubbers, cooling make-up, 30 L/min) take reclaim first, then fresh water. One-minute steps, six-hour shift, ~44 lots. Every step closes a mass balance:</p>
<p class="eq">fresh in = utility use + discharge + leakage + Δ(UPW stock) + Δ(reclaim stock)</p>
<p>The balance is checked independently every minute; a tank can never go negative or overflow, and a lot only completes if it received its full recipe water. All parameters are synthetic demonstration values, not specifications of any real fab.</p>
<table>
<tr><th>Quantity</th><th>Value (synthetic)</th></tr>
<tr><td>Recipes</td><td>A: 30 min, 294 L · B: 26 min, 280 L (phase-by-phase draw profiles)</td></tr>
<tr><td>UPW tank / reserve</td><td>8000 L / 600 L; production ≤ 90 L/min</td></tr>
<tr><td>Fresh-water allowance</td><td>160 L/min (restricted in shortage scenarios)</td></tr>
<tr><td>Sensors</td><td>shared meter σ 0.35 L/min (adjustable) · tank level σ 6 L · make-up meter σ 0.2 L/min · zone pressure σ 0.01 bar</td></tr>
<tr><td>Hidden plant mismatch</td><td>each tool draws 2% (≤5%) off nominal; leak pressure exponent 1.05–1.35 (controller assumes 1.2)</td></tr>
<tr><td>Pressure limit</td><td>95–100% of nominal 4.0 bar (model assumption)</td></tr>
<tr><td>Isolation</td><td>Z1 and Z3 may be valved off when idle; Z2 may not (shared recirculation header)</td></tr>
</table>

<h3>What the controller can and cannot see</h3>
<p>It receives the shared meter, tank level, make-up flow, zone pressures, reclaim level, the fresh-water allowance, the tool states reported by the MES, and the public schedule. It never receives per-tool flows, the fault’s type, location, size or onset, or any simulator object. The controller module does not import the simulator; the tests check that identical observations give identical decisions whatever the hidden fault is.</p>

<h3>Detecting</h3>
<p>The schedule predicts what the meter should read each minute. Per-tool draw offsets are learned online from quiet periods (a Gaussian posterior), and the detector runs a two-sided CUSUM on the standardised <i>innovations</i> — prediction errors that already account for what has been learned. An alarm says something is wrong. It does not say where.</p>

<h3>Explaining</h3>
<p>Eleven explanations compete: normal operation, each tool over-drawing, a leak in each zone, a biased meter. For every evidence row (a meter minute, or a 20-minute tank-balance window):</p>
<p class="eq">residual = θ<sub>h</sub> · g<sub>h</sub>(row) + A·m + noise</p>
<p>g is the hypothesis’ signature: “is this tool running”, “(zone pressure)<sup>1.2</sup>, zero if isolated”, or “total expected flow” for a meter gain error (which, crucially, does <i>not</i> appear in the tank balance — a biased meter wastes no water). The per-tool mismatch m is integrated out exactly, so rows are correlated rather than falsely independent; the size θ and the fault’s onset are integrated over grids. Adjacent tank windows do not share level readings, so their errors stay independent. A best explanation must also pass an absolute fit test: if even the best model leaves residuals far beyond noise, FABTRACE abstains instead of reporting the least-bad wrong answer.</p>

<h3>Choosing an experiment</h3>
<p>For each permitted change it predicts, per explanation, the residuals of the next 60 minutes, and scores how well those futures can be told apart with a lower bound on mutual information for Gaussian mixtures (pairwise Bhattacharyya distances). The value of an experiment is the increase in that bound over doing nothing, minus its cost (a fixed disturbance cost plus 0.01 nats per minute of delay). Three kinds are considered:</p>
<ul>
<li><b>Schedule shift</b> — move a future lot within its permitted start window, without breaking its deadline, tool exclusivity, maintenance or isolation windows. Hot lots and running lots are never touched.</li>
<li><b>Pressure step</b> — 95% pressure for 15 minutes in an idle zone; a leak there shrinks by ~6%, which may be smaller than noise.</li>
<li><b>Isolation step test</b> — valve off an idle, isolatable zone for 8 minutes; a leak inside it disappears from the meter.</li>
</ul>
<p>Every candidate goes through the same validator the plant enforces. Rejected options and their reasons are shown in the log. If nothing is worth its cost, FABTRACE does nothing — and says so.</p>

<h3>Recovering and verifying</h3>
<p>At posterior ≥ 0.95 with an acceptable fit: a suspect tool gets a 15-minute maintenance window at its next idle point (lots in the way are re-routed to qualified tools or shifted within their windows); a leaking zone is lowered to 95% pressure at once and isolated for a 25-minute repair when a window exists; a biased meter is flagged and its readings corrected, with no equipment action. Maintenance only removes a fault that is really there. After the action, monitoring restarts on fresh readings and the abnormal draw is re-measured; if the anomaly persists, the case reopens.</p>

<h3>Allocating water by grade</h3>
<p>Each minute: UPW make-up for production first (fresh water only — reclaimed water can never enter the UPW system), utility demand from reclaim next, then fresh water within the remaining allowance. Shortfalls are reported, not hidden. Before a lot starts, admission control projects the UPW tank over the lot’s duration at the current supply; if it would cross the reserve, the lot waits. A lot is never started that cannot be fully supplied.</p>

<h3>Limits</h3>
<ul>
<li>A software prototype on a synthetic six-tool model. No real fab, no real hardware, no validated hydraulics. Pressure limits, water grades and isolation rules are modelling assumptions.</li>
<li>One primary fault at a time is modelled. Two simultaneous faults are outside the hypothesis set; the fit test is designed to make FABTRACE abstain rather than misattribute.</li>
<li>Very small faults under heavy noise, or schedules with no flexibility, may remain unidentified. That is the correct outcome.</li>
<li>Real deployment would need equipment-specific constraints, qualified instrumentation, integration with MES and facility control systems, and engineering validation.</li>
</ul>`;
