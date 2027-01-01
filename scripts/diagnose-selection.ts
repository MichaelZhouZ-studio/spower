/**
 * v0.5.5 Step 1 · read-only selection diagnosis (no runtime code touched).
 * Drives the real app once in local Edge to determine why selecting an element
 * does/does not show a bounding box + 8 handles + rotation handle.
 *
 *   npx vite --host 127.0.0.1 --port 5174
 *   npx tsx scripts/diagnose-selection.ts
 */
import { writeFileSync } from "node:fs";

const BASE = process.env.SP_DIAG_URL ?? "http://127.0.0.1:5174/";

async function main(): Promise<void> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 } });
  await context.addInitScript({ content: "window.__name = window.__name || function (f) { return f; };" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  await page.waitForTimeout(300);

  const SEL = ".sk-world > .sk-slide .sk-element[data-element-id]";
  const before = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    const world = document.querySelector<HTMLElement>(".sk-world");
    return {
      skElementCount: document.querySelectorAll(".sk-element").length,
      canvasElementCount: document.querySelectorAll(sel).length,
      firstElementId: el?.dataset.elementId,
      firstElementClass: el?.className,
      firstElementLocked: el?.dataset.locked,
      firstElementRect: el?.getBoundingClientRect().toJSON(),
      worldRect: world?.getBoundingClientRect().toJSON(),
      vendorToolbarHidden: !!document.querySelector(".slidekit .sk-header[hidden], .slidekit .sk-tools[hidden]"),
      moveableControlCountBefore: document.querySelectorAll(".moveable-control").length,
      moveableLineCountBefore: document.querySelectorAll(".moveable-line").length,
    };
  }, SEL);

  // Click the center of the MAIN CANVAS text element (real pointer, same as user)
  const box = await page.locator(SEL).first().boundingBox();
  if (box) {
    await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + Math.min(25, box.height / 2));
  }
  await page.waitForTimeout(400);

  const after = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    const controls = Array.from(document.querySelectorAll<HTMLElement>(".moveable-control"));
    const lines = Array.from(document.querySelectorAll<HTMLElement>(".moveable-line"));
    const boxEl = document.querySelector<HTMLElement>(".moveable-control-box");
    const rect = el?.getBoundingClientRect();
    const hit = rect ? document.elementFromPoint(rect.left + 20, rect.top + 20) : null;
    const firstCtrl = controls[0];
    return {
      skSelectedCount: document.querySelectorAll(".sk-element.sk-selected").length,
      selectedIds: Array.from(document.querySelectorAll<HTMLElement>(".sk-selected")).map((n) => n.dataset.elementId),
      moveableControlCount: controls.length,
      moveableLineCount: lines.length,
      controlClasses: controls.map((c) => c.className),
      controlBoxRect: boxEl?.getBoundingClientRect().toJSON(),
      controlBoxParent: boxEl?.parentElement?.className ?? null,
      firstControlStyle: firstCtrl ? {
        cssText: firstCtrl.style.cssText.slice(0, 300),
        borderRadius: getComputedStyle(firstCtrl).borderRadius,
        width: getComputedStyle(firstCtrl).width,
        height: getComputedStyle(firstCtrl).height,
        zIndex: getComputedStyle(firstCtrl).zIndex,
        display: getComputedStyle(firstCtrl).display,
        visibility: getComputedStyle(firstCtrl).visibility,
      } : null,
      hitAtElementCorner: hit ? { tag: hit.tagName, className: hit.className, dataset: { ...hit.dataset } } : null,
      workspaceOverflow: getComputedStyle(document.querySelector(".sk-workspace")!).overflow,
      slideOverflow: getComputedStyle(document.querySelector(".sk-slide")!).overflow,
      worldTransform: getComputedStyle(document.querySelector(".sk-world")!).transform,
      controlRects: controls.map((c) => ({
        dir: (c.className.match(/moveable-(?:nw|ne|sw|se|n|w|s|e|rotation-control)/) ?? ["?"])[0],
        rect: c.getBoundingClientRect().toJSON(),
      })),
      lineRects: lines.map((l) => ({
        cls: l.className,
        rect: l.getBoundingClientRect().toJSON(),
        border: getComputedStyle(l).border,
      })),
    };
  }, SEL);

  // Drag the selected element via the canvas (real pointer) and observe DOM + inspector
  const dragStart = { x: box!.x + 20, y: box!.y + 15 };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + 60, dragStart.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  const dragged = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    return {
      transform: el?.style.transform,
      inspectorText: document.querySelector(".sp-taskpane .sp-inspector-panel")?.textContent?.slice(0, 400) ?? null,
      inspectorNote: document.querySelector(".sp-taskpane .sp-inspector-note")?.textContent?.slice(0, 200) ?? null,
      undoDisabled: (document.querySelector(".sp-qat-row button[title*='撤销']") as HTMLButtonElement | null)?.disabled ?? null,
      controlRects: Array.from(document.querySelectorAll<HTMLElement>(".moveable-control")).slice(0, 2).map((c) => c.getBoundingClientRect().toJSON()),
    };
  }, SEL);

  const result = { before, after, dragged, errors };
  console.log(JSON.stringify(result, null, 2));
  writeFileSync("tests/out/ui/evidence-selection-diag.json", JSON.stringify(result, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
