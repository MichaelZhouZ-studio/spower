/**
 * One-shot UI evidence driver (v0.2.0 acceptance ②/③/④):
 * opens the evidence page in local Edge via playwright-core, reads
 * window.__EVIDENCE__ and takes a single screenshot.
 *
 *   npx vite --host 127.0.0.1 --port 5174 &   (bare start, no pipe)
 *   npx tsx scripts/ui-evidence.ts
 */

import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1000 } });
  page.on("pageerror", (err) => console.log("[pageerror]", err.message));
  page.on("console", (msg) => { if (msg.type() === "error" || msg.type() === "warning") console.log("[console]", msg.type(), msg.text().slice(0, 200)); });
  await page.goto("http://127.0.0.1:5173/evidence.html");
  await page.waitForFunction(() => (window as unknown as { __EVIDENCE__?: Record<string, unknown> }).__EVIDENCE__?.status !== undefined, undefined, { timeout: 20000 });
  await page.waitForTimeout(800);
  const ev = await page.evaluate(() => (window as unknown as { __EVIDENCE__: Record<string, unknown> }).__EVIDENCE__);
  console.log(JSON.stringify(ev, null, 2));

  mkdirSync(resolve(here, "../tests/out/ui"), { recursive: true });
  const shot = resolve(here, "../tests/out/ui/editor-table-chart.png");
  await page.screenshot({ path: shot, fullPage: false });
  writeFileSync(resolve(here, "../tests/out/ui/evidence.json"), JSON.stringify(ev, null, 2), "utf8");
  console.log(`screenshot: ${shot}`);
  await browser.close();
  if (ev.status !== "OK") process.exit(1);
}

main().catch((e) => {
  console.error("UI EVIDENCE FAILED:", e);
  process.exit(1);
});
