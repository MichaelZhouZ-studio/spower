#!/usr/bin/env node
/**
 * SPower bench.mjs (v0.3.5) — 四项基准，纯 Node 入口，不引入新依赖
 *
 * 用法:
 *   node scripts/bench.mjs
 * 产物:
 *   docs/reports/bench.json   结构化结果 + 环境信息
 *   tests/out/bench/*         合成的 100 页 deck、改一处后的文件、导出 html/pdf
 *
 * 与六个通俗场景（docs/COVERAGE.md 区 4）的对应:
 *   - 基准 1 打开/解析        → 共同底座（A 系、B 系都依赖）
 *   - 基准 2 改一处并保存     → A1（改一个字只有一处改动）/ A3（只补那一个数字，不重生成）
 *   - 基准 3 导出 PDF         → B1（导出永远终态，没有半截动画）/ B3（不逐页播放、不逐帧截图）
 *   - 基准 4 seek 确定性      → B2（同一 t 两次结果一致）
 *
 * 说明:
 *   - 本脚本用 `node --import tsx` 复启动自身以便直接 import 仓库 TS 源码
 *     （tsx 已是 devDependency；没有新增依赖）。首次执行 `node scripts/bench.mjs` 会自动拉起来。
 *   - 基准 1 的浏览器侧「首屏可交互」通过编辑器自带「打开 .ppjs」入口载入合成 deck 实测，
 *     需本机 Edge（playwright-core channel msedge，零浏览器下载）。跑不起来就如实标
 *     status: "unsupported" 与原因，绝不填假数字。
 *   - 基准 4 的「像素」：引擎当前（v0.3.0）没有任意 seek(t) API，本脚本比对「同一 t 的帧值」
 *     逐字节一致性（帧 → inline style 是确定性纯函数），pixelCompared: false 并写明原因。
 */

import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import { performance } from "node:perf_hooks";

const __filename = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(__filename), "..");

// Re-launch with the tsx loader (existing devDependency) so TS sources import directly.
if (!process.env.__SPOWER_BENCH_TSX__) {
  const r = spawnSync(process.execPath, ["--import", "tsx", __filename, ...process.argv.slice(2)], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, __SPOWER_BENCH_TSX__: "1" },
  });
  process.exit(r.status ?? 1);
}

const { validateDoc } = await import("../src/validate.ts");
const { parseCanon, serializeCanon } = await import("../src/canon.ts");
const { resolveSize } = await import("../src/model.ts");
const { renderExportHtml } = await import("../src/export/staticSlide.ts");
const { diffDocs } = await import("../src/diff.ts");
const { PresentationEngine } = await import("../src/anim/engine.ts");
const { Animator } = await import("../src/anim/tween.ts");

