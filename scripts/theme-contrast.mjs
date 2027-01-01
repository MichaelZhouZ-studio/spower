#!/usr/bin/env node
/**
 * SPower theme-contrast.mjs (v0.3.6) — Step 4 contrast acceptance.
 *
 * Measures WCAG 2.x contrast for every text role on the two hardest
 * backgrounds named in the brief:
 *   1. "玻璃最亮"  — glass panel over the lightest environment patch
 *   2. "最繁忙背景" — glass panel over the busiest (most saturated / tinted)
 *      environment patch (both radial gradients overlapping)
 * plus the same-tone solid fallback and plain panel surfaces, in light and
 * dark mode. Small UI text → 4.5:1 (large text allowance 3:1 is not used by
 * any host UI text today; every host text is 11–13px).
 *
 * Zero new dependencies (re-uses src/theme/palette.ts via `--import tsx`,
 * same self re-launch pattern as scripts/bench.mjs).
 *
 * Usage: node scripts/theme-contrast.mjs
 * Writes: docs/reports/theme-contrast.json
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(__filename), "..");

if (!process.env.__SPOWER_THEME_TSX__) {
  const r = spawnSync(process.execPath, ["--import", "tsx", __filename, ...process.argv.slice(2)], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, __SPOWER_THEME_TSX__: "1" },
  });
  process.exit(r.status ?? 1);
}

const { buildThemePalette, contrastRatio, compositeOver, parseRgba } = await import("../src/theme/palette.ts");

/* Parse the glass recipe values straight from tokens.css (single source). */
const css = readFileSync(resolve(ROOT, "src/theme/tokens.css"), "utf8");
function cssVar(name, mode) {
  const darkIdx = css.lastIndexOf('\n:root[data-sp-mode="dark"] {');
  const part = mode === "dark" ? css.slice(darkIdx) : css.slice(css.indexOf("\n:root {"), darkIdx);
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(part);
  if (!m) throw new Error(`missing token ${name} (${mode})`);
  return m[1].trim();
}
const rgba = (name, mode) => {
  const v = parseRgba(cssVar(name, mode));
  if (!v) throw new Error(`token ${name} (${mode}) is not rgba(): ${cssVar(name, mode)}`);
  return v;
};

/* Environment backdrop layers (same numbers as --sp-env-bg in tokens.css). */
const ENV = {
  light: { baseTop: "#fdf6f0", baseBottom: "#f4efeb", warm: [237, 125, 49, 0.16], bright: [255, 192, 0, 0.14] },
  dark: { baseTop: "#17120f", baseBottom: "#0f0c0a", warm: [237, 125, 49, 0.22], bright: [255, 192, 0, 0.12] },
};

function backdrops(mode) {
  const e = ENV[mode];
  const mid = e.baseTop; // upper area (where the radial tints sit)
  // busiest: both radials at full strength on the upper base
  const busy1 = compositeOver(e.warm, mid);
  const busy2 = compositeOver(e.bright, busy1);
  return {
    lightest: mode === "light" ? e.baseTop : e.baseBottom,
    busiest: busy2,
  };
}

const palette = buildThemePalette();
const rows = [];
const failures = [];

for (const mode of ["light", "dark"]) {
  const t = palette[mode];
  const bd = backdrops(mode);
  const glassBg = rgba("--sp-glass-bg", mode);
  const glass = {
    lightest: compositeOver(glassBg, bd.lightest),
    busiest: compositeOver(glassBg, bd.busiest),
  };
  const solid = cssVar("--sp-glass-solid", mode);
  const texts = [
    ["text", t["--sp-gray-12"]],
    ["muted", t["--sp-gray-11"]],
    ["accent-text", t["--sp-accent-11"]],
  ];
  for (const [bgLabel, bgHex] of [
    ["glass@lightest", glass.lightest],
    ["glass@busiest", glass.busiest],
    ["solid-fallback", solid],
    ["surface-1", t["--sp-gray-1"]],
  ]) {
    for (const [textLabel, fg] of texts) {
      const ratio = contrastRatio(fg, bgHex);
      const pass = ratio >= 4.5;
      rows.push({ mode, bg: bgLabel, bgHex, text: textLabel, fg, ratio: Number(ratio.toFixed(2)), threshold: 4.5, pass });
      if (!pass) failures.push(`${mode} ${textLabel} on ${bgLabel} = ${ratio.toFixed(2)} < 4.5`);
    }
  }
  // on-accent ink over solid accent buttons inside panels
  const onAccent = contrastRatio(t["--sp-on-accent"], t["--sp-accent-9"]);
  rows.push({
    mode,
    bg: "accent-solid",
    bgHex: t["--sp-accent-9"],
    text: "on-accent",
    fg: t["--sp-on-accent"],
    ratio: Number(onAccent.toFixed(2)),
    threshold: 4.5,
    pass: onAccent >= 4.5,
  });
  if (onAccent < 4.5) failures.push(`${mode} on-accent on accent-9 = ${onAccent.toFixed(2)} < 4.5`);
}

const out = {
  generatedFor: "v0.3.6",
  standard: "WCAG 2.x contrast ratio; small UI text threshold 4.5:1 (large-text 3:1 allowance unused: host UI text is 11–13px)",
  rule: "insufficient contrast → increase tint density (glass bg alpha), never raise text opacity only",
  glassAlpha: { light: cssVar("--sp-glass-bg", "light"), dark: cssVar("--sp-glass-bg", "dark") },
  backdrops: { light: backdrops("light"), dark: backdrops("dark") },
  rows,
  failures,
  ok: failures.length === 0,
};

const outPath = resolve(ROOT, "docs/reports/theme-contrast.json");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad("mode", 6)} ${pad("bg", 16)} ${pad("text", 12)} ${pad("fg", 9)} ${pad("bgHex", 9)} ratio  ok`);
for (const r of rows) {
  console.log(`${pad(r.mode, 6)} ${pad(r.bg, 16)} ${pad(r.text, 12)} ${pad(r.fg, 9)} ${pad(r.bgHex, 9)} ${String(r.ratio).padEnd(6)} ${r.pass ? "PASS" : "FAIL"}`);
}
console.log(`\nfailures: ${failures.length}  →  ${outPath}`);
if (failures.length > 0) {
  for (const f of failures) console.log("  FAIL " + f);
  process.exit(1);
}
