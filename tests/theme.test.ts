/**
 * v0.3.6 theme tests — palette/contrast, store (skin × mode, persistence,
 * cross-midnight time branch, system media watch), and the ES5 head script
 * embedded in index.html (run in a Node vm sandbox with a fixed Date).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  THEME_TICK_MS,
  ThemeStore,
  applyThemeAttrs,
  detectLowPowerSync,
  inDarkWindow,
  normalizeTime,
  parseHM,
  parseStoredTheme,
  resolveMode,
  sanitizeTheme,
  serializeTheme,
  type ThemeHost,
  type ThemeStorage,
} from "../src/theme/themeStore";
import {
  OFFICE_ACCENTS,
  PRIMARY_ORANGE,
  BRIGHT_ORANGE,
  buildThemePalette,
  contrastRatio,
  generateAccentScale,
  generateGrayScale,
  relativeLuminance,
} from "../src/theme/palette";

/* ------------------------------- helpers -------------------------------- */

class MemoryStorage implements ThemeStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function fakeDoc(): Document & { _attrs: Map<string, string> } {
  const attrs = new Map<string, string>();
  const el = {
    setAttribute(k: string, v: string) {
      attrs.set(k, v);
    },
    removeAttribute(k: string) {
      attrs.delete(k);
    },
    getAttribute(k: string) {
      return attrs.has(k) ? attrs.get(k)! : null;
    },
  };
  return { documentElement: el, _attrs: attrs } as unknown as Document & { _attrs: Map<string, string> };
}

function at(h: number, m: number): Date {
  return new Date(2027, 0, 1, h, m, 0, 0);
}

interface FakeHost extends ThemeHost {
  storage: MemoryStorage | null;
  doc: Document & { _attrs: Map<string, string> };
  tickCallbacks: Array<() => void>;
  cleared: number[];
  systemCallbacks: Array<() => void>;
  systemDarkFlag: { value: boolean };
  unwatchCount: number;
  advanceNow(d: Date): void;
}

function makeHost(opts: { now?: Date; systemDark?: boolean; noStorage?: boolean } = {}): FakeHost {
  let now = opts.now ?? at(12, 0);
  const storage = opts.noStorage ? null : new MemoryStorage();
  const doc = fakeDoc();
  const systemDarkFlag = { value: opts.systemDark === true };
  const tickCallbacks: Array<() => void> = [];
  const cleared: number[] = [];
  const systemCallbacks: Array<() => void> = [];
  const host: FakeHost = {
    storage,
    doc,
    tickCallbacks,
    cleared,
    systemCallbacks,
    systemDarkFlag,
    unwatchCount: 0,
    advanceNow(d: Date) {
      now = d;
    },
    now: () => now,
    systemDark: () => systemDarkFlag.value,
    watchSystemDark: (cb) => {
      systemCallbacks.push(cb);
      return () => {
        host.unwatchCount += 1;
      };
    },
    setInterval: (fn, ms) => {
      tickCallbacks.push(fn);
      expect(ms).toBe(THEME_TICK_MS);
      return tickCallbacks.length;
    },
    clearInterval: (id) => {
      cleared.push(id);
    },
    nextFrame: (cb) => cb(),
    lowPower: () => false,
  };
  return host;
}

/* ------------------------- mode resolution rules ------------------------- */