const OUT_DIR = resolve(ROOT, "tests/out/bench");
const REPORT_PATH = resolve(ROOT, "docs/reports/bench.json");
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(dirname(REPORT_PATH), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

// ---------------------------------------------------------------------------
// Synthetic deck: 100 pages × 5 elements = ~500 elements, animated
// ---------------------------------------------------------------------------

function makeSynthDeck(pages = 100) {
  const slides = [];
  for (let i = 0; i < pages; i++) {
    const p = String(i).padStart(3, "0");
    const els = [
      { id: `${p}-title`, type: "text", x: 288, y: 280, w: 3264, h: 300, html: `第 ${i + 1} 页 标题 Title ${p}`, fontSize: 168, fontWeight: 700, color: "#F2F0EA" },
      { id: `${p}-sub`, type: "text", x: 288, y: 620, w: 3264, h: 200, html: `副标题 subtitle line for page ${i + 1}`, fontSize: 84, color: "#C9D1D9" },
      { id: `${p}-body`, type: "text", x: 288, y: 900, w: 1800, h: 600, html: `要点 1<br>要点 2<br>要点 3 — page ${i + 1}`, fontSize: 60, color: "#F2F0EA" },
      { id: `${p}-bar`, type: "shape", shape: "rect", x: 2400, y: 900, w: 900, h: 500, fill: "#FF9E8A", stroke: "#000000", strokeWidth: 0 },
      { id: `${p}-dot`, type: "shape", shape: "ellipse", x: 2500, y: 1550, w: 400, h: 400, fill: "#56B4B0", stroke: "#000000", strokeWidth: 0 },
    ];
    const steps = [
      { id: `${p}-st1`, order: 0, trigger: { type: "onClick" }, actions: [{ type: "fadeIn", effect: "fade", kind: "entrance", durationMs: 500, targetShapeIds: [`${p}-title`] }] },
      { id: `${p}-st2`, order: 1, trigger: { type: "afterPrevious" }, actions: [{ type: "fadeIn", effect: "zoomIn", kind: "entrance", durationMs: 400, targetShapeIds: [`${p}-bar`] }] },
    ];
    slides.push({ id: `p${p}`, name: `Page ${i + 1}`, background: "#101418", elements: els, steps });
  }
  return {
    format: "spower/slides",
    version: 1,
    docId: "b1e0c0de-0000-4000-8000-000000000003",
    title: "synth-100p bench",
    ratio: "16:9",
    size: { width: 3840, height: 2160 },
    theme: { accent: "#FF9E8A", background: "#101418", color: "#F2F0EA", fontFamily: "DengXian, SimSun, sans-serif" },
    slides,
  };
}

const synthDoc = makeSynthDeck(100);
const synthErrors = validateDoc(synthDoc).filter((i) => i.severity === "error");
if (synthErrors.length > 0) {
  console.error("synthetic deck has validation errors:", synthErrors[0]);
  process.exit(1);
}
const synthPath = resolve(OUT_DIR, "synth-100p.ppjs");
writeFileSync(synthPath, serializeCanon(synthDoc), "utf8");
const synthBytes = statSync(synthPath).size;

// ---------------------------------------------------------------------------
// Bench 1 · 打开 / 解析（共同底座）
// ---------------------------------------------------------------------------

function bench1Node() {
  const runs = [];
  let shape = null;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const text = readFileSync(synthPath, "utf8");
    const doc = parseCanon(text);
    const issues = validateDoc(doc);
    runs.push(performance.now() - t0);
    shape = {
      pages: doc.slides.length,
      elements: doc.slides.reduce((n, s) => n + s.elements.length, 0),
      errors: issues.filter((x) => x.severity === "error").length,
      warnings: issues.filter((x) => x.severity === "warning").length,
    };
  }
  return {
    status: "ok",
    metric: "node: read file -> JSON.parse -> normalize (parseCanon) + validateDoc, synchronous (single-threaded main-thread block proxy)",
    fileBytes: synthBytes,
    ...shape,
    medianMs: round(median(runs)),
    runsMs: runs.map((n) => round(n)),
    note: "网页面首屏可交互另在浏览器侧实测（browserFirstScreen）。对照口径：OOXML 需解 ZIP + 解析 2493 行级复杂度的部件树（Casual Slides pptx-import.ts）。",
  };
}

