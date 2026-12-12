# VENUE CHECKLIST — protect the demonstration

## Before leaving

- Start from a fresh clone of `main`.
- Run `npm test` and record the result. If Windows passes the quoted wildcard literally, run the explicit test-file expansion documented in the repository and record both outcomes.
- Run `npm start` and open the local application in a browser.
- Test with Wi‑Fi OFF. The **3D Twin** loads Three.js from a CDN, so confirm that the **2D Flat** fallback appears when the CDN is unavailable and note the result.
- Pre-open the required tabs, set browser zoom to **100%** (display setting, not simulated data), close unrelated applications and charge the laptop.
- Keep a backup laptop with the split-view branch and a local copy of the application.

## Thirty-second recovery plan

1. Stop the live interaction and state the last verified engine result aloud.
2. Switch to the already-open local backup tab or the 2D Flat view.
3. If the browser is frozen, relaunch the local server from the clean clone and reload the backup tab.
4. Continue with the preselected Twin Tools story, then show the stored evidence only as **simulated** evidence.

## QA note from this pass

The current `main` build was opened in a host-accessible browser with the 3D Twin active and no console errors or warnings. The 2D Flat presentation was also manually selected and rendered. A true Wi‑Fi-off run was **not completed in this environment** because browser network emulation was unavailable and the machine network was not disabled; therefore the offline fallback remains a venue-side verification item, not a claimed pass.

<sub>The thirty-second recovery target and zoom setting are demo-operational instructions, not simulation measurements.</sub>
