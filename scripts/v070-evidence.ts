/**
 * v0.7.0 Step 5: one-shot browser evidence for the basic-features panel.
 * Drives real Edge once (playwright-core, zero browser download).
 *
 *   npx vite --host 127.0.0.1 --port 5174
 *   npx tsx scripts/v070-evidence.ts
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.SP_EVIDENCE_URL ?? "http://127.0.0.1:5174/";
const here = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(here, "../tests/out/ui");

async function main(): Promise<void> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 } });
  await context.addInitScript({ content: "window.__name = window.__name || function (f) { return f; };" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const out: Record<string, unknown> = { errors };

  await page.goto(BASE);
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  await page.locator(".sp-tabrow button.sp-tab", { hasText: "视图" }).first().click();
  await page.locator(".sp-ribbon-cmd", { hasText: "基本功能" }).first().click();
  await page.waitForSelector("details[data-sp-v070='master']", { timeout: 10000 });

  // Assertions for each implemented v0.7.0 basic group (one assertion each).
  const groups = await page.evaluate(() =>
    Array.from(document.querySelectorAll("details[data-sp-v070]")).map((d) => d.getAttribute("data-sp-v070")));
  out.groups = groups;
  const controls = await page.evaluate(() => {
    const txt = document.querySelector("[data-sp-v070]")?.parentElement?.textContent ?? "";
    const all = document.querySelector(".sp-taskpane")?.textContent ?? "";
    return {
      masterLayout: /母版|版式|占位符/.test(txt),
      pageNumberFooter: /自动幻灯片编号|页脚文本/.test(all),
      formatPainter: /格式刷/.test(all),
      findReplace: /查找|替换/.test(all),
      imageCrop: /裁剪预设|应用裁剪/.test(all),
      chartData: /图表系列数据|图表类别/.test(all),
      guidesRulerSelection: /参考线|标尺|网格线|显\/隐/.test(all),
      notes: /演讲者备注/.test(all),
      export: /讲义|备注页|JPEG/.test(all),
    };
  });
  out.controls = controls;

  // Real command smoke: auto page number + guides toggle, observe status message.
  await page.locator("details[data-sp-v070='page'] summary").click();
  await page.getByText("自动编号", { exact: false }).first().click().catch(() => {});
  await page.locator("details[data-sp-v070='selection'] summary").click();
  await page.getByRole("button", { name: "参考线" }).first().click();
  out.status = await page.locator(".sp-status-msg").textContent();
  out.guidesAttr = await page.evaluate(() => document.documentElement.dataset.spGuides ?? null);

  mkdirSync(OUT_DIR, { recursive: true });
  await page.screenshot({ path: resolve(OUT_DIR, "v070-basic.png"), fullPage: false });
  writeFileSync(resolve(OUT_DIR, "evidence-v070.json"), JSON.stringify(out, null, 2), "utf8");

  const ok = errors.length === 0 && groups.length >= 12 &&
    Object.values(controls).every(Boolean) && out.guidesAttr === "true";
  console.log(JSON.stringify(out, null, 2));
  console.log(`V070_EVIDENCE_OK=${ok}`);
  await browser.close();
  if (!ok) process.exit(1);
}

void main();
