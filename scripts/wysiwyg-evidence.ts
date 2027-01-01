/**
 * v0.5.5 Step 5 · ONE-SHOT WYSIWYG / direct-editing evidence driver.
 * Real Edge + real DOM + real .ppjs downloads; no repeated browser launches.
 *
 *   npx vite --host 127.0.0.1 --port 5174
 *   npx tsx scripts/wysiwyg-evidence.ts
 *
 * Writes tests/out/ui/evidence-wysiwyg.json (ignored by git).
 */
import { resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";

const BASE = process.env.SP_EVIDENCE_URL ?? "http://127.0.0.1:5174/";
const CANVAS_SEL = ".sk-world > .sk-slide .sk-element[data-element-id]";

async function main(): Promise<void> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, acceptDownloads: true });
  await context.addInitScript({ content: "window.__name = window.__name || function (f) { return f; };" });
  const page = await context.newPage();
  const errors: string[] = [];
  const failedUrls: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400) failedUrls.push(`${r.status()} ${r.url()}`); });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });

  const out: Record<string, unknown> = { errors, failedUrls };
  const savePpjs = async (): Promise<string> => {
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }),
      page.locator(".sp-qat-row button[title*='保存']").first().click(),
    ]);
    const p = await dl.path();
    return readFileSync(p!, "utf8");
  };

  await page.goto(BASE);
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  await page.waitForTimeout(250);

  /* ---------- ① new blank deck → real placeholder text elements -------- */
  await page.locator(".sp-qat-row button[title='新建 (Ctrl+N)']").click();
  await page.waitForTimeout(300);
  out.placeholders = await page.evaluate((sel) => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(sel));
    return {
      count: els.length,
      ids: els.map((e) => e.dataset.elementId),
      texts: els.map((e) => e.textContent?.trim() ?? ""),
      fontSizes: els.map((e) => getComputedStyle(e).fontSize),
      locked: els.map((e) => e.dataset.locked),
    };
  }, CANVAS_SEL);

  /* ---------- ② double-click placeholder → prompt clears + writes .ppjs -------- */
  const phBox = await page.locator(CANVAS_SEL).first().boundingBox();
  await page.mouse.dblclick(phBox!.x + 30, phBox!.y + phBox!.height / 2);
  await page.waitForTimeout(250);
  const editing = await page.evaluate(() => !!document.querySelector(".sk-text-input"));
  await page.keyboard.type("2027 战略复盘");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const editedText = await page.evaluate((sel) =>
    document.querySelector<HTMLElement>(sel)?.textContent?.trim() ?? "", CANVAS_SEL);
  const ppjsAfterEdit = await savePpjs();
  const docAfterEdit = parseCanon(ppjsAfterEdit);
  out.placeholderEdit = {
    editingEntered: editing,
    canvasText: editedText,
    ppjsText: ((docAfterEdit.slides[0].elements[0] as { html?: string }).html ?? ""),
    hasPromptLeft: ppjsAfterEdit.includes("单击此处添加标题"),
    canonicalValid: serializeCanon(docAfterEdit) === ppjsAfterEdit.trim(),
  };

  /* ---------- ③ selection box + 8 handles + rotation + drag single diff -------- */
  const beforeDragDoc = docAfterEdit;
  const beforeDragEl = beforeDragDoc.slides[0].elements[0] as Record<string, unknown>;
  const target = page.locator(CANVAS_SEL).first();
  const box = await target.boundingBox();
  await page.mouse.click(box!.x + 30, box!.y + box!.height / 2);
  await page.waitForTimeout(250);
  const handles = await page.evaluate(() => {
    const controls = Array.from(document.querySelectorAll<HTMLElement>(".moveable-control"));
    return {
      total: controls.length,
      directions: controls.filter((c) => c.classList.contains("moveable-direction")).length,
      rotation: controls.filter((c) => c.classList.contains("moveable-rotation-control")).length,
      circular: controls.every((c) => getComputedStyle(c).borderRadius === "50%"),
      borderColor: getComputedStyle(controls[0]).borderColor,
      lineCount: document.querySelectorAll(".moveable-line").length,
    };
  });
  const inspectorValues = () => page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLInputElement>(".sp-taskpane .sp-inspector-panel input[type=number]"))
      .map((i) => i.value));
  const inspectorBefore = await inspectorValues();
  await page.mouse.move(box!.x + 30, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 90, box!.y + box!.height / 2 + 45, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const inspectorAfter = await inspectorValues();
  const ppjsAfterDrag = await savePpjs();
  const afterDragDoc = parseCanon(ppjsAfterDrag);
  const geometryOps = diffDocs(beforeDragDoc, afterDragDoc)
    .map((o) => o.path).filter((p) => /\.(x|y|w|h)$/.test(p)).sort();
  out.directDrag = {
    handles,
    inspectorBefore,
    inspectorAfter,
    inspectorChanged: JSON.stringify(inspectorBefore) !== JSON.stringify(inspectorAfter),
    geometryOps,
    singleDiffOnly: geometryOps.length === 2 && geometryOps.every((p) => p.startsWith("slides[0].elements[0].")),
    fromX: beforeDragEl.x,
    toX: (afterDragDoc.slides[0].elements[0] as Record<string, unknown>).x,
  };

  /* ---------- ④ four-surface same source + settled frame unaffected by selection -------- */
  out.sameSource = await page.evaluate((sel) => {
    const canvas = document.querySelector<HTMLElement>(sel);
    const thumb = document.querySelector<HTMLElement>(".sk-thumb .sk-element[data-element-id]");
    return {
      canvasFont: canvas ? getComputedStyle(canvas).fontSize : null,
      thumbMounted: !!thumb,
      canvasText: canvas?.textContent?.trim() ?? "",
      thumbText: thumb?.textContent?.trim() ?? "",
      editorGlassFree: getComputedStyle(document.querySelector(".sk-workspace")!).backdropFilter === "none",
    };
  }, CANVAS_SEL);

  /* ---------- ⑤ Path B element selection -------- */
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 10000 }),
    page.locator(".sp-qat-row button[title*='打开']").first().click(),
  ]);
  await chooser.setFiles(resolve("tests/fixtures/table-chart.ppjs"));
  await page.waitForTimeout(400);
  // Navigate to slide 2 (s2 holds table/chart/media/svg)
  await page.locator(".sk-thumb-row").nth(1).locator(".sk-thumb").click();
  await page.waitForTimeout(300);
  const pathB = page.locator(`${CANVAS_SEL}[data-element-id="salesTable"]`);
  const pbBox = await pathB.boundingBox();
  await page.mouse.click(pbBox!.x + pbBox!.width / 2, pbBox!.y + pbBox!.height / 2);
  await page.waitForTimeout(300);
  out.pathB = await page.evaluate(() => ({
    selectedIds: Array.from(document.querySelectorAll(".sk-element.sk-selected")).map((n) => (n as HTMLElement).dataset.elementId),
    controlCount: document.querySelectorAll(".moveable-control").length,
    tableCellEditable: document.querySelectorAll(".ppjs-table [contenteditable='true']").length,
    columnResizeHandles: document.querySelectorAll(".ppjs-col-handle").length,
    inspector: document.querySelector(".sp-taskpane .sp-inspector-panel")?.textContent?.slice(0, 180) ?? "",
  }));

  const failures: string[] = [];
  if (out.placeholders.count !== 2) failures.push("placeholders!=2");
  if (!out.placeholderEdit.editingEntered || out.placeholderEdit.ppjsText !== "2027 战略复盘" || out.placeholderEdit.hasPromptLeft) failures.push("placeholderEdit");
  if (out.directDrag.handles.directions !== 8 || out.directDrag.handles.rotation !== 1 || !out.directDrag.handles.circular) failures.push("handles");
  if (!out.directDrag.inspectorChanged || !out.directDrag.singleDiffOnly) failures.push("directDrag");
  if (out.sameSource.canvasText !== out.sameSource.thumbText || !out.sameSource.editorGlassFree) failures.push("sameSource");
  if (out.pathB.controlCount !== 9 || !out.pathB.inspector.includes("扩展元素（table）") || out.pathB.tableCellEditable < 1 || out.pathB.columnResizeHandles < 1) failures.push("pathB");
  if (errors.length > 0) failures.push(`errors:${errors.length}`);
  if (failedUrls.length > 0) failures.push(`failedUrls:${failedUrls.length}`);
  out.failures = failures;
  out.WYSIWYG_EVIDENCE_OK = failures.length === 0;

  console.log(JSON.stringify(out, null, 2));
  writeFileSync("tests/out/ui/evidence-wysiwyg.json", JSON.stringify(out, null, 2));
  await browser.close();
  if (failures.length > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
