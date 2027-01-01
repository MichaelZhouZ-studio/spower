/**
 * v0.7.0 Step 2: editor command bridge for basic features.
 *
 * Every command mutates the existing SlideKit deck through the SAME editor
 * facade (updateSlide / updateElement / addElement / setDocument) → same undo
 * stack, same adapter round trip, no second source of truth. Pure data
 * operations live in src/features.ts; this file bridges them to deck fields:
 * - doc-level v0.7.0 fields (masters/footer/playback/theme) → deck.ppjs.extras / theme
 * - slide-level fields → deckSlide[k] (adapter passes them through verbatim)
 * - element-level fields → deckElement.ppjsExtras (adapter restores them verbatim)
 * - Path B extended types → ppjsType + ppjsData placeholder (surfaces.ts renders)
 */

import { htmlToTiptap, fromSlideKit, toSlideKit, type SlideKitDeck } from "../adapter/slidekitAdapter";
import { isRecord, formatStyleOf, applyFormatStyle, replaceInDoc, spellCheckDoc,
  cropPresetGeometry, tableInsertRow, tableDeleteRow, tableInsertCol, tableDeleteCol,
  tableMergeCells, tableSplitCells, chartEditCategories, chartEditSeries, chartSetType,
  setElementLink, type CropPreset } from "../features";
import type { PpjsDoc, Theme } from "../model";

export interface DeckApi {
  getDocument(): SlideKitDeck;
  setDocument(deck: SlideKitDeck): void;
  updateSlide(slideId: string, patch: Record<string, unknown>): void;
  updateElement(elId: string, patch: Record<string, unknown>): void;
  addElement(type: string, patch?: Record<string, unknown>): string;
}

export function deckToPpjs(deck: SlideKitDeck): PpjsDoc {
  return fromSlideKit(deck).value;
}

export function findDeckEl(deck: SlideKitDeck, deckId: string): Record<string, unknown> | undefined {
  for (const slide of deck.slides) {
    const hit = (slide.elements as Array<Record<string, unknown>>).find((e) => String(e.id) === deckId);
    if (hit) return hit;
  }
  return undefined;
}

/** Visible slide indices in presentation order (F07 hidden/skip). */
export function visibleOrder(doc: PpjsDoc): number[] {
  const out: number[] = [];
  doc.slides.forEach((s, i) => { if (s.hidden !== true) out.push(i); });
  return out;
}

/** Doc-level additive field patch (masters / footer / playback). */
export function patchDocExtras(api: DeckApi, patch: Record<string, unknown>): void {
  const deck = api.getDocument();
  const next = { ...deck, ppjs: { ...deck.ppjs, extras: { ...(deck.ppjs?.extras ?? {}) } } } as SlideKitDeck;
  const extras = next.ppjs!.extras as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null) delete extras[k];
    else extras[k] = v;
  }
  api.setDocument(next);
}

export function patchTheme(api: DeckApi, patch: Partial<Theme>): void {
  const deck = api.getDocument();
  const next = { ...deck, ppjs: { ...(deck.ppjs ?? {}), theme: { ...(deck.ppjs?.theme ?? {}), ...patch } } } as SlideKitDeck;
  api.setDocument(next);
}

/** Slide-level additive field patch (hidden / layoutId / backgroundImage / backgroundGradient / advance / notes). */
export function patchSlideMeta(api: DeckApi, slideId: string, patch: Record<string, unknown>): void {
  api.updateSlide(slideId, patch);
}

