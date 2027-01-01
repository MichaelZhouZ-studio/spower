/**
 * v0.7.0 additive pure-data kernel for Univer basic feature parity.
 *
 * All fields are additive to spower/slides v1: unknown fields survive
 * parse → canon → serialize, `.ppjs` remains the single source of truth, and
 * every helper here is pure (no DOM, no React, no Tauri, no network).
 *
 * Rendering (surfaces.ts + staticSlide.ts), editor panels and PPTX export all
 * read these helpers so the four surfaces stay same-source.
 */

import type { PpjsDoc, Slide, Theme } from "./model";
import { resolveSize } from "./model";

// ---------------------------------------------------------------------------
// Additive data shapes
// ---------------------------------------------------------------------------

export interface BackgroundImage {
  src: string;
  fit?: "cover" | "contain" | "fill";
  opacity?: number;
}
export interface GradientStop {
  at: number;
  color: string;
}
export interface BackgroundGradient {
  stops: GradientStop[];
  angle?: number;
  type?: "linear" | "radial";
}
export interface MasterLayout {
  id: string;
  name: string;
  elements?: Array<Record<string, unknown>>;
  background?: string;
  backgroundImage?: BackgroundImage;
  backgroundGradient?: BackgroundGradient;
}
export interface SlideMaster {
  id: string;
  name: string;
  background?: string;
  theme?: Partial<Theme>;
  layouts: MasterLayout[];
}
export interface FooterSpec {
  date?: string;
  showDate?: boolean;
  showNumber?: boolean;
  text?: string;
}
export interface PlaybackSpec {
  loop?: boolean;
  autoAdvanceMs?: number;
}
export interface TextExtras {
  indent?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  list?: { type: "bullet" | "number"; start?: number };
  autofit?: "none" | "shrink" | "overflow";
}
export interface ImageCrop {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}
export type CropPreset = "custom" | "circle" | "rounded" | "triangle" | "diamond" | "1:1" | "4:3" | "16:9";
export interface ShapeExtras {
  fillGradient?: BackgroundGradient;
  strokeDash?: "solid" | "dash" | "dot" | "longDash";
  arrowHead?: "none" | "end" | "both";
}
export interface ConnectorSpec {
  from: { x: number; y: number };
  to: { x: number; y: number };
  arrow?: "none" | "end" | "both";
  color?: string;
  width?: number;
}
export interface TableCellExtras {
  colSpan?: number;
  rowSpan?: number;
  border?: string;
}
export interface FormatStyle {
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;
  color?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  lineHeight?: number;
  indent?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  list?: { type: "bullet" | "number"; start?: number };
  autofit?: "none" | "shrink" | "overflow";
  fill?: string;
  fillGradient?: BackgroundGradient;
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: "solid" | "dash" | "dot" | "longDash";
  radius?: number;
  opacity?: number;
}

