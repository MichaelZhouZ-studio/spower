/**
 * One-shot animation evidence driver (v0.3.0): drives the evidence-anim page
 * through 加载 → 单步预览 → 调时长 → 保存 → 重开 → 演示推进, collects
 * structured assertions + screenshots. NOT runtime code.
 *
 *   npx vite --host 127.0.0.1 --port 5174 &   (bare start, no pipe)
 *   npx tsx scripts/anim-evidence.ts
 */

import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1050 } });
  page.on("pageerror", (err) => console.log("[pageerror]", err.message));
  page.on("console", (msg) => { if (msg.type() === "error") console.log("[console]", msg.text().slice(0, 200)); });
  await page.goto("http://127.0.0.1:5174/evidence-anim.html");
  await page.waitForFunction(() => (window as unknown as { __EVIDENCE_ANIM__?: unknown }).__EVIDENCE_ANIM__ !== undefined, undefined, { timeout: 20000 });

  const ev = await page.evaluate(async () => {
    const api = (window as unknown as { __EVIDENCE_ANIM__: {
      loadFixture(): Promise<Record<string, unknown>>;
      previewStep(): Promise<Record<string, unknown>>;
      dragTiming(): Promise<Record<string, unknown>>;
      saveReopen(): Promise<Record<string, unknown>>;
      presentRun(): Promise<Record<string, unknown>>;
      seekAt(tMs: number): Promise<Record<string, unknown>>;
      nestedTokenSeek(): Promise<Record<string, unknown>>;
    } }).__EVIDENCE_ANIM__;
    const out: Record<string, unknown> = {};
    out.loadFixture = await api.loadFixture();
    out.previewStep = await api.previewStep();
    out.dragTiming = await api.dragTiming();
    out.saveReopen = await api.saveReopen();
    out.presentRun = await api.presentRun();
    out.seek250 = await api.seekAt(250);
    out.seek250again = await api.seekAt(250);
    out.nestedTokenSeek = await api.nestedTokenSeek();
    return out;
  });
  console.log(JSON.stringify(ev, null, 2));

  const outDir = resolve(here, "../tests/out/ui");
  mkdirSync(outDir, { recursive: true });
  const shot = resolve(outDir, "anim-evidence.png");
  await page.screenshot({ path: shot, fullPage: false });
  writeFileSync(resolve(outDir, "evidence-anim.json"), JSON.stringify(ev, null, 2), "utf8");
  console.log(`screenshot: ${shot}`);
  await browser.close();

  const pr = ev.presentRun as Record<string, unknown>;
  const ok = pr.firstFrameHidden === true && pr.endOpacityA === 1 && (pr.stepsCompleted as number) >= 1;
  const nt = ev.nestedTokenSeek as Record<string, unknown>;
  const seekA = ev.seek250 as Record<string, unknown>;
  const seekB = ev.seek250again as Record<string, unknown>;
  const okAll = ok && nt.paneShowsGroups === true && nt.seekDeterministic === true && nt.tokenBefore === 300 && nt.tokenAfter === 150 && seekA.digest === seekB.digest;
  if (!okAll) {
    console.error("evidence detail:", { ok, paneShowsGroups: nt.paneShowsGroups, seekDeterministic: nt.seekDeterministic, token: `${nt.tokenBefore}->${nt.tokenAfter}`, seekEqual: seekA.digest === seekB.digest });
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("ANIM EVIDENCE FAILED:", e);
  process.exit(1);
});
