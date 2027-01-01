/**
 * One-shot browser evidence for v0.6.0 .ppjs.html distribution (real Edge, zero network).
 *   npx vite build --config vite.single.config.ts
 *   npx tsx src/ppjshtml/pack.ts pack tests/fixtures/anim-nested.ppjs tests/out/anim-nested.ppjs.html
 *   npx tsx scripts/dist-evidence.ts
 *
 * Writes tests/out/ui/evidence-dist.json + dist-single-open.png.
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { parseCanon, serializeCanon } from "../src/canon";
import { readEmbeddedJson, OPEN_TAG } from "../src/ppjshtml/contract";
import { unpackDocument } from "../src/ppjshtml/pack";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../tests/out/ui");
const PACKED = resolve(here, "../tests/out/anim-nested.ppjs.html");
const SOURCE = resolve(here, "../tests/fixtures/anim-nested.ppjs");

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  try { await run(browser); } finally { await browser.close(); }
}

async function run(browser: import("playwright-core").Browser): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, acceptDownloads: true });
  // Hard offline guarantee: only file:// loads are allowed.
  await context.route("**/*", (route) => {
    if (route.request().url().startsWith("file://")) return route.continue();
    return route.abort();
  });
  await context.addInitScript({ content: "window.__name = window.__name || function (f) { return f; };" });
  const page = await context.newPage();
  const errors: string[] = [];
  const failedUrls: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("requestfailed", (r) => failedUrls.push(`${r.url()} ${r.failure()?.errorText ?? ""}`));

  const out: Record<string, unknown> = { errors, failedUrls };
  console.log("STEP goto", pathToFileURL(PACKED).href); await page.goto(pathToFileURL(PACKED).href, { waitUntil: "domcontentloaded", timeout: 30000 }); console.log("STEP goto done");
  await page.waitForSelector(".sk-world", { timeout: 20000 }); console.log("STEP sk-world");
  await page.waitForSelector(".sp-topbar .sp-qat-row", { timeout: 15000 });
  await page.waitForTimeout(300);

  const srcCanon = serializeCanon(parseCanon(await import("node:fs").then((fs) => fs.readFileSync(SOURCE, "utf8"))));
  out.boot = await page.evaluate(() => {
    const node = document.getElementById("spower-doc");
    const status = document.querySelector(".sp-statusbar")?.textContent ?? "";
    return {
      hasDataBlock: !!node,
      blockHasRawLt: (node?.textContent ?? "").includes("<"),
      themeAttrs: document.documentElement.getAttribute("data-sp-skin") + "/" +
        document.documentElement.getAttribute("data-sp-mode"),
      slideCount: document.querySelectorAll(".sk-thumbnail, .sk-slide-thumb").length,
      skElements: document.querySelectorAll(".sk-world [data-element-id]").length,
      status: status.slice(0, 120),
    };
  });
  out.embeddedCanonMatchesSource = serializeCanon(parseCanon(await page.evaluate(() =>
    document.getElementById("spower-doc")?.textContent ?? "{}"))) === srcCanon;

  // Editability: Ctrl+M → one Ctrl+Z → one Ctrl+Y (single-step transaction in distribution shell)
  const beforeSlides = await page.evaluate(() => document.querySelectorAll(".sk-world [data-element-id]").length);
  await page.keyboard.press("Control+m");
  await page.waitForTimeout(250);
  const afterNew = await page.evaluate(() => document.querySelectorAll(".sk-world [data-element-id]").length);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(250);
  const afterUndo = await page.evaluate(() => document.querySelectorAll(".sk-world [data-element-id]").length);
  await page.keyboard.press("Control+y");
  await page.waitForTimeout(250);
  const afterRedo = await page.evaluate(() => document.querySelectorAll(".sk-world [data-element-id]").length);
  out.singleStepUndo = { beforeSlides, afterNew, afterUndo, afterRedo,
    ok: afterNew !== beforeSlides && afterUndo === beforeSlides && afterRedo === afterNew };

  // Theme switch must stay localStorage-only, never mutate the data block
  const blockBeforeTheme = await page.evaluate(() => document.getElementById("spower-doc")?.textContent ?? "");
  await page.locator("button", { hasText: "外观" }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  const blockAfterTheme = await page.evaluate(() => document.getElementById("spower-doc")?.textContent ?? "");
  out.themeNeverInDoc = blockBeforeTheme === blockAfterTheme;

  // Presentation mode
  console.log("STEP undo/theme done"); await page.keyboard.press("F5");
  await page.waitForTimeout(300);
  out.present = await page.evaluate(() => !!document.querySelector(".sk-presentation, .sp-present"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  console.log("STEP present done"); await page.screenshot({ path: resolve(OUT, "dist-single-open.png"), fullPage: false }); console.log("STEP screenshot done");

  // Save (Ctrl+S) in an offline file:// shell → download a fresh .ppjs.html
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }).catch(() => null),
    page.keyboard.press("Control+s"),
  ]);
  if (download) {
    const saved = resolve(OUT, "dist-saved.ppjs.html");
    await download.saveAs(saved);
    const fs = await import("node:fs");
    const savedHtml = fs.readFileSync(saved, "utf8");
    const savedBlock = readEmbeddedJson(savedHtml);
    const shellBefore = (await fs.promises.readFile(PACKED, "utf8")).split(OPEN_TAG)[0];
    const shellAfter = savedHtml.split(OPEN_TAG)[0];
    out.save = {
      downloaded: true,
      shellPrefixIdentical: shellBefore === shellAfter,
      blockEscaped: !savedBlock.includes("<"),
      unpackValid: !!parseCanon(unpackDocument(savedHtml)),
    };
  } else {
    out.save = { downloaded: false };
  }

  out.DIST_EVIDENCE_OK = out.boot.hasDataBlock && out.boot.blockHasRawLt === false &&
    out.embeddedCanonMatchesSource === true && out.singleStepUndo.ok === true &&
    out.themeNeverInDoc === true && out.present === true &&
    out.save.shellPrefixIdentical === true && out.save.blockEscaped === true &&
    out.save.unpackValid === true && errors.length === 0 && failedUrls.length === 0;
  writeFileSync(resolve(OUT, "evidence-dist.json"), JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify(out, null, 2));
  if (!out.DIST_EVIDENCE_OK) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