async function bench1Browser() {
  const port = 5199;
  const viteBin = resolve(ROOT, "node_modules/vite/bin/vite.js");
  const server = spawn(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 150; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {
        /* not up yet */
      }
      await sleep(200);
    }
    if (!ready) throw new Error("vite dev server did not become ready on 127.0.0.1:5199");

    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({ channel: "msedge" });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.innerText.includes("打开 .ppjs"), null, { timeout: 60000 });
    await page.waitForFunction(() => document.body.innerText.includes("就绪"), null, { timeout: 60000 });

    await page.evaluate(() => {
      window.__benchLongTasks = [];
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__benchLongTasks.push(e.duration);
        }).observe({ entryTypes: ["longtask"] });
      } catch {
        /* longtask not observable */
      }
    });

    const t0 = performance.now();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: "打开 .ppjs" }).click(),
    ]);
    await chooser.setFiles(synthPath);
    await page.waitForFunction(() => document.body.innerText.includes("已打开 synth-100p.ppjs"), null, { timeout: 180000 });
    const elapsed = performance.now() - t0;
    const longTasks = await page.evaluate(() => window.__benchLongTasks || []);
    const sum = longTasks.reduce((a, b) => a + b, 0);
    return {
      status: "ok",
      metric: "browser: click 打开 .ppjs -> file chosen -> status shows 已打开（编辑器完成载入）；longtask 合计 = 该窗口内主线程阻塞",
      interactiveAfterFileChosenMs: round(elapsed),
      longTaskCount: longTasks.length,
      longTasksSumMs: round(sum),
      longTasksMs: longTasks.map((n) => round(n)),
      browser: "msedge headless (playwright-core, channel msedge)",
    };
  } catch (e) {
    return {
      status: "unsupported",
      reason: String(e && e.message ? e.message : e).slice(0, 400),
      metric: "browser first-screen interactive unavailable in this environment",
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

// ---------------------------------------------------------------------------
// Bench 2 · 改一处并保存（A1 / A3）
// ---------------------------------------------------------------------------

function bench2EditSave() {
  const originalText = readFileSync(synthPath, "utf8");
  const origDoc = parseCanon(originalText);
  const outPath = resolve(OUT_DIR, "synth-100p-edited.ppjs");
  const runs = [];
  let outBytes = 0;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const doc = parseCanon(readFileSync(synthPath, "utf8"));
    // A1/A3：只改第 3 页副标题的字号（84 -> 86），不重生成整份
    doc.slides[2].elements[1].fontSize = 86;
    const text = serializeCanon(doc);
    outBytes = Buffer.byteLength(text, "utf8");
    writeFileSync(outPath, text, "utf8");
    runs.push(performance.now() - t0);
  }
  const editedDoc = parseCanon(readFileSync(outPath, "utf8"));
  const ops = diffDocs(origDoc, editedDoc).map((o) => ({
    op: o.op,
    path: o.path,
    before: o.before === undefined ? undefined : o.before,
    after: o.after === undefined ? undefined : o.after,
  }));
  return {
    status: "ok",
    metric: "node: read -> parseCanon -> set slides[2].elements[1].fontSize 84->86 -> serializeCanon -> write file",
    scenario: "A1 / A3",
    medianMs: round(median(runs)),
    runsMs: runs.map((n) => round(n)),
    writeBytes: outBytes,
    sourceFileBytes: synthBytes,
    changedPaths: ops.map((o) => o.path),
    diffOpCount: ops.length,
    diffOps: ops,
    outputs: { edited: "tests/out/bench/synth-100p-edited.ppjs" },
    note: "对照口径：OOXML 改一个字段要整包重序列化 ZIP（多个 XML 部件）；.ppjs 是明文单文件，写盘字节数就是文件大小。",
  };
}

// ---------------------------------------------------------------------------
// Bench 3 · 导出 PDF（B1 / B3）
// ---------------------------------------------------------------------------

async function bench3ExportPdf() {
  const doc = parseCanon(readFileSync(synthPath, "utf8"));
  const size = resolveSize(doc);
  const html = renderExportHtml(doc);
  const htmlPath = resolve(OUT_DIR, "export.html");
  writeFileSync(htmlPath, html, "utf8");
  const htmlBytes = statSync(htmlPath).size;
  const scriptTags = (html.match(/<script\b/gi) || []).length;
  const keyframes = (html.match(/@keyframes/gi) || []).length;
  const pdfPath = resolve(OUT_DIR, "export.pdf");

  let browser;
  try {
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({ channel: "msedge", args: ["--force-color-profile=srgb", "--disable-lcd-text"] });
    const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
    await page.goto(`file:///${htmlPath.replace(/\\/g, "/")}`);
    await page.waitForTimeout(400); // fonts/images settle (settled frame), NOT animation waiting
    const t0 = performance.now();
    await page.pdf({ path: pdfPath, width: `${size.width}px`, height: `${size.height}px`, printBackground: true });
    const pdfMs = performance.now() - t0;
    await browser.close();
    browser = undefined;
    return {
      status: "ok",
      metric: "node + local Edge: renderExportHtml(doc) static HTML -> page.pdf; measure ms + check animation scripts",
      scenario: "B1 / B3",
      pages: doc.slides.length,
      pdfMs: round(pdfMs),
      pdfBytes: statSync(pdfPath).size,
      exportHtmlBytes: htmlBytes,
      exportHtmlScriptTags: scriptTags,
      exportHtmlKeyframes: keyframes,
      animationTriggered: scriptTags > 0,
      waitedForAnimation: false,
      settleWaitMs: 400,
      basis: "导出用 src/export/staticSlide.ts 的 settled-frame 静态 HTML（无 <script>、无 @keyframes、不加载 src/anim 引擎）-> 结构性不可能触发动画播放或等待",
      outputs: { html: "tests/out/bench/export.html", pdf: "tests/out/bench/export.pdf" },
    };
  } catch (e) {
    if (browser) await browser.close().catch(() => {});
    return {
      status: "unsupported",
      reason: String(e && e.message ? e.message : e).slice(0, 400),
      exportHtmlScriptTags: scriptTags,
      exportHtmlKeyframes: keyframes,
    };
  }
}

// ---------------------------------------------------------------------------
// Bench 4 · seek 确定性（B2）
// ---------------------------------------------------------------------------

class MemoryPort {
  constructor() {
    this.painted = new Map();
    this.elements = new Map();
  }
  elementExists(id) {
    return this.elements.has(id);
  }
  getElementState(id) {
    return this.elements.get(id);
  }
  applyFrames(frames) {
    for (const { id, frame } of frames) this.painted.set(id, { ...frame });
  }
  restoreVisual(ids) {
    for (const id of ids) this.painted.set(id, null);
  }
}

class ManualDriver {
  constructor() {
    this.currentTime = 0;
    this.frames = [];
    this.timers = new Map();
    this.nextTimer = 1;
  }
  now() {
    return this.currentTime;
  }
  requestFrame(cb) {
    this.frames.push(cb);
    return this.frames.length;
  }
  cancelFrame(handle) {
    this.frames.splice(handle - 1, 1);
  }
  setTimeout(cb, ms) {
    const id = this.nextTimer++;
    this.timers.set(id, { at: this.currentTime + ms, cb });
    return id;
  }
  clearTimeout(handle) {
    this.timers.delete(handle);
  }
  async advance(ms) {
    const target = this.currentTime + ms;
    for (;;) {
      this.currentTime = Math.min(target, this.currentTime + 1);
      const due = [...this.timers.entries()].filter(([, t]) => t.at <= this.currentTime);
      for (const [id, t] of due) {
        this.timers.delete(id);
        t.cb();
      }
      await Promise.resolve();
      const pending = [...this.frames];
      this.frames = [];
      for (const cb of pending) cb(this.currentTime);
      await Promise.resolve();
      if (this.currentTime >= target) break;
    }
  }
}

function slideDataFrom(doc, index) {
  const s = doc.slides[index];
  const size = resolveSize(doc);
  const elements = new Map();
  for (const el of s.elements) {
    elements.set(el.id, {
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      rotation: el.rotation ?? 0,
      opacity: el.opacity ?? 1,
    });
  }
  return {
    id: s.id,
    width: size.width,
    height: size.height,
    steps: (s.steps ?? []).map((st) => ({
      id: st.id,
      order: st.order,
      trigger: { type: st.trigger?.type ?? "onClick" },
      actions: st.actions ?? [],
    })),
    elements,
  };
}

async function runAt(slideData, tMs, chunkMs) {
  const port = new MemoryPort();
  for (const [id, st] of slideData.elements) port.elements.set(id, st);
  const driver = new ManualDriver();
  const animator = new Animator(driver);
  const engine = new PresentationEngine(port, animator, {});
  engine.loadDeck([slideData]);
  await engine.startPresentation(0);
  const run = engine.next();
  if (chunkMs) {
    await driver.advance(chunkMs);
    await driver.advance(tMs - chunkMs);
  } else {
    await driver.advance(tMs);
  }
  const entries = [...port.painted.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([id, f]) => [id, f]);
  const json = JSON.stringify(entries);
  engine.endPresentation();
  try {
    await run;
  } catch {
    /* handle settles */
  }
  return { json, painted: Object.fromEntries(entries) };
}

async function bench4Seek() {
  try {
    const doc = parseCanon(readFileSync(resolve(ROOT, "tests/fixtures/anim-basic.ppjs"), "utf8"));
    const slideData = slideDataFrom(doc, 0);
    const tMs = 250;
    const a = await runAt(slideData, tMs);
    const b = await runAt(slideData, tMs);
    const c = await runAt(slideData, tMs, 100); // third run: arrive at the same t in two chunks
    const deterministic = a.json === b.json;
    const pathIndependent = a.json === c.json;
    const digest = createHash("sha256").update(a.json).digest("hex");
    const title = a.painted["title"];

    // v0.4.0: real seek(t) exists — compare seek frames with playback frames
    // at the same t, then pixel-compare in the browser.
    const seekA = seekAt(slideData, tMs);
    const seekB = seekAt(slideData, tMs);
    const seekMatchesPlayback = seekA.json === a.json;
    const seekDeterministic = seekA.json === seekB.json;
    const pixels = await bench4SeekPixels(tMs).catch((e) => ({
      status: "unsupported",
      reason: String(e && e.message ? e.message : e).slice(0, 400),
    }));
    return {
      status: "ok",
      metric: "frame-values (engine + MemoryPort + ManualDriver deterministic clock)" + (pixels.pixelCompared ? " + browser pixels" : ""),
      scenario: "B2",
      fixture: "tests/fixtures/anim-basic.ppjs",
      slideIndex: 0,
      atMs: tMs,
      deterministic,
      pathIndependent,
      seekDeterministic,
      seekMatchesPlayback,
      ...pixels,
      frameDigestSha256: digest,
      titleFrame: title,
    };
  } catch (e) {
    return { status: "unsupported", reason: String(e && e.message ? e.message : e).slice(0, 400) };
  }
}

/** seek(t) frame-values via the engine's public seek API (v0.4.0). */
function seekAt(slideData, tMs) {
  const port = new MemoryPort();
  for (const [id, st] of slideData.elements) port.elements.set(id, st);
  const engine = new PresentationEngine(port, new Animator(), {});
  engine.loadDeck([slideData]);
  engine.seek(0, tMs);
  const entries = [...port.painted.entries()].sort((x, y) => x[0].localeCompare(y[0]));
  const json = JSON.stringify(entries);
  return { json, painted: Object.fromEntries(entries) };
}

/**
 * Pixel comparison (v0.4.0): drive evidence-anim.html in real Edge, call
 * engine.seek(0, t) twice through __EVIDENCE_ANIM__.seekAt, screenshot the
 * slide surface after each seek, and compare the PNG bytes. A third seek at
 * a DIFFERENT t must differ (sanity: screenshots capture real state).
 */
async function bench4SeekPixels(tMs) {
  const port = 5201;
  const viteBin = resolve(ROOT, "node_modules/vite/bin/vite.js");
  const server = spawn(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 150; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/evidence-anim.html`);
        if (r.ok) { ready = true; break; }
      } catch { /* not up yet */ }
      await sleep(200);
    }
    if (!ready) throw new Error("vite dev server did not become ready on 127.0.0.1:5201");

    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({ channel: "msedge" });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("console", (msg) => { if (msg.type() === "error") console.log("[bench4 console]", msg.text().slice(0, 160)); });
    await page.goto(`http://127.0.0.1:${port}/evidence-anim.html`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__EVIDENCE_ANIM__ !== undefined, null, { timeout: 30000 });
    await page.evaluate(async () => { await window.__EVIDENCE_ANIM__.loadFixture(); });

    const surface = page.locator(".sk-world").first();
    await page.evaluate(async (t) => { await window.__EVIDENCE_ANIM__.seekAt(t); }, tMs);
    const shotA = await surface.screenshot({ path: resolve(ROOT, "tests/out/bench/seek-a.png") });
    await page.evaluate(async (t) => { await window.__EVIDENCE_ANIM__.seekAt(t); }, tMs);
    const shotB = await surface.screenshot({ path: resolve(ROOT, "tests/out/bench/seek-b.png") });
    await page.evaluate(async (t) => { await window.__EVIDENCE_ANIM__.seekAt(t); }, tMs + 200);
    const shotC = await surface.screenshot({ path: resolve(ROOT, "tests/out/bench/seek-c.png") });

    const pixelIdentical = Buffer.compare(shotA, shotB) === 0;
    const differentTDiffers = Buffer.compare(shotA, shotC) !== 0;
    return {
      pixelCompared: true,
      pixelIdentical,
      differentTDiffers,
      pixelMethod: `engine.seek(0, ${tMs}) twice in real Edge (evidence-anim page) -> .sk-world screenshot PNG byte-compare; t+200 sanity`,
      samplePoints: `full .sk-world surface (whole slide), t = ${tMs}ms and ${tMs + 200}ms`,
      screenshots: ["tests/out/bench/seek-a.png", "tests/out/bench/seek-b.png", "tests/out/bench/seek-c.png"],
    };
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

// ---------------------------------------------------------------------------
// Run all & write bench.json
// ---------------------------------------------------------------------------

const env = {
  node: process.version,
  platform: `${os.platform()} ${os.release()} (${os.arch()})`,
  cpu: os.cpus()?.[0]?.model ?? "unknown",
  cpuCount: os.cpus().length,
  date: new Date().toISOString(),
  playwright: "playwright-core channel msedge (local Edge, no browser download)",
};

const bench1 = { ...bench1Node(), browserFirstScreen: await bench1Browser() };
const bench2 = bench2EditSave();
const bench3 = await bench3ExportPdf();
const bench4 = await bench4Seek();

const result = {
  name: "spower bench (v0.3.5)",
  env,
  invoke: "node scripts/bench.mjs",
  scenarioMap: {
    bench1: "common base (both A and B rely on open/parse)",
    bench2: "A1 / A3 (edit one field -> one diff, no regeneration)",
    bench3: "B1 / B3 (export PDF always settled frame, no playback/screenshot loop)",
    bench4: "B2 (same t twice -> same result)",
  },
  bench1_openParse: bench1,
  bench2_editSave: bench2,
  bench3_exportPdf: bench3,
  bench4_seekDeterminism: bench4,
};

writeFileSync(REPORT_PATH, JSON.stringify(result, null, 2) + "\n", "utf8");
console.log(JSON.stringify(result, null, 2));