describe("theme mode resolution", () => {
  it("explicit light/dark and system follow", () => {
    expect(resolveMode("light", { now: at(23, 0), timeStart: "20:00", timeEnd: "07:00", systemDark: true })).toBe("light");
    expect(resolveMode("dark", { now: at(12, 0), timeStart: "20:00", timeEnd: "07:00", systemDark: false })).toBe("dark");
    expect(resolveMode("system", { now: at(12, 0), timeStart: "20:00", timeEnd: "07:00", systemDark: true })).toBe("dark");
    expect(resolveMode("system", { now: at(12, 0), timeStart: "20:00", timeEnd: "07:00", systemDark: false })).toBe("light");
  });

  it("time mode with default 20:00–07:00 handles the cross-midnight branch", () => {
    const base = { timeStart: "20:00", timeEnd: "07:00", systemDark: false };
    // boundaries: start inclusive, end exclusive
    expect(resolveMode("time", { ...base, now: at(19, 59) })).toBe("light");
    expect(resolveMode("time", { ...base, now: at(20, 0) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(23, 59) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(0, 0) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(3, 30) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(6, 59) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(7, 0) })).toBe("light");
    expect(resolveMode("time", { ...base, now: at(12, 0) })).toBe("light");
  });

  it("time mode same-day window and empty window", () => {
    const base = { timeStart: "09:00", timeEnd: "17:00", systemDark: false };
    expect(resolveMode("time", { ...base, now: at(8, 59) })).toBe("light");
    expect(resolveMode("time", { ...base, now: at(9, 0) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(16, 59) })).toBe("dark");
    expect(resolveMode("time", { ...base, now: at(17, 0) })).toBe("light");
    // equal bounds = empty window → never dark
    expect(resolveMode("time", { now: at(12, 0), timeStart: "10:00", timeEnd: "10:00", systemDark: false })).toBe("light");
  });

  it("inDarkWindow edge cases and time parsing", () => {
    expect(inDarkWindow(20 * 60, 20 * 60, 7 * 60)).toBe(true);
    expect(inDarkWindow(7 * 60, 20 * 60, 7 * 60)).toBe(false);
    expect(inDarkWindow(0, 0, 0)).toBe(false);
    expect(parseHM("07:30", -1)).toBe(450);
    expect(parseHM("25:00", -1)).toBe(-1);
    expect(parseHM("nope", -1)).toBe(-1);
    expect(normalizeTime("7:05", "20:00")).toBe("07:05");
    expect(normalizeTime("7:5", "20:00")).toBe("20:00");
    expect(normalizeTime(123, "20:00")).toBe("20:00");
  });
});

/* ------------------------------ store tests ------------------------------ */