/** Element-level additive field patch via the adapter's ppjsExtras sidecar. */
export function patchElementExtras(api: DeckApi, deckElId: string, patch: Record<string, unknown>): void {
  const el = findDeckEl(api.getDocument(), deckElId);
  if (!el) return;
  const extras = { ...(isRecord(el.ppjsExtras) ? el.ppjsExtras : {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null) delete extras[k];
    else extras[k] = v;
  }
  api.updateElement(deckElId, { ppjsExtras: extras });
}

/** Path B extended element data patch (table / chart / media / svg / connector / group). */
export function patchExtendedData(api: DeckApi, deckElId: string, mutate: (data: Record<string, unknown>) => void): void {
  const el = findDeckEl(api.getDocument(), deckElId);
  if (!el || typeof el.ppjsType !== "string") return;
  const data = JSON.parse(JSON.stringify(el.ppjsData ?? {})) as Record<string, unknown>;
  mutate(data);
  api.updateElement(deckElId, { ppjsData: data });
}

function setNativeHtml(api: DeckApi, deckElId: string, html: string): void {
  const warnings: string[] = [];
  api.updateElement(deckElId, { content: htmlToTiptap(html, warnings, `element:${deckElId}`) });
}

/** F13 format painter: copy text + object style from one element to another. */
export function applyFormatPainter(api: DeckApi, fromDeckId: string, toDeckId: string): boolean {
  const deck = api.getDocument();
  const from = findDeckEl(deck, fromDeckId);
  const to = findDeckEl(deck, toDeckId);
  if (!from || !to || fromDeckId === toDeckId) return false;
  const srcExtras = isRecord(from.ppjsExtras) ? from.ppjsExtras : {};
  const style = formatStyleOf({ ...from, ...srcExtras });
  if (to.ppjsType) {
    patchExtendedData(api, toDeckId, (data) => applyFormatStyle(data, style));
  } else {
    // Deck font sizes are in SlideKit px; copy the native deck values verbatim
    // so fromSlideKit converts back to the same .ppjs pt value (no double scaling).
    const patch: Record<string, unknown> = {};
    for (const k of ["fontSize", "fontFamily", "fontWeight", "color", "align", "valign", "lineHeight",
      "ppjsFill", "ppjsStroke", "strokeWidth", "ppjsRadius"] as const) {
      if (from[k] !== undefined) patch[k] = from[k];
    }
    api.updateElement(toDeckId, patch);
    const extras = { ...(isRecord(to.ppjsExtras) ? to.ppjsExtras : {}) };
    for (const k of ["indent", "spaceBefore", "spaceAfter", "list", "autofit", "crop", "cropPreset",
      "fillGradient", "strokeDash", "arrowHead", "radius"] as const) {
      if (srcExtras[k] !== undefined) extras[k] = srcExtras[k];
    }
    api.updateElement(toDeckId, { ppjsExtras: extras });
  }
  return true;
}

/** F14 find/replace across native text, extended element html and table cells. */
export function findAndReplace(api: DeckApi, query: string, replacement: string, all = true): number {
  if (!query) return 0;
  const deck = api.getDocument();
  const doc = deckToPpjs(deck);
  const matches = replaceInDoc(doc, query, replacement);
  let count = 0;
  const srcSlides = doc.slides as unknown as Array<Record<string, unknown>>;
  const dstSlides = (matches.doc as unknown as Record<string, unknown>).slides as Array<Record<string, unknown>>;
  srcSlides.forEach((s, si) => {
    const ds = deck.slides[si];
    if (!ds) return;
    if (s.notes !== (dstSlides[si]?.notes ?? s.notes)) {
      patchSlideMeta(api, String(ds.id), { notes: dstSlides[si]?.notes });
      count++;
    }
    const srcEls = (s.elements ?? []) as Array<Record<string, unknown>>;
    const dstEls = (dstSlides[si]?.elements ?? []) as Array<Record<string, unknown>>;
    srcEls.forEach((el, ei) => {
      if (!all && count > 0) return;
      const deckEl = (ds.elements as Array<Record<string, unknown>>)[ei];
      const after = dstEls[ei];
      if (!deckEl || !after) return;
      if (el.html !== after.html) {
        if (deckEl.ppjsType) patchExtendedData(api, String(deckEl.id), (d) => { d.html = after.html; });
        else setNativeHtml(api, String(deckEl.id), String(after.html ?? ""));
        count++;
      }
      const beforeData = JSON.stringify(el.ppjsData ?? {});
      const afterData = JSON.stringify(after.ppjsData ?? {});
      if (beforeData !== afterData) {
        patchExtendedData(api, String(deckEl.id), (data) => {
          const src = JSON.parse(beforeData) as Record<string, unknown>;
          const dst = JSON.parse(afterData) as Record<string, unknown>;
          for (const key of Object.keys(dst)) {
            if (JSON.stringify(src[key]) !== JSON.stringify(dst[key])) data[key] = dst[key];
          }
        });
        count++;
      }
    });
  });
  return count;
}

/** F15 spell check issues with precise .ppjs locations. */
export function spellCheckIssues(doc: PpjsDoc) {
  return spellCheckDoc(doc);
}

/** F19 image crop via presets or custom percentages. */
export function applyCrop(api: DeckApi, deckElId: string, preset: CropPreset | "custom",
  custom?: { top?: number; right?: number; bottom?: number; left?: number }): void {
  const el = findDeckEl(api.getDocument(), deckElId);
  if (!el) return;
  const w = typeof el.width === "number" ? el.width : 100;
  const h = typeof el.height === "number" ? el.height : 100;
  const geo = preset === "custom" ? { crop: custom, clipPath: undefined } : cropPresetGeometry(preset, w, h);
  patchElementExtras(api, deckElId, {
    cropPreset: preset,
    ...(geo.crop ? { crop: geo.crop } : {}),
    ...(geo.clipPath ? { clipPath: geo.clipPath } : {}),
  });
}

/** F22 connector inserted as a Path B host (ppjsType="connector"), rendered by surfaces.ts. */
export function insertConnector(api: DeckApi, from: { x: number; y: number }, to: { x: number; y: number },
  color = "#ED7D31", arrow: "none" | "end" | "both" = "end", strokeWidth = 4): string {
  const x = Math.min(from.x, to.x), y = Math.min(from.y, to.y);
  const w = Math.max(1, Math.abs(to.x - from.x)), h = Math.max(1, Math.abs(to.y - from.y));
  const id = `cx-${Date.now().toString(36)}`;
  const did = api.addElement("shape", { type: "shape", x, y, width: w, height: h, stroke: color, strokeWidth });
  api.updateElement(did, {
    ppjsType: "connector",
    ppjsData: { id, type: "connector", x, y, w, h, from, to, arrow, color, strokeWidth },
  });
  return did;
}

/** F23 group selected Path B/native elements under one group placeholder. */
export function insertGroup(api: DeckApi, members: Array<Record<string, unknown>>, name = "组"): string {
  const xs = members.map((m) => Number(m.x ?? 0));
  const ys = members.map((m) => Number(m.y ?? 0));
  const x = Math.min(...xs, 0), y = Math.min(...ys, 0);
  const w = Math.max(...members.map((m) => Number(m.x ?? 0) + Number(m.width ?? m.w ?? 0)), 100) - x;
  const h = Math.max(...members.map((m) => Number(m.y ?? 0) + Number(m.height ?? m.h ?? 0)), 100) - y;
  const id = `grp-${Date.now().toString(36)}`;
  const did = api.addElement("shape", { type: "shape", x, y, width: w, height: h });
  api.updateElement(did, {
    ppjsType: "group",
    ppjsData: { id, type: "group", name, x, y, w, h, elements: members },
  });
  return did;
}

/** F29–F32 table & chart operations on extended data. */
export function tableOp(api: DeckApi, deckElId: string,
  op: "insertRow" | "deleteRow" | "insertCol" | "deleteCol" | "merge" | "split",
  at: { r?: number; c?: number; r2?: number; c2?: number } = {}): void {
  patchExtendedData(api, deckElId, (data) => {
    if (op === "insertRow") tableInsertRow(data, at.r);
    else if (op === "deleteRow") tableDeleteRow(data, at.r ?? 0);
    else if (op === "insertCol") tableInsertCol(data, at.c);
    else if (op === "deleteCol") tableDeleteCol(data, at.c ?? 0);
    else if (op === "merge") tableMergeCells(data, at.r ?? 0, at.c ?? 0, at.r2 ?? at.r ?? 0, at.c2 ?? at.c ?? 0);
    else if (op === "split") tableSplitCells(data, at.r ?? 0, at.c ?? 0);
  });
}

export function chartOp(api: DeckApi, deckElId: string,
  op: "categories" | "series" | "type",
  value: string[] | { index: number; series: Record<string, unknown> } | "bar" | "line" | "pie"): void {
  patchExtendedData(api, deckElId, (data) => {
    const option = isRecord(data.option) ? data.option : {};
    if (op === "categories" && Array.isArray(value)) chartEditCategories(option, value as string[]);
    else if (op === "series" && isRecord(value)) {
      const v = value as { index: number; series: Record<string, unknown> };
      chartEditSeries(option, v.index, v.series);
    } else if (op === "type") chartSetType(option, value as "bar" | "line" | "pie");
    data.option = option;
  });
}

export function setLink(api: DeckApi, deckElId: string, slideId: string): void {
  const el: Record<string, unknown> = {};
  setElementLink(el, slideId);
  patchElementExtras(api, deckElId, el);
}

/** Rebuild a deck from a canonical .ppjs doc (master/layout/reset commands). */
export function loadPpjsIntoDeck(api: DeckApi, doc: PpjsDoc): void {
  api.setDocument(toSlideKit(doc).value);
}