export interface FindMatch {
  slideIndex: number;
  elementId: string;
  field: string;
  start: number;
  end: number;
  before: string;
  after: string;
}
export interface SpellIssue {
  word: string;
  start: number;
  end: number;
  suggestions: string[];
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function clamp01(n: number): number { return Math.min(1, Math.max(0, n)); }
function esc(s: string): string { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

function assetSrc(doc: PpjsDoc, src: string | undefined): string | undefined {
  if (!src) return undefined;
  const m = /^asset:(.+)$/.exec(src);
  return m ? doc.assets?.[m[1]] : src;
}

export function gradientCss(g: BackgroundGradient | undefined): string | undefined {
  if (!g || !Array.isArray(g.stops) || g.stops.length === 0) return undefined;
  const stops = [...g.stops].sort((a, b) => a.at - b.at)
    .map((s) => `${s.color} ${(clamp01(s.at) * 100).toFixed(1)}%`).join(", ");
  return g.type === "radial" ? `radial-gradient(${stops})`
    : `linear-gradient(${typeof g.angle === "number" ? g.angle : 135}deg, ${stops})`;
}

/** CSS background value for color / image / gradient (four-surface same-source). */
export function cssBackground(doc: PpjsDoc, slide: Slide, layout?: MasterLayout, master?: SlideMaster): string {
  const bgImg = slide.backgroundImage as BackgroundImage | undefined ?? layout?.backgroundImage;
  const bgGrad = slide.backgroundGradient as BackgroundGradient | undefined ?? layout?.backgroundGradient;
  const flat = (typeof slide.background === "string" ? slide.background
    : layout?.background ?? master?.background ?? doc.theme?.background ?? "#ffffff");
  const parts: string[] = [];
  const img = assetSrc(doc, bgImg?.src);
  if (img) {
    const fit = bgImg?.fit ?? "cover";
    parts.push(`url("${img.replace(/"/g, "%22")}") center/${fit} no-repeat`);
  }
  const grad = gradientCss(bgGrad);
  if (grad) parts.push(grad);
  if (flat) parts.push(flat);
  return parts.length ? parts.join(", ") : "#ffffff";
}

// ---------------------------------------------------------------------------
// Masters, layouts, hidden slides, footer, playback
// ---------------------------------------------------------------------------

export function mastersOf(doc: PpjsDoc): SlideMaster[] {
  return Array.isArray(doc.masters) ? (doc.masters as SlideMaster[]) : [];
}
export function layoutOf(doc: PpjsDoc, slide: Slide): { master?: SlideMaster; layout?: MasterLayout } {
  const lid = slide.layoutId as string | undefined;
  for (const m of mastersOf(doc)) {
    const layout = m.layouts.find((l) => l.id === lid);
    if (layout) return { master: m, layout };
  }
  return {};
}
/** Layout-owned elements + slide-owned elements; slide elements of the same id win. */
export function effectiveElements(doc: PpjsDoc, slide: Slide): Array<Record<string, unknown>> {
  const { layout } = layoutOf(doc, slide);
  const base = layout?.elements ?? [];
  const own = slide.elements as unknown as Array<Record<string, unknown>>;
  const seen = new Set<string>(own.map((e) => String(e.id)));
  return [...base.filter((e) => !seen.has(String(e.id))), ...own];
}
export function insertLayout(doc: PpjsDoc, masterId: string, layout: MasterLayout): PpjsDoc {
  const masters = mastersOf(doc).map((m) => m.id === masterId
    ? { ...m, layouts: [...m.layouts.filter((l) => l.id !== layout.id), layout] } : m);
  return { ...doc, masters } as PpjsDoc;
}
export function applyLayoutToSlide(doc: PpjsDoc, slide: Slide, layoutId: string): PpjsDoc {
  return {
    ...doc,
    slides: doc.slides.map((s) => s.id === slide.id ? { ...s, layoutId } : s),
  } as PpjsDoc;
}
/** Reset removes slide-local overrides that the layout owns, keeping real content. */
export function resetSlideToLayout(doc: PpjsDoc, slide: Slide): PpjsDoc {
  const { layout } = layoutOf(doc, slide);
  if (!layout) return doc;
  const layoutIds = new Set((layout.elements ?? []).map((e) => String(e.id)));
  return {
    ...doc,
    slides: doc.slides.map((s) => {
      if (s.id !== slide.id) return s;
      const copy = { ...s } as Record<string, unknown>;
      for (const k of ["background", "backgroundImage", "backgroundGradient"]) delete copy[k];
      copy.elements = (s.elements as unknown as Array<Record<string, unknown>>)
        .filter((e) => !layoutIds.has(String(e.id)));
      return copy as unknown as Slide;
    }),
  } as PpjsDoc;
}
export function isHidden(slide: Slide): boolean { return slide.hidden === true; }
export function visibleSlides(doc: PpjsDoc): Slide[] { return doc.slides.filter((s) => !isHidden(s)); }
export function playbackOf(doc: PpjsDoc): PlaybackSpec {
  return isRecord(doc.playback) ? doc.playback as PlaybackSpec : {};
}
/** Slide advance: explicit ms wins over deck default; 0 / undefined = on click. */
export function advanceMsOf(doc: PpjsDoc, slide: Slide): number {
  const own = slide.advance as { afterMs?: unknown; auto?: unknown } | undefined;
  if (isRecord(own) && typeof own.afterMs === "number" && own.afterMs > 0) return own.afterMs;
  const deck = playbackOf(doc).autoAdvanceMs;
  return typeof deck === "number" && deck > 0 ? deck : 0;
}
export function footerOf(doc: PpjsDoc): FooterSpec {
  return isRecord(doc.footer) ? doc.footer as FooterSpec : {};
}
export function footerParts(doc: PpjsDoc, index: number, total: number): { date: string; number: string; text: string } {
  const f = footerOf(doc);
  return {
    date: f.showDate ? (f.date ?? new Date().toISOString().slice(0, 10)) : "",
    number: f.showNumber ? `${index + 1} / ${total}` : "",
    text: typeof f.text === "string" ? f.text : "",
  };
}

// ---------------------------------------------------------------------------
// Text extras, image crop, shape extras, connectors, groups
// ---------------------------------------------------------------------------

export function textExtras(el: Record<string, unknown>): TextExtras {
  return {
    indent: typeof el.indent === "number" ? el.indent : undefined,
    spaceBefore: typeof el.spaceBefore === "number" ? el.spaceBefore : undefined,
    spaceAfter: typeof el.spaceAfter === "number" ? el.spaceAfter : undefined,
    list: isRecord(el.list) ? el.list as TextExtras["list"] : undefined,
    autofit: el.autofit === "shrink" || el.autofit === "overflow" ? el.autofit : "none",
  };
}
export function textStyleCss(el: Record<string, unknown>): string {
  const t = textExtras(el);
  const parts: string[] = [];
  if (t.indent) parts.push(`text-indent:${t.indent}px`);
  if (t.spaceBefore) parts.push(`margin-top:${t.spaceBefore}px`);
  if (t.spaceAfter) parts.push(`margin-bottom:${t.spaceAfter}px`);
  if (t.autofit === "overflow") parts.push("overflow:auto");
  else parts.push("overflow:hidden");
  return parts.join(";");
}
/** Deterministic shrink factor for autofit=shrink (no DOM measurement needed). */
export function autofitScale(el: Record<string, unknown>): number {
  if (el.autofit !== "shrink") return 1;
  const fs = typeof el.fontSize === "number" && el.fontSize > 0 ? el.fontSize : 24;
  const w = typeof el.w === "number" && el.w > 0 ? el.w : 100;
  const h = typeof el.h === "number" && el.h > 0 ? el.h : 100;
  const text = String(el.html ?? "").replace(/<[^>]*>/g, "");
  const lines = Math.max(1, Math.ceil((text.length * fs * 0.55) / w));
  const need = lines * fs * 1.25;
  return need > h ? Math.max(0.55, h / need) : 1;
}
export function listPrefix(list: TextExtras["list"], lineIndex: number): string {
  if (!list) return "";
  return list.type === "number" ? `${(list.start ?? 1) + lineIndex}. ` : "• ";
}

export function imageCropCss(crop: ImageCrop | undefined): string {
  if (!crop) return "";
  const t = clamp01(crop.top ?? 0), r = clamp01(crop.right ?? 0);
  const b = clamp01(crop.bottom ?? 0), l = clamp01(crop.left ?? 0);
  if (t + r + b + l === 0) return "";
  return `clip-path:inset(${(t * 100).toFixed(2)}% ${(r * 100).toFixed(2)}% ${(b * 100).toFixed(2)}% ${(l * 100).toFixed(2)}%)`;
}
/** OOXML <a:srcRect> uses 1/100000 percent units. */
export function cropToSrcRect(crop: ImageCrop | undefined): { l: number; t: number; r: number; b: number } {
  return {
    l: Math.round(clamp01(crop?.left ?? 0) * 100000),
    t: Math.round(clamp01(crop?.top ?? 0) * 100000),
    r: Math.round(clamp01(crop?.right ?? 0) * 100000),
    b: Math.round(clamp01(crop?.bottom ?? 0) * 100000),
  };
}
/** Return a pure-data crop geometry for shape / aspect-ratio presets. */
export function cropPresetGeometry(preset: CropPreset, w: number, h: number): { crop?: ImageCrop; clipPath?: string } {
  if (preset === "custom") return {};
  if (preset === "circle") return { clipPath: "circle(50% at 50% 50%)" };
  if (preset === "rounded") return { clipPath: "inset(0 round 12%)" };
  if (preset === "triangle") return { clipPath: "polygon(50% 0%, 0% 100%, 100% 100%)" };
  if (preset === "diamond") return { clipPath: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" };
  const [rw, rh] = preset.split(":").map(Number);
  const target = rw / rh;
  const cur = w / h;
  if (cur > target) {
    const cut = (1 - target / cur) / 2;
    return { crop: { left: cut, right: cut } };
  }
  const cut = (1 - cur / target) / 2;
  return { crop: { top: cut, bottom: cut } };
}
export function dashArray(dash: ShapeExtras["strokeDash"]): string {
  return dash === "dash" ? "14 8" : dash === "dot" ? "3 7" : dash === "longDash" ? "26 10" : "";
}
export function connectorSvg(c: ConnectorSpec, w: number, h: number): string {
  const x1 = c.from.x, y1 = c.from.y, x2 = c.to.x, y2 = c.to.y;
  const color = esc(c.color ?? "#5969d9");
  const sw = typeof c.width === "number" ? c.width : 4;
  const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  const head = (x: number, y: number, a: number) =>
    `<path d="M 0 0 L -18 -8 L -18 8 Z" fill="${color}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"/>`;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="overflow:visible">` +
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${sw}"/>` +
    (c.arrow === "end" || c.arrow === "both" ? head(x2, y2, angle) : "") +
    (c.arrow === "both" ? head(x1, y1, angle + 180) : "") + `</svg>`;
}

// ---------------------------------------------------------------------------
// Table / chart pure operations (v0.2.0 path B model, no second table model)
// ---------------------------------------------------------------------------

export function tableInsertRow(table: Record<string, unknown>, at?: number): void {
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  const cols = (table.columns as unknown[] | undefined) ?? rows[0]?.cells ?? [];
  const idx = at === undefined ? rows.length : Math.min(rows.length, Math.max(0, at));
  rows.splice(idx, 0, { cells: cols.map(() => ({ html: "" })) });
}
export function tableDeleteRow(table: Record<string, unknown>, row: number): void {
  const rows = table.rows as unknown[];
  if (row < 0 || row >= rows.length) throw new Error(`row ${row} out of range`);
  rows.splice(row, 1);
}
export function tableInsertCol(table: Record<string, unknown>, at?: number): void {
  const cols = table.columns as Array<{ w: number }>;
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  const idx = at === undefined ? cols.length : Math.min(cols.length, Math.max(0, at));
  cols.splice(idx, 0, { w: cols[0]?.w ?? 200 });
  for (const r of rows) r.cells.splice(idx, 0, { html: "" });
}
export function tableDeleteCol(table: Record<string, unknown>, col: number): void {
  const cols = table.columns as unknown[];
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  if (col < 0 || col >= cols.length) throw new Error(`col ${col} out of range`);
  cols.splice(col, 1);
  for (const r of rows) r.cells.splice(col, 1);
}
/** Merge a rectangular cell range into its top-left cell via colSpan/rowSpan. */
export function tableMergeCells(table: Record<string, unknown>, r1: number, c1: number, r2: number, c2: number): void {
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  const top = Math.min(r1, r2), bottom = Math.max(r1, r2);
  const left = Math.min(c1, c2), right = Math.max(c1, c2);
  const anchor = rows[top]?.cells?.[left];
  if (!anchor) throw new Error("merge anchor out of range");
  anchor.colSpan = right - left + 1;
  anchor.rowSpan = bottom - top + 1;
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) {
      if (r === top && c === left) continue;
      if (rows[r]?.cells?.[c]) rows[r].cells[c].merged = true;
    }
  }
}
export function tableSplitCells(table: Record<string, unknown>, r: number, c: number): void {
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  const cell = rows[r]?.cells?.[c];
  if (!cell) throw new Error("split cell out of range");
  const cs = typeof cell.colSpan === "number" ? cell.colSpan : 1;
  const rs = typeof cell.rowSpan === "number" ? cell.rowSpan : 1;
  for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) {
    if (dr === 0 && dc === 0) continue;
    const rr = rows[r + dr], target = rr?.cells?.[c + dc];
    if (target) { delete target.merged; target.html = ""; }
  }
  delete cell.colSpan; delete cell.rowSpan;
}
export function chartEditCategories(option: Record<string, unknown>, categories: string[]): void {
  option.xAxis = { ...(isRecord(option.xAxis) ? option.xAxis : {}), type: "category", data: categories };
}
export function chartEditSeries(option: Record<string, unknown>, index: number, series: Record<string, unknown>): void {
  const list = Array.isArray(option.series) ? [...(option.series as Record<string, unknown>[])] : [];
  list[index] = series;
  option.series = list;
}
export function chartSetType(option: Record<string, unknown>, type: "bar" | "line" | "pie"): void {
  const list = Array.isArray(option.series) ? (option.series as Record<string, unknown>[]) : [];
  option.series = list.map((s) => ({ ...s, type }));
  if (type === "pie") {
    const cats = (isRecord(option.xAxis) ? option.xAxis.data : []) as string[];
    const first = list[0];
    if (first && Array.isArray(first.data) && Array.isArray(cats)) {
      option.series = [{ type: "pie", data: first.data.map((v, i) => ({ name: cats[i] ?? `项 ${i + 1}`, value: Number(v) || 0 })) }];
    }
  }
}