describe("ThemeStore", () => {
  it("defaults to orange skin + time mode (20:00–07:00 dark)", () => {
    expect(DEFAULT_THEME.skin).toBe("orange");
    expect(DEFAULT_THEME.mode).toBe("time");
    expect(DEFAULT_THEME.timeStart).toBe("20:00");
    expect(DEFAULT_THEME.timeEnd).toBe("07:00");
    const host = makeHost({ now: at(12, 0) });
    const store = new ThemeStore(host);
    expect(store.getState()).toEqual(DEFAULT_THEME);
    expect(store.getResolvedMode()).toBe("light");
  });

  it("all 2 skins × 4 modes resolve and persist (restart holds)", () => {
    const host = makeHost({ now: at(12, 0), systemDark: false });
    const store = new ThemeStore(host);
    store.start();
    const skins = ["orange", "glass"] as const;
    const modes = ["light", "dark", "system", "time"] as const;
    for (const skin of skins) {
      for (const mode of modes) {
        store.set({ skin, mode });
        expect(store.getState().skin).toBe(skin);
        expect(store.getState().mode).toBe(mode);
        expect(host.doc._attrs.get("data-sp-skin")).toBe(skin);
        expect(["light", "dark"]).toContain(host.doc._attrs.get("data-sp-mode"));
        // persisted to localStorage under the frozen key
        const persisted = JSON.parse(host.storage!.getItem(THEME_STORAGE_KEY)!);
        expect(persisted.skin).toBe(skin);
        expect(persisted.mode).toBe(mode);
      }
    }
    // restart: a fresh store over the same storage keeps the last combo (glass + time)
    const store2 = new ThemeStore(makeHost({ now: at(12, 0) }));
    store2.set({ skin: "glass", mode: "time" });
    const host3 = makeHost({ now: at(21, 0) });
    host3.storage = host.storage;
    const store3 = new ThemeStore(host3);
    expect(store3.getState().skin).toBe("glass");
    expect(store3.getState().mode).toBe("time");
    expect(store3.getResolvedMode()).toBe("dark"); // 21:00 is inside 20:00–07:00
    expect(store3.getResolvedMode()).toBe(resolveMode("time", { now: at(21, 0), timeStart: "20:00", timeEnd: "07:00", systemDark: false }));
    store.stop();
    store2.stop();
    store3.stop();
  });

  it("time mode installs a 30 s interval and flips across the boundary", () => {
    const host = makeHost({ now: at(19, 59) });
    const store = new ThemeStore(host);
    store.start();
    expect(host.tickCallbacks.length).toBe(1);
    expect(store.getResolvedMode()).toBe("light");
    host.advanceNow(at(20, 0));
    host.tickCallbacks[0]();
    expect(store.getResolvedMode()).toBe("dark");
    expect(host.doc._attrs.get("data-sp-mode")).toBe("dark");
    // midnight crossing stays dark
    host.advanceNow(at(0, 0));
    host.tickCallbacks[0]();
    expect(store.getResolvedMode()).toBe("dark");
    // 07:00 leaves the dark window
    host.advanceNow(at(7, 0));
    host.tickCallbacks[0]();
    expect(store.getResolvedMode()).toBe("light");
    // switching mode away clears the interval
    store.set({ mode: "dark" });
    expect(host.cleared.length).toBe(1);
    store.stop();
  });

  it("system mode watches prefers-color-scheme live", () => {
    const host = makeHost({ now: at(12, 0), systemDark: false });
    const store = new ThemeStore(host);
    store.start();
    store.set({ mode: "system" });
    expect(store.getResolvedMode()).toBe("light");
    expect(host.systemCallbacks.length).toBe(1);
    host.systemDarkFlag.value = true;
    host.systemCallbacks[0]();
    expect(store.getResolvedMode()).toBe("dark");
    expect(host.doc._attrs.get("data-sp-mode")).toBe("dark");
    host.systemDarkFlag.value = false;
    host.systemCallbacks[0]();
    expect(store.getResolvedMode()).toBe("light");
    store.stop();
    expect(host.unwatchCount).toBeGreaterThanOrEqual(1);
  });

  it("solidPanels toggles data-sp-solid; low power forces the same fallback", () => {
    const host = makeHost();
    const store = new ThemeStore(host);
    store.start();
    expect(host.doc._attrs.get("data-sp-solid")).toBeUndefined();
    store.set({ solidPanels: true });
    expect(host.doc._attrs.get("data-sp-solid")).toBe("1");
    store.set({ solidPanels: false });
    expect(host.doc._attrs.has("data-sp-solid")).toBe(false);
    store.applyLowPower(true);
    expect(host.doc._attrs.get("data-sp-lowpower")).toBe("1");
    expect(store.isLowPower()).toBe(true);
    store.applyLowPower(false);
    expect(host.doc._attrs.has("data-sp-lowpower")).toBe(false);
    store.stop();
  });

  it("works in memory when storage is unavailable", () => {
    const host = makeHost({ noStorage: true });
    const store = new ThemeStore(host);
    store.start();
    store.set({ skin: "glass", mode: "dark" });
    expect(store.getState().skin).toBe("glass");
    expect(store.getState().mode).toBe("dark");
    expect(host.doc._attrs.get("data-sp-mode")).toBe("dark");
    store.stop();
  });

  it("parses stored JSON defensively", () => {
    expect(parseStoredTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme("{bad json")).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme(JSON.stringify({ skin: "neon", mode: "auto", timeStart: "25:99", timeEnd: 5 }))).toEqual(DEFAULT_THEME);
    const good = sanitizeTheme({ skin: "glass", mode: "dark", timeStart: "22:30", timeEnd: "06:15", solidPanels: true });
    expect(good).toEqual({ skin: "glass", mode: "dark", timeStart: "22:30", timeEnd: "06:15", solidPanels: true });
    // theme serialization never touches document fields
    expect(serializeTheme(good)).not.toContain("slides");
  });

  it("applyThemeAttrs writes exactly the three attributes", () => {
    const doc = fakeDoc();
    applyThemeAttrs(doc, { ...DEFAULT_THEME, skin: "glass", solidPanels: true }, "dark");
    expect(doc._attrs.get("data-sp-skin")).toBe("glass");
    expect(doc._attrs.get("data-sp-mode")).toBe("dark");
    expect(doc._attrs.get("data-sp-solid")).toBe("1");
    applyThemeAttrs(doc, DEFAULT_THEME, "light");
    expect(doc._attrs.get("data-sp-mode")).toBe("light");
    expect(doc._attrs.has("data-sp-solid")).toBe(false);
  });

  it("detects low-power devices synchronously", () => {
    expect(detectLowPowerSync(null)).toBe(false);
    expect(detectLowPowerSync({ hardwareConcurrency: 2 })).toBe(true);
    expect(detectLowPowerSync({ hardwareConcurrency: 8, deviceMemory: 2 })).toBe(true);
    expect(detectLowPowerSync({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false);
  });
});

/* --------------------------- head inline script --------------------------- */

interface HeadRun {
  attrs: Record<string, string>;
  head: { skin: string; mode: string; pref: string } | undefined;
}

function runHeadScript(opts: { stored?: unknown; now?: Date; systemDark?: boolean } = {}): HeadRun {
  const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
  const m = /<script>\s*([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("inline head script not found in index.html");
  const script = m[1];
  const attrs: Record<string, string> = {};
  const docEl = {
    setAttribute(k: string, v: string) {
      attrs[k] = v;
    },
    removeAttribute(k: string) {
      delete attrs[k];
    },
    getAttribute(k: string) {
      return attrs[k] ?? null;
    },
  };
  const fixed = opts.now ?? at(12, 0);
  class FakeDate extends Date {
    constructor() {
      super(fixed.getTime());
    }
  }
  const store = opts.stored === undefined ? null : JSON.stringify(opts.stored);
  const sandbox: Record<string, unknown> = {
    window: {
      localStorage: {
        getItem: (k: string) => (k === THEME_STORAGE_KEY ? store : null),
      },
      matchMedia: (q: string) => ({ matches: q.includes("dark") ? opts.systemDark === true : false }),
    },
    document: { documentElement: docEl },
    Date: FakeDate,
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  const win = sandbox.window as { __SP_HEAD_THEME__?: HeadRun["head"] };
  return { attrs, head: win.__SP_HEAD_THEME__ };
}

describe("index.html head inline script (first-frame guard)", () => {
  const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
  const script = (/<script>\s*([\s\S]*?)<\/script>/.exec(html) ?? ["", ""])[1];

  it("computes attributes only — no listeners and no requests", () => {
    expect(script).not.toMatch(/addEventListener|setInterval|setTimeout|requestAnimationFrame/);
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|import\(/);
  });

  it("without a stored record paints light (never infers the system scheme)", () => {
    const r = runHeadScript({ now: at(23, 0), systemDark: true });
    expect(r.attrs["data-sp-skin"]).toBe("orange");
    expect(r.attrs["data-sp-mode"]).toBe("light");
    expect(r.head).toEqual({ skin: "orange", mode: "light", pref: "light" });
  });

  it("honours stored dark / system / glass / solid", () => {
    const dark = runHeadScript({ stored: { skin: "orange", mode: "dark" }, now: at(12, 0) });
    expect(dark.attrs["data-sp-mode"]).toBe("dark");
    const sysDark = runHeadScript({ stored: { skin: "glass", mode: "system" }, systemDark: true });
    expect(sysDark.attrs["data-sp-mode"]).toBe("dark");
    expect(sysDark.attrs["data-sp-skin"]).toBe("glass");
    const sysLight = runHeadScript({ stored: { skin: "glass", mode: "system" }, systemDark: false });
    expect(sysLight.attrs["data-sp-mode"]).toBe("light");
    const solid = runHeadScript({ stored: { skin: "glass", mode: "light", solidPanels: true } });
    expect(solid.attrs["data-sp-solid"]).toBe("1");
  });

  it("time mode in the head script matches resolveMode (cross-midnight included)", () => {
    const stored = { skin: "orange", mode: "time", timeStart: "20:00", timeEnd: "07:00" };
    for (const [h, m, want] of [
      [19, 59, "light"],
      [20, 0, "dark"],
      [23, 59, "dark"],
      [0, 0, "dark"],
      [6, 59, "dark"],
      [7, 0, "light"],
      [12, 0, "light"],
    ] as const) {
      const r = runHeadScript({ stored, now: at(h, m) });
      expect(r.attrs["data-sp-mode"]).toBe(want);
      expect(r.attrs["data-sp-mode"]).toBe(
        resolveMode("time", { now: at(h, m), timeStart: "20:00", timeEnd: "07:00", systemDark: false }),
      );
    }
  });
});

/* ------------------------- palette + tokens lock-step ------------------------- */

describe("palette generation", () => {
  it("official Office accents are frozen and primary = accent2, bright = accent4", () => {
    expect(OFFICE_ACCENTS).toEqual({
      accent1: "#5B9BD5",
      accent2: "#ED7D31",
      accent3: "#A5A5A5",
      accent4: "#FFC000",
      accent5: "#4472C4",
      accent6: "#70AD47",
    });
    expect(PRIMARY_ORANGE).toBe("#ED7D31");
    expect(BRIGHT_ORANGE).toBe("#FFC000");
  });

  it("produces a 13-step accent scale (12 opaque + alpha step) with alpha twins", () => {
    const scale = generateAccentScale(PRIMARY_ORANGE);
    expect(scale.light.length).toBe(12);
    expect(scale.dark.length).toBe(12);
    expect(scale.alphaLight.length).toBe(12);
    expect(scale.alphaDark.length).toBe(12);
    expect(scale.alphaStep.light).toMatch(/^rgba\(/);
    expect(scale.alphaStep.dark).toMatch(/^rgba\(/);
    // step 9 is the solid brand color (base) in light mode
    expect(scale.light[8].toLowerCase()).toBe(PRIMARY_ORANGE.toLowerCase());
    // opacity ladder: light 1→12 gets darker (lower luminance), dark 1→12 gets lighter
    for (let i = 1; i < 12; i++) {
      expect(relativeLuminance(scale.light[i])).toBeLessThan(relativeLuminance(scale.light[i - 1]));
      expect(relativeLuminance(scale.dark[i])).toBeGreaterThan(relativeLuminance(scale.dark[i - 1]));
    }
    // on-accent ink is readable (≥ 4.5:1) on both solids
    expect(contrastRatio(scale.onAccent.light, scale.light[8])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(scale.onAccent.dark, scale.dark[8])).toBeGreaterThanOrEqual(4.5);
  });

  it("gray scale is a 12-step paired neutral ladder", () => {
    const g = generateGrayScale(PRIMARY_ORANGE);
    expect(g.light.length).toBe(12);
    expect(g.dark.length).toBe(12);
    for (let i = 1; i < 12; i++) {
      expect(relativeLuminance(g.light[i])).toBeLessThan(relativeLuminance(g.light[i - 1]));
      expect(relativeLuminance(g.dark[i])).toBeGreaterThan(relativeLuminance(g.dark[i - 1]));
    }
    // muted text step solved to ≥ 4.5:1 on gray-2 in both modes
    expect(contrastRatio(g.light[10], g.light[1])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(g.dark[10], g.dark[1])).toBeGreaterThanOrEqual(4.5);
  });

  it("dark mode auto-lifts readable accent text to 4.5:1 for any base hex", () => {
    for (const base of ["#ED7D31", "#5B9BD5", "#70AD47", "#A5A5A5"]) {
      const p = buildThemePalette(base);
      expect(contrastRatio(p.light["--sp-accent-11"], p.light["--sp-gray-2"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.dark["--sp-accent-11"], p.dark["--sp-gray-2"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.light["--sp-on-accent"], p.light["--sp-accent-9"])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.dark["--sp-on-accent"], p.dark["--sp-accent-9"])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("tokens.css stays in lock-step with palette.ts (light and dark blocks)", () => {
    const css = readFileSync(resolve(process.cwd(), "src/theme/tokens.css"), "utf8");
    // anchor on real rule blocks (the header comment also mentions :root)
    const darkIdx = css.lastIndexOf('\n:root[data-sp-mode="dark"] {');
    const lightIdx = css.indexOf("\n:root {");
    expect(darkIdx).toBeGreaterThan(0);
    expect(lightIdx).toBeGreaterThan(0);
    const lightPart = css.slice(lightIdx, darkIdx);
    const darkPart = css.slice(darkIdx);
    const parse = (part: string): Record<string, string> => {
      const out: Record<string, string> = {};
      const re = /--(sp-[a-z0-9-]+):\s*([^;]+);/g;
      let mm: RegExpExecArray | null;
      while ((mm = re.exec(part))) out[`--${mm[1]}`] = mm[2].trim();
      return out;
    };
    const lightVars = parse(lightPart);
    const darkVars = parse(darkPart);
    const palette = buildThemePalette();
    for (const [k, v] of Object.entries(palette.light)) {
      expect(lightVars[k], `light ${k}`).toBe(v);
    }
    for (const [k, v] of Object.entries(palette.dark)) {
      expect(darkVars[k], `dark ${k}`).toBe(v);
    }
  });

  it("semantic role pairs meet WCAG 4.5:1 in both modes", () => {
    const p = buildThemePalette();
    for (const mode of ["light", "dark"] as const) {
      const t = p[mode];
      const pairs: Array<[string, string, string]> = [
        ["text on surface", "--sp-gray-12", "--sp-gray-1"],
        ["muted on surface", "--sp-gray-11", "--sp-gray-1"],
        ["text on surface-2", "--sp-gray-12", "--sp-gray-2"],
        ["muted on surface-2", "--sp-gray-11", "--sp-gray-2"],
        ["text on surface-3", "--sp-gray-12", "--sp-gray-3"],
        ["muted on surface-3", "--sp-gray-11", "--sp-gray-3"],
        ["accent text on surface-2", "--sp-accent-11", "--sp-gray-2"],
        ["on-accent on accent solid", "--sp-on-accent", "--sp-accent-9"],
        ["selected row text", "--sp-gray-12", "--sp-accent-3"],
      ];
      for (const [label, fg, bg] of pairs) {
        const ratio = contrastRatio(t[fg], t[bg]);
        expect(ratio, `${mode}: ${label} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

/* --------------------- glass guard rules + export isolation --------------------- */

describe("glass.css guard rules (Step 4)", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
  const g = read("src/theme/glass.css");
  const tokens = read("src/theme/tokens.css");

  it("material applies only under the glass skin", () => {
    expect(g).toContain('[data-sp-skin="glass"] .sp-glass');
    expect(g).toMatch(/backdrop-filter:\s*blur\(var\(--sp-glass-blur\)\)\s*saturate\(var\(--sp-glass-saturate\)\)/);
  });

  it("quantities stay within the frozen ranges: blur 20–24px, saturate 160–180%, radius 20–28px", () => {
    const blur = Number(/--sp-glass-blur:\s*(\d+)px/.exec(tokens)?.[1]);
    const sat = Number(/--sp-glass-saturate:\s*(\d+)%/.exec(tokens)?.[1]);
    const radius = Number(/--sp-glass-radius:\s*(\d+)px/.exec(tokens)?.[1]);
    expect(blur).toBeGreaterThanOrEqual(20);
    expect(blur).toBeLessThanOrEqual(24);
    expect(sat).toBeGreaterThanOrEqual(160);
    expect(sat).toBeLessThanOrEqual(180);
    expect(radius).toBeGreaterThanOrEqual(20);
    expect(radius).toBeLessThanOrEqual(28);
  });

  it("has same-tone solid fallbacks for reduced transparency, forced colors, solid switch and low power", () => {
    expect(g).toMatch(/prefers-reduced-transparency:\s*reduce/);
    expect(g).toMatch(/forced-colors:\s*active/);
    expect(g).toContain('data-sp-solid="1"');
    expect(g).toContain('data-sp-lowpower="1"');
    expect(g).toContain("--sp-glass-solid");
  });

  it("never animates blur (no transition/keyframes on backdrop-filter)", () => {
    const cssOnly = g.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(cssOnly).not.toMatch(/transition[^;{}]*backdrop-filter/);
    expect(cssOnly).not.toMatch(/@keyframes/);
  });

  it("caps glass at two layers — a third nested glass layer degrades to solid", () => {
    expect(g).toContain(".sp-glass .sp-glass .sp-glass");
    const thirdRule = g.slice(g.indexOf(".sp-glass .sp-glass .sp-glass"));
    expect(thirdRule).toMatch(/backdrop-filter:\s*none/);
  });

  it("the editing canvas is never glass; panels default to solid surfaces", () => {
    const app = read("src/theme/app.css");
    const canvasRule = /\.sp-editor\s*\{([\s\S]*?)\}/.exec(app)?.[1] ?? "";
    expect(canvasRule).not.toContain("backdrop-filter");
    expect(canvasRule).toContain("background: var(--sp-bg)");
  });
});

describe("theme isolation from export / document", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("export and animation kernels never import the UI theme layer", () => {
    for (const p of ["src/export/staticSlide.ts", "src/anim/engine.ts", "src/anim/actionRunner.ts", "src/adapter/slidekitAdapter.ts"]) {
      const src = read(p);
      expect(src, p).not.toMatch(/src\/theme|themeStore|theme\/tokens|data-sp-/);
      expect(src, p).not.toContain("--sp-");
    }
  });

  it("the theme store persists only theme fields under the frozen key", () => {
    const src = read("src/theme/themeStore.ts");
    expect(src).toContain('export const THEME_STORAGE_KEY = "spower.theme.v1"');
    const persisted = JSON.parse(serializeTheme({ ...DEFAULT_THEME, skin: "glass", solidPanels: true }));
    expect(Object.keys(persisted).sort()).toEqual(["mode", "skin", "solidPanels", "timeEnd", "timeStart"]);
  });
});
