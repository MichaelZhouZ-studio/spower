/**
 * Theme primitives (v0.3.6) — official Office accents + Radix/Lobe-style
 * perceptual scales generated from any base hex (OKLCH, gamut-mapped sRGB).
 *
 * References (read before writing, nothing invented):
 *  - Official Office theme accents (OfficeThemes.css / MS Learn "Use document
 *    themes in your PowerPoint add-ins"): accent1 #5B9BD5, accent2 #ED7D31,
 *    accent3 #A5A5A5, accent4 #FFC000, accent5 #4472C4, accent6 #70AD47.
 *    First four = text/background, last two = hyperlink.
 *  - Radix Themes Color: 12-step accent scale (--accent-1..12 divided by
 *    background / hover / border / solid / readable text), alpha variants,
 *    paired gray scale; accentColor includes orange.
 *  - Lobe UI Design Tokens: primaryColor hex → 13-step light/dark scale;
 *    dark mode auto-lifts readable text to 4.5:1.
 *  - Fluent UI Blazor FluentDesignTheme: OfficeColor.PowerPoint preset.
 *
 * 13-step convention used here: steps 1–12 are opaque (Radix-style roles),
 * step 13 is the alpha solid variant (`--sp-accent-alpha`, solid accent at
 * 88% alpha for translucent layers). Every step also has RGBA alpha twins
 * (`--sp-accent-a1..a12`).
 */

export const OFFICE_ACCENTS = {
  accent1: "#5B9BD5",
  accent2: "#ED7D31",
  accent3: "#A5A5A5",
  accent4: "#FFC000",
  accent5: "#4472C4",
  accent6: "#70AD47",
} as const;

/** Main orange = official accent2 (#ED7D31); bright step = accent4 (#FFC000). */
export const PRIMARY_ORANGE = OFFICE_ACCENTS.accent2;
export const BRIGHT_ORANGE = OFFICE_ACCENTS.accent4;

export type Rgb = [number, number, number];

