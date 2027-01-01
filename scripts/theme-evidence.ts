/**
 * One-shot theme evidence driver (v0.3.6): drives the real app in Edge
 * (playwright-core channel msedge, zero browser downloads) through
 * first-frame guard → settings panel → 2×4 combos → reload persistence →
 * glass computed styles & fallbacks → contrast token readback →
 * system-scheme live watch → clock-driven cross-midnight time branch,
 * collects structured assertions + four screenshots. NOT runtime code.
 *
 *   npx vite --host 127.0.0.1 --port 5174   (bare start, no pipe)
 *   npx tsx scripts/theme-evidence.ts
 *
 * Writes: tests/out/ui/evidence-theme.json + theme-{light,dark}-{orange,glass}.png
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
  // tsx/esbuild keepNames injects __name() into evaluated functions → shim it in-page
  await context.addInitScript({ content: "window.__name = window.__name || function (f) { return f; };" });
  const page = await context.newPage();
  page.on("pageerror", (err) => console.log("[pageerror]", err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log("[console]", msg.text().slice(0, 200));
  });

  const shot = async (name: string) => {
    mkdirSync(OUT_DIR, { recursive: true });
    await page.waitForTimeout(250); // let the switched theme settle before capture
    await page.screenshot({ path: resolve(OUT_DIR, name), fullPage: false });
    return `tests/out/ui/${name}`;
  };

  const readHead = () =>
    page.evaluate(() => {
      const w = window as unknown as { __SP_HEAD_THEME__?: { skin: string; mode: string; pref: string } };
      return {
        head: w.__SP_HEAD_THEME__ ?? null,
        skin: document.documentElement.getAttribute("data-sp-skin"),
        mode: document.documentElement.getAttribute("data-sp-mode"),
        solid: document.documentElement.getAttribute("data-sp-solid"),
      };
    });

  const out: Record<string, unknown> = {};

  /* ---------- 1. first load without storage: head script → light/orange --- */
  await page.goto(BASE);
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  await page.waitForSelector(".sp-app", { timeout: 15000 });
  const firstLoad = await readHead();
  out.firstLoadNoStorage = firstLoad;
  // engine probe (DOM identity must survive every theme switch)
  await page.evaluate(() => {
    const w = window as unknown as { __spProbe?: Record<string, unknown> };
    w.__spProbe = {
      world: document.querySelector(".sk-world"),
      editor: document.querySelector(".sp-editor"),
      slide: document.querySelector(".sk-slide"),
      slides: document.querySelectorAll(".sk-slide").length,
    };
  });

  /* ---------- 2. UI entry: open panel from top bar near version ---------- */
  const themeBtn = page.getByRole("button", { name: "外观设置" });
  await themeBtn.click();
  const dialog = page.getByRole("dialog", { name: "外观设置" });
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  const uiEntry = {
    dialogVisible: true,
    skinRadios: await dialog.getByRole("radio").evaluateAll((els) =>
      els.filter((e) => (e as HTMLInputElement).name === "sp-theme-skin").length,
    ),
    modeRadios: await dialog.getByRole("radio").evaluateAll((els) =>
      els.filter((e) => (e as HTMLInputElement).name === "sp-theme-mode").length,
    ),
    timeInputs: await dialog.locator('input[type="time"]').count(),
    solidCheckbox: await dialog.getByRole("checkbox").count(),
    stateText: (await dialog.locator(".sp-theme-state").innerText()).replace(/\s+/g, " ").trim(),
    hasSaveButton: await dialog.getByRole("button", { name: /保存|确定|应用/ }).count(),
  };
  out.uiEntry = uiEntry;

  /* ---------- 3. 2 skins × 4 modes: every combo switches + persists ------- */
  const skins: Array<[string, string]> = [
    ["orange", "PowerPoint 橙"],
    ["glass", "液态玻璃"],
  ];
  const modes: Array<[string, string]> = [
    ["light", "浅色"],
    ["dark", "深色"],
    ["system", "跟随系统"],
    ["time", "跟随时间"],
  ];
  const combos: Array<Record<string, unknown>> = [];
  for (const [skin, skinLabel] of skins) {
    await dialog.getByRole("radio", { name: skinLabel, exact: true }).check();
    for (const [mode, modeLabel] of modes) {
      await dialog.getByRole("radio", { name: modeLabel, exact: true }).check();
      const attrs = await readHead();
      const stored = await page.evaluate(() => {
        try {
          return JSON.parse(localStorage.getItem("spower.theme.v1") ?? "null");
        } catch {
          return null;
        }
      });
      combos.push({ skin, mode, dataSkin: attrs.skin, dataMode: attrs.mode, stored });
    }
  }
  out.combos = combos;

  /* ---------- 4. system mode: matchMedia live response ------------------- */
  await dialog.getByRole("radio", { name: "PowerPoint 橙", exact: true }).check();
  await dialog.getByRole("radio", { name: "跟随系统", exact: true }).check();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.getAttribute("data-sp-mode") === "dark", undefined, { timeout: 3000 });
  const sysDark = await readHead();
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.getAttribute("data-sp-mode") === "light", undefined, { timeout: 3000 });
  const sysLight = await readHead();
  await page.emulateMedia({ colorScheme: null });
  out.systemLive = { whenOsDark: sysDark.mode, whenOsLight: sysLight.mode };

  /* ---------- 5. screenshots: light/dark × orange/glass ------------------ */
  const shots: string[] = [];
  await dialog.getByRole("radio", { name: "浅色", exact: true }).check();
  shots.push(await shot("theme-light-orange.png"));
  await dialog.getByRole("radio", { name: "深色", exact: true }).check();
  shots.push(await shot("theme-dark-orange.png"));
  await dialog.getByRole("radio", { name: "液态玻璃", exact: true }).check();
  shots.push(await shot("theme-dark-glass.png"));
  await dialog.getByRole("radio", { name: "浅色", exact: true }).check();
  shots.push(await shot("theme-light-glass.png"));
  out.screenshots = shots;

  /* ---------- 6. glass computed styles + scope boundary ------------------ */
  // select a slide element so the inspector switches from note to panel
  const firstEl = page.locator(".sk-world .sk-slide [data-element-id]").first();
  if ((await firstEl.count()) > 0) await firstEl.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(400);

  const csOf = (sel: string) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const cs = getComputedStyle(el as Element);
      return {
        backdropFilter: (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).backdropFilter || "",
        backgroundColor: cs.backgroundColor,
        backgroundImage: cs.backgroundImage.slice(0, 160),
        borderRadius: cs.borderRadius,
        boxShadow: cs.boxShadow.slice(0, 160),
      };
    }, sel);

  // glass skin + light mode currently active
  const glassOn = {
    topbar: await csOf(".sp-topbar"),
    editorHost: await csOf(".sp-editor"),
    workspace: await csOf(".sk-workspace"),
    animationPane: await csOf(".sp-pane"),
    inspectorPanel: await csOf(".sp-inspector-panel"),
    glassNodes: await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll(".sp-glass"));
      let maxDepth = 0;
      for (const g of els) {
        let depth = 1;
        let p = g.parentElement;
        while (p) {
          if (p.classList.contains("sp-glass")) depth++;
          p = p.parentElement;
        }
        maxDepth = Math.max(maxDepth, depth);
      }
      return { count: els.length, maxNestingDepth: maxDepth, classes: els.map((e) => e.className) };
    }),
  };
  out.glassOn = glassOn;

  /* ---------- 7. solid toggle + OS fallbacks ----------------------------- */
  // clicking the canvas element above dismissed the popover (outside click) → reopen it
  await page.getByRole("button", { name: "外观设置" }).click();
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  const backdropOfTopbar = () => page.evaluate(() => getComputedStyle(document.querySelector(".sp-topbar") as Element).backdropFilter);
  const solidBox = dialog.getByRole("checkbox");
  await solidBox.check();
  const solidOnBackdrop = await backdropOfTopbar();
  await solidBox.uncheck();
  const solidOffBackdrop = await backdropOfTopbar();
  out.solidToggle = { onBackdrop: solidOnBackdrop, offBackdrop: solidOffBackdrop };

  // prefers-reduced-transparency via CDP Emulation.setEmulatedMedia
  let reducedTransparency: Record<string, unknown>;
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });
    const rt = await backdropOfTopbar();
    const rtMatched = await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches);
    await cdp.send("Emulation.setEmulatedMedia", { features: [] });
    reducedTransparency = { emulated: true, mediaMatched: rtMatched, backdrop: rt, restoredBackdrop: await backdropOfTopbar() };
  } catch (e) {
    reducedTransparency = { emulated: false, error: String((e as Error).message).slice(0, 160) };
  }
  out.reducedTransparency = reducedTransparency;

  // forced colors via Playwright emulateMedia
  let forcedColors: Record<string, unknown>;
  try {
    await page.emulateMedia({ forcedColors: "active" });
    const fc = await backdropOfTopbar();
    const fcMatched = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    await page.emulateMedia({ forcedColors: "none" });
    forcedColors = { emulated: true, mediaMatched: fcMatched, backdrop: fc, restoredBackdrop: await backdropOfTopbar() };
  } catch (e) {
    forcedColors = { emulated: false, error: String((e as Error).message).slice(0, 160) };
  }
  out.forcedColors = forcedColors;

  // low power fallback (same attribute the store's battery watcher sets)
  const lowPowerBackdrop = await page.evaluate(() => {
    document.documentElement.setAttribute("data-sp-lowpower", "1");
    const b = getComputedStyle(document.querySelector(".sp-topbar") as Element).backdropFilter;
    document.documentElement.removeAttribute("data-sp-lowpower");
    return b;
  });
  out.lowPower = { backdrop: lowPowerBackdrop, restoredBackdrop: await backdropOfTopbar() };

  /* ---------- 8. contrast token readback (live computed values) --------- */
  out.contrastLive = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const get = (name: string) => cs.getPropertyValue(name).trim();
    return {
      mode: document.documentElement.getAttribute("data-sp-mode"),
      glassBg: get("--sp-glass-bg"),
      solidFallback: get("--sp-glass-solid"),
      text: get("--sp-gray-12"),
      muted: get("--sp-gray-11"),
      accentText: get("--sp-accent-11"),
      accentSolid: get("--sp-accent-9"),
      onAccent: get("--sp-on-accent"),
      envBg: get("--sp-env-bg").slice(0, 140),
    };
  });

  /* ---------- 9. engine stability across all switches -------------------- */
  out.engineStable = await page.evaluate(() => {
    const w = window as unknown as { __spProbe?: Record<string, unknown> };
    const probe = w.__spProbe ?? {};
    return {
      sameWorld: document.querySelector(".sk-world") === probe.world,
      sameEditorHost: document.querySelector(".sp-editor") === probe.editor,
      sameSlide: document.querySelector(".sk-slide") === probe.slide,
      slidesCount: document.querySelectorAll(".sk-slide").length,
      slidesCountBefore: probe.slides,
    };
  });

  /* ---------- 10. reload persistence + first-frame guard ----------------- */
  await dialog.getByRole("radio", { name: "液态玻璃", exact: true }).check();
  await dialog.getByRole("radio", { name: "深色", exact: true }).check();
  const beforeReload = await readHead();
  await page.reload();
  await page.waitForSelector(".sk-world", { timeout: 30000 });
  const afterReload = await readHead();
  out.persistence = {
    beforeReload,
    afterReload,
    headMatchesAttrs: afterReload.head !== null && afterReload.head.skin === afterReload.skin && afterReload.head.mode === afterReload.mode,
    storedInLocalStorage: await page.evaluate(() => localStorage.getItem("spower.theme.v1")),
  };

  /* ---------- 11. time mode with a controlled clock (cross-midnight) ----- */
  const pageB = await context.newPage();
  pageB.on("pageerror", (err) => console.log("[pageerror-B]", err.message));
  await pageB.clock.install({ time: new Date(2027, 0, 1, 19, 59, 45) });
  await pageB.addInitScript(() => {
    try {
      localStorage.setItem(
        "spower.theme.v1",
        JSON.stringify({ skin: "orange", mode: "time", timeStart: "20:00", timeEnd: "07:00", solidPanels: false }),
      );
    } catch {
      /* ignore */
    }
  });
  await pageB.goto(BASE);
  await pageB.waitForSelector(".sk-world", { timeout: 30000 });
  const modeOfB = () => pageB.evaluate(() => document.documentElement.getAttribute("data-sp-mode"));
  const headB = await pageB.evaluate(() => {
    const w = window as unknown as { __SP_HEAD_THEME__?: { mode: string } };
    return w.__SP_HEAD_THEME__ ?? null;
  });
  const t0 = await modeOfB(); // 19:59:45 → light
  await pageB.clock.fastForward(31_000); // → 20:00:16, one 30 s tick fired
  const t1 = await modeOfB();
  await pageB.clock.fastForward("04:00:00"); // → 00:00:16 (crossed midnight)
  const t2 = await modeOfB();
  await pageB.clock.fastForward("06:59:50"); // → 07:00:06
  const t3 = await modeOfB();
  out.timeClock = {
    startClock: "19:59:45",
    headAtLoad: headB,
    at1959: t0,
    at2000: t1,
    at0000CrossMidnight: t2,
    at0700: t3,
  };
  await pageB.close();

  writeFileSync(resolve(OUT_DIR, "evidence-theme.json"), JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify(out, null, 2));
  await browser.close();

  /* ---------- assertions -------------------------------------------------- */
  const failures: string[] = [];
  const h = firstLoad as { head: { mode: string; skin: string } | null; skin: string | null; mode: string | null };
  if (!(h.head && h.head.mode === "light" && h.head.skin === "orange")) failures.push("first load head theme != light/orange");
  if (combos.length !== 8) failures.push("combos != 8");
  if (combos.some((c) => c.dataSkin !== c.skin || (c.dataMode !== "light" && c.dataMode !== "dark"))) failures.push("combo attrs mismatch");
  if (combos.some((c) => !c.stored || c.stored.skin !== c.skin || c.stored.mode !== c.mode)) failures.push("combo not persisted");
  const g = out.glassOn as { topbar: { backdropFilter: string } | null; editorHost: { backdropFilter: string } | null; workspace: { backdropFilter: string } | null; glassNodes: { maxNestingDepth: number }; inspectorPanel: { backdropFilter: string } | null };
  if (!g.topbar || !/blur\(22px\)/.test(g.topbar.backdropFilter)) failures.push("glass topbar backdrop-filter missing");
  if (!g.editorHost || g.editorHost.backdropFilter !== "none") failures.push("editor host must not be glass");
  if (!g.workspace || g.workspace.backdropFilter !== "none") failures.push("workspace must not be glass");
  if (g.glassNodes.maxNestingDepth > 2) failures.push("glass nesting depth > 2");
  if ((out.solidToggle as { onBackdrop: string }).onBackdrop !== "none") failures.push("solid toggle fallback failed");
  const rt = out.reducedTransparency as { mediaMatched?: boolean; backdrop?: string };
  if (rt.emulated && rt.mediaMatched && rt.backdrop !== "none") failures.push("reduced-transparency fallback failed");
  const fc = out.forcedColors as { mediaMatched?: boolean; backdrop?: string };
  if (fc.emulated && fc.mediaMatched && fc.backdrop !== "none") failures.push("forced-colors fallback failed");
  if ((out.lowPower as { backdrop: string }).backdrop !== "none") failures.push("low-power fallback failed");
  const es = out.engineStable as { sameWorld: boolean; sameEditorHost: boolean; sameSlide: boolean };
  if (!es.sameWorld || !es.sameEditorHost || !es.sameSlide) failures.push("editor DOM rebuilt during theme switches");
  const pr = out.persistence as { headMatchesAttrs: boolean; afterReload: { mode: string; skin: string } };
  if (!pr.headMatchesAttrs) failures.push("head script mismatch after reload");
  if (pr.afterReload.mode !== "dark" || pr.afterReload.skin !== "glass") failures.push("reload did not keep glass/dark");
  const tc = out.timeClock as { headAtLoad: { mode: string } | null; at1959: string; at2000: string; at0000CrossMidnight: string; at0700: string };
  if (!(tc.at1959 === "light" && tc.at2000 === "dark" && tc.at0000CrossMidnight === "dark" && tc.at0700 === "light")) {
    failures.push(`time clock branch wrong: ${JSON.stringify(tc)}`);
  }
  if (failures.length > 0) {
    console.log("THEME EVIDENCE FAILURES:");
    for (const f of failures) console.log("  - " + f);
    process.exit(1);
  }
  console.log("THEME_EVIDENCE_OK");
}

main().catch((e) => {
  console.error("THEME EVIDENCE FAILED:", e);
  process.exit(1);
});
