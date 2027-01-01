/**
 * One-shot PowerPoint-style layout evidence driver (v0.5.0-patch).
 * Drives the real app once in local Edge (playwright-core, zero download):
 * host chrome assertions → six discoverability entry checks → disabled/NYI
 * check → glass boundary → 4 theme-state screenshots. NOT runtime code.
 *
 *   npx vite --host 127.0.0.1 --port 5174   (bare start, no pipe)
 *   npx tsx scripts/layout-evidence.ts
 *
 * Writes: tests/out/ui/evidence-layout.json + layout-{light,dark}-{orange,glass}.png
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
  const failedUrls: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("response", (r) => { if (r.status() >= 400) failedUrls.push(`${r.status()} ${r.url()}`); });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });

  const out: Record<string, unknown> = { errors, failedUrls };
  const clickTab = async (label: string) => {
    await page.locator(".sp-tabrow button.sp-tab", { hasText: label }).first().click();
  };
  const clickCmd = async (label: string) => {
    await page.locator(".sp-ribbon-cmd", { hasText: label }).first().click();
  };

  /* ---------- 1. load + host chrome skeleton ----------------------------- */
  await page.goto(BASE);
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  await page.waitForSelector(".sp-topbar .sp-qat-row", { timeout: 15000 });
  await page.waitForTimeout(250);
  out.skeleton = await page.evaluate(() => ({
    qat: !!document.querySelector(".sp-qat-row"),
    tabRow: document.querySelectorAll(".sp-tabrow .sp-tab").length,
    ribbonGroups: document.querySelectorAll(".sp-ribbon-group").length,
    thumbnails: !!document.querySelector(".sp-editor .sk-thumbnails"),
    workspace: !!document.querySelector(".sp-editor .sk-workspace"),
    vendorHeaderHidden: !!document.querySelector(".slidekit .sk-header[hidden]"),
    taskPane: !!document.querySelector(".sp-taskpane"),
    taskTabs: document.querySelectorAll(".sp-taskpane-tabs button").length,
    statusbar: !!document.querySelector(".sp-statusbar"),
    statusZoomSlider: !!document.querySelector(".sp-statusbar .sp-status-zoom input[type=range]"),
    version: document.querySelector(".sp-version")?.textContent ?? null,
    themeAnchorNearVersion: !!document.querySelector(".sp-version + * .sp-theme-anchor, .sp-version ~ .sp-theme-anchor"),
    disabledNyI: Array.from(document.querySelectorAll("button[disabled]")).filter((b) => (b.title ?? "").includes("尚未实现")).length,
  }));

  /* ---------- 2. six discoverability entries ----------------------------- */
  const six: Record<string, boolean> = {};

  // ① 改字体 → 开始 / 字体与颜色 → 属性页签
  await clickTab("开始");
  await clickCmd("字体与颜色");
  six.changeFont = await page.evaluate(() =>
    document.querySelector(".sp-taskpane-tabs button[aria-selected='true']")?.textContent?.trim() === "属性" &&
    !!document.querySelector(".sp-taskpane .sp-inspector-panel, .sp-taskpane .sp-inspector-note"));

  // ② 加一页 → 开始 / 新建页面 → thumbnail count +1
  const beforeSlides = await page.locator(".sk-thumb-row").count();
  await clickCmd("新建页面");
  await page.waitForTimeout(250);
  const afterSlides = await page.locator(".sk-thumb-row").count();
  six.addSlide = afterSlides === beforeSlides + 1;
  out.slideCount = { before: beforeSlides, after: afterSlides };

  // ③ 加动画 → 动画选项卡 / 动画窗格 → 动画页签可见
  await clickTab("动画");
  await clickCmd("动画窗格");
  six.addAnimation = await page.evaluate(() =>
    document.querySelector(".sp-taskpane-tabs button[aria-selected='true']")?.textContent?.trim() === "动画" &&
    !!document.querySelector(".sp-taskpane .sp-pane"));

  // ④ 导出 PDF → 文件 / Backstage / 导出
  await clickTab("文件");
  await page.locator(".sp-backstage-nav button", { hasText: "导出" }).first().click();
  six.exportPdf = await page.evaluate(() =>
    (document.querySelector("#sp-export-cmd")?.textContent ?? "").includes("scripts/export.ts") &&
    !!Array.from(document.querySelectorAll(".sp-backstage button")).find((b) => b.textContent?.includes("复制命令")));

  // ⑤ 检查更新 → 文件 / 关于与更新（桌面壳 UpdateBadge 位于版本号旁）
  await page.locator(".sp-backstage-nav button", { hasText: "关于与更新" }).first().click();
  six.checkUpdate = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".sp-backstage-nav button")).some((b) => b.textContent?.includes("关于与更新")) &&
    (document.querySelector(".sp-backstage-body")?.textContent ?? "").includes("SPower v"));
  out.webUpdateBadgeAbsent = (await page.locator(".sp-update-badge").count()) === 0; // desktop-only in Web preview
  await page.locator(".sp-backstage-back").click();

  // ⑥ 切主题 → 标题栏「外观」→ ThemePanel 弹出
  await page.locator(".sp-theme-btn").click();
  six.switchTheme = await page.locator(".sp-theme-popover").isVisible();
  await page.keyboard.press("Escape");

  out.sixEntries = six;

  /* ---------- 3. glass boundary & right-click menu ----------------------- */
  // NYI disabled states live on tabs with unimplemented features (插入 / 设计)
  await clickTab("插入");
  out.disabledNyIOnInsert = await page.locator(".sp-ribbon-cmd[disabled][title*='尚未实现']").count();

  out.glass = await page.evaluate(() => {
    const host = document.querySelector(".sp-editor") as HTMLElement | null;
    const ws = document.querySelector(".sk-workspace") as HTMLElement | null;
    const topbar = document.querySelector(".sp-topbar") as HTMLElement | null;
    let maxDepth = 0;
    for (const el of Array.from(document.querySelectorAll(".sp-glass"))) {
      let p = el.parentElement;
      let d = 1;
      while (p) { if (p.classList.contains("sp-glass")) d++; p = p.parentElement; }
      maxDepth = Math.max(maxDepth, d);
    }
    return {
      topbarBlur: topbar ? getComputedStyle(topbar).backdropFilter : null,
      editorBlur: host ? getComputedStyle(host).backdropFilter : null,
      workspaceBlur: ws ? getComputedStyle(ws).backdropFilter : null,
      maxNestingDepth: maxDepth,
    };
  });
  await page.locator(".sp-editor").click({ button: "right", position: { x: 400, y: 300 } });
  out.contextMenu = await page.evaluate(() => ({
    visible: !!document.querySelector(".sp-context-menu"),
    items: document.querySelectorAll(".sp-context-menu button").length,
  }));
  await page.keyboard.press("Escape");

  /* ---------- 4. four theme-state screenshots (one browser session) ------ */
  mkdirSync(OUT_DIR, { recursive: true });
  const combos: Array<{ skin: "orange" | "glass"; mode: "light" | "dark" }> = [
    { skin: "orange", mode: "light" },
    { skin: "orange", mode: "dark" },
    { skin: "glass", mode: "light" },
    { skin: "glass", mode: "dark" },
  ];
  out.screenshots = [];
  for (const c of combos) {
    await page.evaluate((v) => {
      localStorage.setItem("spower.theme.v1", JSON.stringify({
        skin: v.skin, mode: v.mode, timeStart: "20:00", timeEnd: "07:00", solidPanels: false,
      }));
    }, c);
    await page.reload();
    await page.waitForSelector(".sp-topbar .sp-qat-row", { timeout: 15000 });
    await page.waitForTimeout(260);
    const name = `layout-${c.mode}-${c.skin}.png`;
    await page.screenshot({ path: resolve(OUT_DIR, name), fullPage: false });
    (out.screenshots as string[]).push(`tests/out/ui/${name}`);
    if (c.skin === "glass") {
      const blur = await page.evaluate(() => {
        const el = document.querySelector(".sp-topbar");
        return el ? getComputedStyle(el).backdropFilter : "none";
      });
      out.glassTopbarBlur = blur;
      if (!/blur\(22px\)/.test(blur)) failures.push("glass topbar blur missing");
    }
  }

  const failures: string[] = [];
  for (const [k, v] of Object.entries(six)) if (!v) failures.push(`entry:${k}`);
  const skel = out.skeleton as Record<string, unknown>;
  if (skel.tabRow !== 9) failures.push("tabRow != 9");
  if (!skel.thumbnails || !skel.workspace || !skel.vendorHeaderHidden) failures.push("slidekit skeleton mismatch");
  if (!skel.statusZoomSlider) failures.push("status zoom slider missing");
  if ((out.glass as { maxNestingDepth: number }).maxNestingDepth > 2) failures.push("glass depth > 2");
  if ((out.glass as { editorBlur: string }).editorBlur !== "none") failures.push("editor host must be solid");
  if ((out.glass as { workspaceBlur: string }).workspaceBlur !== "none") failures.push("workspace must be solid");
  if (!out.contextMenu || !(out.contextMenu as { visible: boolean }).visible) failures.push("context menu missing");
  if ((out.disabledNyIOnInsert as number) < 3) failures.push("NYI disabled buttons missing");
  if (errors.length > 0) failures.push(`page errors: ${errors.length}`);
  if (failedUrls.length > 0) failures.push(`http >=400: ${failedUrls.join(", ")}`);
  out.failures = failures;
  out.LAYOUT_EVIDENCE_OK = failures.length === 0;

  writeFileSync(resolve(OUT_DIR, "evidence-layout.json"), JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
  if (failures.length > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