// ---------------------------------------------------------------------------
// Format painter, find/replace, local spell check
// ---------------------------------------------------------------------------

export function formatStyleOf(el: Record<string, unknown>): FormatStyle {
  const out: FormatStyle = {};
  for (const k of ["fontSize", "fontFamily", "fontWeight", "color", "align", "valign", "lineHeight",
    "indent", "spaceBefore", "spaceAfter", "list", "autofit", "fill", "fillGradient", "stroke",
    "strokeWidth", "strokeDash", "radius", "opacity"] as const) {
    if (el[k] !== undefined) (out as Record<string, unknown>)[k] = el[k];
  }
  return out;
}
export function applyFormatStyle(el: Record<string, unknown>, style: FormatStyle): void {
  for (const [k, v] of Object.entries(style)) el[k] = v;
}
function stripHtml(s: string): string { return s.replace(/<[^>]*>/g, ""); }
export function findInDoc(doc: PpjsDoc, query: string): FindMatch[] {
  if (!query) return [];
  const out: FindMatch[] = [];
  doc.slides.forEach((slide, si) => {
    const scan = (id: string, field: string, text: string) => {
      let from = 0;
      for (;;) {
        const i = text.indexOf(query, from);
        if (i < 0) break;
        out.push({ slideIndex: si, elementId: id, field, start: i, end: i + query.length,
          before: text.slice(Math.max(0, i - 12), i), after: text.slice(i + query.length, i + query.length + 12) });
        from = i + query.length;
      }
    };
    for (const el of slide.elements as unknown as Array<Record<string, unknown>>) {
      if (typeof el.html === "string") scan(String(el.id), "html", stripHtml(el.html));
      if (el.type === "table" && isRecord(el)) {
        const rows = el.rows as Array<{ cells?: Array<{ html?: string }> }> | undefined;
        rows?.forEach((r, ri) => r.cells?.forEach((c, ci) => {
          if (typeof c.html === "string") scan(String(el.id), `rows[${ri}].cells[${ci}].html`, stripHtml(c.html));
        }));
      }
    }
    if (typeof slide.notes === "string") scan(String(slide.id), "notes", slide.notes);
  });
  return out;
}
/** Replace inside plain text (or sanitized html) preserving all unknown fields. */
export function replaceInDoc(doc: PpjsDoc, query: string, replacement: string): { doc: PpjsDoc; count: number } {
  if (!query) return { doc, count: 0 };
  let count = 0;
  const rep = (s: string): string => {
    const parts = s.split(query);
    count += parts.length - 1;
    return parts.join(replacement);
  };
  const next = JSON.parse(JSON.stringify(doc)) as PpjsDoc;
  for (const slide of next.slides) {
    for (const el of slide.elements as unknown as Array<Record<string, unknown>>) {
      if (typeof el.html === "string") el.html = rep(el.html);
      if (el.type === "table") {
        const rows = el.rows as Array<{ cells?: Array<{ html?: string }> }> | undefined;
        rows?.forEach((r) => r.cells?.forEach((c) => {
          if (typeof c.html === "string") c.html = rep(c.html);
        }));
      }
    }
    if (typeof slide.notes === "string") slide.notes = rep(slide.notes);
  }
  return { doc: next, count };
}

