"""Browser walkthrough for the V2 Living Blueprint.

Requires the documented optional dependency:
    pip install playwright && playwright install chromium
Run with: python tests/e2e_demo.py
"""
import asyncio
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 5174


def wait_for_server():
    for _ in range(50):
        try:
            urllib.request.urlopen(f"http://localhost:{PORT}/", timeout=0.5)
            return
        except Exception:
            time.sleep(0.1)
    raise RuntimeError("server did not start")


async def advance_decision(page):
    await page.click("#nextBtn")
    await page.wait_for_timeout(150)
    approval = page.locator("[data-approve]")
    if await approval.count():
        title = await page.locator("#decisionPanel h3").inner_text()
        await approval.click()
        await page.wait_for_timeout(150)
        return title
    return None


async def main():
    server = subprocess.Popen(
        ["node", "tools/serve.mjs"],
        cwd=ROOT,
        env={**os.environ, "PORT": str(PORT)},
        stdout=subprocess.DEVNULL,
    )
    failures, browser_errors = [], []

    def check(condition, message):
        print(("PASS " if condition else "FAIL ") + message)
        if not condition:
            failures.append(message)

    try:
        wait_for_server()
        async with async_playwright() as playwright:
            executable = shutil.which("google-chrome") or shutil.which("chromium")
            browser = await playwright.chromium.launch(
                executable_path=executable, args=["--no-sandbox"]
            ) if executable else await playwright.chromium.launch()
            page = await browser.new_page(viewport={"width": 1440, "height": 900})
            page.on("pageerror", lambda error: browser_errors.append(str(error)))
            page.on("console", lambda message: browser_errors.append(message.text) if message.type == "error" else None)
            await page.goto(f"http://localhost:{PORT}/", wait_until="networkidle")

            check("Twin tools" in await page.inner_text("#scenarioName"), "default scenario loaded")
            check("sealed" in (await page.inner_text("#truthLabel")).lower(), "hidden fault is sealed")

            for _ in range(14):
                await advance_decision(page)
                if "Recovery verified" in await page.inner_text("#eventLog"):
                    break
            log = await page.inner_text("#eventLog")
            check("Anomaly detected" in log, "anomaly detected through the UI")
            check("Experiment 1" in log, "diagnostic experiment recorded")
            check("Identified: T2 over-consuming" in log, "diagnosis reached: T2")
            check("Approved: Maintain T2" in log, "corrective approval recorded")
            check("Recovery verified" in log, "recovery verified on new data")

            await page.click("#truthBtn")
            await page.wait_for_timeout(250)
            check("T2" in await page.inner_text("#judgeContent"), "judge reveal exposes simulator truth")
            await page.click("#compareBtn")
            await page.wait_for_timeout(900)
            comparison = await page.inner_text("#compareOutput")
            check("water saved vs active" in comparison, "comparison uses an explicit delta label")
            check(await page.locator("#lossChart").is_visible(), "loss comparison chart is visible")

            await page.click("[data-view=investigate]")
            await page.click("#setupBtn")
            await page.select_option("#scenarioSelect", "shortage")
            await page.click("#setupConfirm")
            await page.wait_for_timeout(250)
            check("Dry spell" in await page.inner_text("#scenarioName"), "scenario switching loads Dry spell")

            await page.click("#setupBtn")
            await page.select_option("#scenarioSelect", "frozen")
            await page.click("#setupConfirm")
            await page.wait_for_timeout(250)
            check("Frozen schedule" in await page.inner_text("#scenarioName"), "scenario switching loads Frozen schedule")
            for _ in range(4):
                await advance_decision(page)
            check("No experiment run" in await page.inner_text("#eventLog"), "frozen schedule explains why no test ran")

            await page.click("[data-view=evidence]")
            await page.wait_for_timeout(600)
            evidence = await page.inner_text("#evidenceContent")
            check("Held-out standard suite" in evidence, "evidence view loads repository data")
            check(not browser_errors, f"no browser errors ({browser_errors[:3]})")
            await browser.close()
    finally:
        server.terminate()
    print("\nALL PASSED" if not failures else f"\n{len(failures)} FAILED")
    sys.exit(1 if failures else 0)


asyncio.run(main())