export interface Oklch {
  L: number;
  C: number;
  H: number;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`bad hex color: ${hex}`);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to2 = (x: number) => Math.round(clamp01(x / 255) * 255).toString(16).padStart(2, "0");
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function toLinear(v255: number): number {
  const c = v255 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function fromLinear(v: number): number {
  const c = clamp01(v);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** WCAG 2.x relative luminance of an sRGB hex color. */
export function relativeLuminance(hex: string): number {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = toLinear(r8);
  const g = toLinear(g8);
  const b = toLinear(b8);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two opaque sRGB hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Composite an RGBA foreground over an opaque hex background → hex. */
export function compositeOver(rgba: [number, number, number, number], bgHex: string): string {
  const [br, bg, bb] = hexToRgb(bgHex);
  const a = clamp01(rgba[3]);
  return rgbToHex(rgba[0] * a + br * (1 - a), rgba[1] * a + bg * (1 - a), rgba[2] * a + bb * (1 - a));
}

/** Parse an `rgba(r, g, b, a)` string to [r,g,b,a]; returns null if not RGBA. */
export function parseRgba(css: string): [number, number, number, number] | null {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(css.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

/** sRGB hex → OKLCH (Björn Ottosson's OKLab, L 0..1, C unbounded, H degrees). */
export function hexToOklch(hex: string): Oklch {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = toLinear(r8);
  const g = toLinear(g8);
  const b = toLinear(b8);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.hypot(A, B);
  const H = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { L, C, H };
}

function oklchToLinear(L: number, C: number, H: number): [number, number, number] {
  const rad = (H * Math.PI) / 180;
  const A = C * Math.cos(rad);
  const B = C * Math.sin(rad);
  const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = L - 0.0894841775 * A - 1.291485548 * B;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function inGamut(rgb: [number, number, number]): boolean {
  const eps = 1e-4;
  return rgb.every((c) => c >= -eps && c <= 1 + eps);
}

/** OKLCH → sRGB hex with chroma gamut mapping (binary search on C). */
export function oklchToHex(L: number, C: number, H: number): string {
  let rgb = oklchToLinear(L, C, H);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const t = oklchToLinear(L, mid, H);
      if (inGamut(t)) lo = mid;
      else hi = mid;
    }
    rgb = oklchToLinear(L, lo, H);
  }
  return rgbToHex(fromLinear(rgb[0]) * 255, fromLinear(rgb[1]) * 255, fromLinear(rgb[2]) * 255);
}

function rgbaString(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})`;
}

/** Nudge lightness toward `direction` until `hex` reaches `target` contrast on `against`. */
function ensureContrast(hex: string, against: string, target: number, direction: "darken" | "lighten", C: number, H: number): string {
  let { L } = hexToOklch(hex);
  let cur = hex;
  for (let i = 0; i < 60 && contrastRatio(cur, against) < target; i++) {
    L = direction === "darken" ? Math.max(0.06, L - 0.008) : Math.min(0.99, L + 0.008);
    cur = oklchToHex(L, C, H);
  }
  return cur;
}

export interface AccentScale {
  /** 12 opaque steps (index 0 = step 1 … index 11 = step 12), light mode. */
  light: string[];
  dark: string[];
  /** Alpha variants `rgba(...)` for the 12 steps. */
  alphaLight: string[];
  alphaDark: string[];
  /** Step 13 — alpha solid variant (accent-9 at 88%). */
  alphaStep: { light: string; dark: string };
  /** Readable ink on accent-9 (≥ 4.5:1 in both modes). */
  onAccent: { light: string; dark: string };
}

export interface GrayScale {
  light: string[];
  dark: string[];
}

/**
 * 12-step accent scale from any base hex + alpha twins + step 13 (alpha solid)
 * + readable on-accent ink. Step roles follow Radix Themes Color:
 *   1 app bg tint · 2 subtle bg · 3 UI element bg · 4 hovered · 5 active/selected
 *   6 subtle border · 7 focused border · 8 strong border / focus ring
 *   9 solid (highest chroma) · 10 solid hover · 11 readable low-contrast text
 *   12 readable high-contrast text
 */
export function generateAccentScale(baseHex: string): AccentScale {
  const base = hexToOklch(baseHex);
  const { H } = base;
  const C0 = base.C;
  const L0 = base.L;

  // Light mode OKLCH lightness ladder — steps 1..9 descend linearly from
  // near-white to the base color itself (step 9 = solid = base), 10..12 go
  // darker for solid-hover and the two readable-text steps.
  const lightL: number[] = [];
  for (let i = 0; i < 9; i++) lightL.push(0.985 - (0.985 - L0) * (i / 8));
  lightL.push(Math.max(0.05, L0 - 0.045), Math.max(0.05, L0 - 0.14), 0.28);
  const lightC = [0.05, 0.1, 0.2, 0.3, 0.42, 0.55, 0.68, 0.82, 1, 1, 0.85, 0.5];
  const light = lightL.map((L, i) => oklchToHex(L, C0 * lightC[i], H));

  // Dark mode ladder: steps 1..9 rise linearly to the lifted solid color,
  // 10..12 rise further for hover and readable text.
  const Ls = Math.max(L0, 0.68);
  const darkL: number[] = [];
  for (let i = 0; i < 9; i++) darkL.push(0.17 + (Ls - 0.17) * (i / 8));
  darkL.push(Math.min(0.9, Ls + 0.06), Math.min(0.93, Ls + 0.14), 0.95);
  const darkC = [0.12, 0.18, 0.3, 0.42, 0.56, 0.7, 0.85, 0.98, 0.95, 1, 0.85, 0.5];
  const dark = darkL.map((L, i) => oklchToHex(L, C0 * darkC[i], H));

  // on-accent ink: pick the darker ink when white is below 4.5:1 on solid.
  const solidLight = light[8];
  const solidDark = dark[8];
  const inkDark = "#1c1206";
  const inkLight = "#ffffff";
  const onAccent = {
    light: contrastRatio(inkDark, solidLight) >= contrastRatio(inkLight, solidLight) ? inkDark : inkLight,
    dark: contrastRatio(inkDark, solidDark) >= contrastRatio(inkLight, solidDark) ? inkDark : inkLight,
  };

  const alphaLight = light.map((c, i) => rgbaString(c, i < 2 ? 0.14 + i * 0.08 : i < 6 ? 0.3 + (i - 2) * 0.08 : i === 8 ? 1 : 0.8));
  const alphaDark = dark.map((c, i) => rgbaString(c, i < 2 ? 0.14 + i * 0.08 : i < 6 ? 0.3 + (i - 2) * 0.08 : i === 8 ? 1 : 0.8));

  return {
    light,
    dark,
    alphaLight,
    alphaDark,
    alphaStep: { light: rgbaString(light[8], 0.88), dark: rgbaString(dark[8], 0.88) },
    onAccent,
  };
}

/**
 * Paired gray scale (Radix-style: same hue as the accent, very low chroma).
 * Step 11 (muted text) is solved to ≥ 4.5:1 against gray-2 in each mode.
 */
export function generateGrayScale(baseHex: string): GrayScale {
  const { H } = hexToOklch(baseHex);
  const lightL = [0.995, 0.982, 0.96, 0.935, 0.905, 0.87, 0.83, 0.77, 0.71, 0.64, 0.5, 0.28];
  const darkL = [0.155, 0.18, 0.225, 0.26, 0.3, 0.345, 0.4, 0.47, 0.56, 0.66, 0.78, 0.955];
  const lightC = lightL.map((_, i) => 0.004 + 0.014 * (i / 11));
  const darkC = darkL.map((_, i) => 0.004 + 0.014 * (i / 11));
  const light = lightL.map((L, i) => oklchToHex(L, lightC[i], H));
  const dark = darkL.map((L, i) => oklchToHex(L, darkC[i], H));
  light[10] = ensureContrast(light[10], light[1], 4.6, "darken", lightC[10], H);
  dark[10] = ensureContrast(dark[10], dark[1], 4.6, "lighten", darkC[10], H);
  return { light, dark };
}

export interface ThemePalette {
  light: Record<string, string>;
  dark: Record<string, string>;
}

/**
 * Build the full `--sp-*` primitive token map for both modes. `tokens.css`
 * carries exactly these values (tests/theme.test.ts parses the CSS and
 * compares it against this function to keep the two in lock-step).
 */
export function buildThemePalette(baseHex: string = PRIMARY_ORANGE): ThemePalette {
  const accent = generateAccentScale(baseHex);
  const gray = generateGrayScale(baseHex);
  const { H } = hexToOklch(baseHex);
  const C0 = hexToOklch(baseHex).C;

  const make = (mode: "light" | "dark") => {
    const out: Record<string, string> = {};
    accent[mode].forEach((c, i) => (out[`--sp-accent-${i + 1}`] = c));
    (mode === "light" ? accent.alphaLight : accent.alphaDark).forEach((c, i) => (out[`--sp-accent-a${i + 1}`] = c));
    out["--sp-accent-alpha"] = accent.alphaStep[mode];
    out["--sp-on-accent"] = accent.onAccent[mode];
    gray[mode].forEach((c, i) => (out[`--sp-gray-${i + 1}`] = c));
    // 11th accent step must be readable as text on gray-2 (panel bg) ≥ 4.5:1.
    const solved = ensureContrast(accent[mode][10], gray[mode][1], 4.6, mode === "light" ? "darken" : "lighten", C0 * 0.85, H);
    out["--sp-accent-11"] = solved;
    return out;
  };

  return { light: make("light"), dark: make("dark") };
}

/** Format the token map as `  --name: value;` lines (used by tests + docs). */
export function formatTokenLines(map: Record<string, string>): string {
  return Object.entries(map)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");
}