/** Small local English wordlist: offline spell check, never uploads a document. */
const COMMON_WORDS = new Set((
  "a about above after again against all also am an and any are as at be because been before being below between both " +
  "but by can cannot could did do does doing down during each few for from further had has have having he her here hers " +
  "him his how i if in into is it its itself just let me more most my myself no nor not of off on once only or other our " +
  "ours out over own same she should so some such than that the their theirs them then there these they this those through " +
  "to too under until up very was we were what when where which while who whom why will with would you your yours yourself " +
  "slide slides presentation powerpoint text title subtitle font size color align bold italic underline table cell row column " +
  "chart data series category image picture shape line rect ellipse connector group master layout placeholder theme template " +
  "animation transition timing effect trigger duration delay opacity rotation scale move fade appear zoom wipe spin " +
  "notes speaker footer number date page section hidden crop gradient dash border fill stroke export import pdf png jpeg " +
  "pptx json html file save open edit undo redo copy paste cut find replace spell check format painter ruler grid guide " +
  "project plan report summary quarter year team product market growth revenue cost budget risk action result review " +
  "strategy design development test release version build deploy update offline online network security key signature " +
  "one two three four five six seven eight nine ten first second third new old good bad high low large small " +
  "the and for with from that this have will your our their about into more than then them when what which who " +
  "increase decrease percent change show make take give work use need want think know see look find keep start stop " +
  "create delete add remove insert apply select click drag drop resize rotate move merge split edit view print"
).split(" "));
const TOKEN_RE = /[A-Za-z]{3,}/g;
function suggest(word: string, limit = 3): string[] {
  const w = word.toLowerCase();
  // Optimal-string-alignment Damerau-Levenshtein: transpositions ("teh"→"the") cost 1.
  const dist = (a: string, b: string): number => {
    const d: number[][] = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) d[i][0] = i;
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  };
  return [...COMMON_WORDS].filter((c) => Math.abs(c.length - w.length) <= 2 && dist(w, c) <= 2)
    .sort((a, b) => dist(w, a) - dist(w, b)).slice(0, limit);
}
export function spellCheckText(text: string, extraWords: Iterable<string> = []): SpellIssue[] {
  const known = new Set(COMMON_WORDS);
  for (const w of extraWords) known.add(w.toLowerCase());
  const out: SpellIssue[] = [];
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(text))) {
    const word = m[0];
    if (known.has(word.toLowerCase())) continue;
    if (/^[A-Z]+$/.test(word)) continue; // acronyms
    const suggestions = suggest(word);
    if (suggestions.length) out.push({ word, start: m.index, end: m.index + word.length, suggestions });
  }
  return out;
}
export function spellCheckDoc(doc: PpjsDoc): Array<{ slideIndex: number; elementId: string; field: string; issue: SpellIssue }> {
  const out: Array<{ slideIndex: number; elementId: string; field: string; issue: SpellIssue }> = [];
  doc.slides.forEach((slide, si) => {
    for (const el of slide.elements as unknown as Array<Record<string, unknown>>) {
      if (typeof el.html === "string") {
        for (const issue of spellCheckText(stripHtml(el.html))) out.push({ slideIndex: si, elementId: String(el.id), field: "html", issue });
      }
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Hyperlinks
// ---------------------------------------------------------------------------

export function setElementLink(el: Record<string, unknown>, slideId: string): void {
  el.link = { slideId };
}
export function linkTextHtml(html: string, slideId: string): string {
  return `<a data-slide-id="${esc(slideId)}" href="#${esc(slideId)}">${html}</a>`;
}
export function sizeForFit(w: number, h: number, ratio: "16:9" | "4:3" | "custom", height = 2160): { width: number; height: number } {
  if (ratio === "16:9") return { width: Math.round(height * 16 / 9), height };
  if (ratio === "4:3") return { width: Math.round(height * 4 / 3), height };
  return { width: w, height: h };
}
export { resolveSize };
