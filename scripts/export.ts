/**
 * Export CLI: .ppjs → PDF / per-page PNG / long PNG.
 *
 * Headless browser via playwright-core driving the LOCAL Edge install
 * (no browser download; requirement: reuse an existing Chromium). Linear
 * scaling only: viewport/@page sizes derive from the declared .ppjs size.
 * Evidence command for v0.2.0 acceptance ⑤:
 *
 *   npx tsx scripts/export.ts tests/fixtures/table-chart.ppjs tests/out/export
 */

import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { resolveSize } from "../src/model";
import { renderExportHtml } from "../src/export/staticSlide";

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  const input = process.argv[2] ?? resolve(here, "../tests/fixtures/table-chart.ppjs");
  const outDir = process.argv[3] ?? resolve(here, "../tests/out/export");
  const doc = parseCanon(readFileSync(input, "utf8"));

  const errors = validateDoc(doc).filter((i) => i.severity === "error");
  if (errors.length > 0) {
    console.error(`refusing to export: ${errors.length} validation errors (first: ${errors[0].path}: ${errors[0].message})`);
    process.exit(1);
  }
  void serializeCanon; // export never mutates the .ppjs — validate only

  const size = resolveSize(doc);
  mkdirSync(outDir, { recursive: true });
  const htmlPath = resolve(outDir, "export.html");
  writeFileSync(htmlPath, renderExportHtml(doc), "utf8");

  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    channel: "msedge", // local Edge — no browser download
    args: ["--force-color-profile=srgb", "--disable-lcd-text"],
  });
  const page = await browser.newPage({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 1,
  });
  await page.goto(`file:///${htmlPath.replace(/\\/g, "/")}`);
  await page.waitForTimeout(400); // fonts/images settle (settled frame)

  // 1) per-page PNG
  const pages = page.locator(".ppjs-page");
  const count = await pages.count();
  const pngPaths: string[] = [];
  for (let i = 0; i < count; i++) {
    const p = resolve(outDir, `page-${String(i + 1).padStart(2, "0")}.png`);
    await pages.nth(i).screenshot({ path: p });
    pngPaths.push(p);
  }
  console.log(`PNG: ${count} pages`);

  // 2) PDF — @page size matches the declared size exactly (same ratio)
  const pdfPath = resolve(outDir, "export.pdf");
  await page.pdf({
    path: pdfPath,
    width: `${size.width}px`,
    height: `${size.height}px`,
    printBackground: true,
    pageRanges: "",
  });

  // 3) long PNG — full-page screenshot of the vertical stack
  const longPath = resolve(outDir, "export-long.png");
  await page.screenshot({ path: longPath, fullPage: true });

  await browser.close();

  // report actual outputs
  for (const f of readdirSync(outDir)) {
    const st = (await import("node:fs")).statSync(resolve(outDir, f));
    console.log(`  ${f}: ${(st.size / 1024).toFixed(0)} KB`);
  }
  console.log(`EXPORT OK → ${outDir}`);
}

main().catch((e) => {
  console.error("EXPORT FAILED:", e);
  process.exit(1);
});
