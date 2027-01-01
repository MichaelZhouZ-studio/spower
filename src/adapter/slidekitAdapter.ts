/**
 * .ppjs ↔ SlideKit working-format adapter.
 *
 * Confirmed from vendor/slidekit sources (see docs/reports/v0.1.0.md):
 * - SlideKit Deck: { schemaVersion: 1, title, width, height, slides, assets };
 *   positions in logical px (canvas 100–10000), fonts in POINTS (72pt = 1in,
 *   so pt = px * 0.75); ids must be unique across slides AND elements;
 *   text is a restricted Tiptap tree (marks: bold/italic/underline/textStyle);
 *   images reference assets {data: PNG/JPEG data URI, width, height, name}.
 * - Its validator ignores unknown fields, so we pass .ppjs extras through
 *   on slides/elements and attach a `ppjs` sidecar object on the deck for
 *   doc-level fields (format/version/docId/ratio/theme/meta/fonts/tokens +
 *   unknown top-level fields). Nothing is dropped (format invariant 2).
 *
 * Lossy spots (recorded in returned `warnings`, exported to a fidelity
 * ledger later): strike `s` (no SlideKit mark), `code` (mapped to a
 * monospace textStyle), list nodes (flattened), stroke widths clamped to
 * 0–30, non-hex colors sanitized, non-PNG/JPEG image assets skipped.
 */

import {
  RATIO_SIZES,
  isFiniteNumber,
  mintDocId,
  resolveSize,
  type PpjsDoc,
  type PpjsElement,
  type PpjsAction,
  type Slide,
} from "../model";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface SlideKitAsset {
  data: string;
  width: number;
  height: number;
  name: string;
  [key: string]: unknown;
}

export interface SlideKitDeck {
  schemaVersion: 1;
  title: string;
  width: number;
  height: number;
  slides: SlideKitSlide[];
  assets: Record<string, SlideKitAsset>;
  /** Adapter sidecar carrying .ppjs doc-level fields; ignored by SlideKit. */
  ppjs?: PpjsSidecar;
  [key: string]: unknown;
}

export interface SlideKitSlide {
  id: string;
  name: string;
  background: string;
  elements: SlideKitElement[];
  [key: string]: unknown;
}

export interface SlideKitElement {
  id: string;
  type: "text" | "shape" | "image";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  [key: string]: unknown;
}

export interface PpjsSidecar {
  format: string;
  version: number;
  docId: string;
  ratio: string;
  theme?: unknown;
  meta?: unknown;
  fonts?: unknown;
  motionTokens?: unknown;
  /** Unknown top-level .ppjs fields, preserved verbatim. */
  extras: Record<string, unknown>;
}

export interface AdapterResult<T> {
  value: T;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const round2 = (n: number) => Math.round(n * 100) / 100;
const PX_TO_PT = 72 / 96;
const PT_TO_PX = 96 / 72;

function sanitizeColor(v: unknown, fallback: string, warnings: string[], where: string): string {
  if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) return v;
  if (typeof v === "string" && /^#[0-9a-fA-F]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  warnings.push(`${where}: color ${JSON.stringify(v)} is not hex; using ${fallback}`);
  return fallback;
}

function sanitizeFontFamily(v: unknown, fallback: string, warnings: string[], where: string): string {
  // SlideKit font name rule: [\p{L}\p{N} ,._-]{1,100}
  if (typeof v === "string" && /^[\p{L}\p{N} ,._-]{1,100}$/u.test(v)) return v;
  if (typeof v === "string" && v.length > 0) {
    const cleaned = v.replace(/[^\p{L}\p{N} ,._-]/gu, "").slice(0, 100).trim();
    if (cleaned.length > 0) {
      warnings.push(`${where}: fontFamily ${JSON.stringify(v)} sanitized to ${JSON.stringify(cleaned)}`);
      return cleaned;
    }
  }
  warnings.push(`${where}: fontFamily invalid; using ${JSON.stringify(fallback)}`);
  return fallback;
}

function escapeHtmlText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface LinkSegment { href: string; text: string }

/** Extract inline <a href="#...">text</a> spans for sidecar preservation. */
function extractLinkSegments(html: string): LinkSegment[] {
  const out: LinkSegment[] = [];
  const re = /<a\s+[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out.push({ href: m[1], text: escapeHtmlText(m[2]).replace(/<[^>]*>/g, "") });
  }
  return out;
}

/** Re-apply sidecar link spans to sanitized inline html after Tiptap restore. */
function restoreLinkSegments(html: string, segments: LinkSegment[]): string {
  let out = html;
  for (const seg of segments) {
    if (typeof seg.href !== "string" || typeof seg.text !== "string" || !seg.text) continue;
    const needle = escapeHtmlText(seg.text).replace(/<[^>]*>/g, "");
    const at = out.indexOf(needle);
    if (at < 0) continue;
    const before = out.slice(0, at);
    if (/<a\s[^>]*[^>]*$/.test(before)) continue;
    out = `${before}<a href="${escapeHtmlText(seg.href)}">${needle}</a>${out.slice(at + needle.length)}`;
  }
  return out;
}

/** True when a native SlideKit display default equals the value we invented for an absent .ppjs field. */
function isInheritedDefault(defaults: Record<string, unknown> | undefined, key: string, value: unknown): boolean {
  return defaults !== undefined && Object.prototype.hasOwnProperty.call(defaults, key) && defaults[key] === value;
}

/** PNG/JPEG intrinsic dimensions from a data URI header (no full decode). */
function imageDataSize(dataUri: string): { width: number; height: number } | null {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUri);
  if (!m) return null;
  const bin = Buffer.from(m[2], "base64");
  if (m[1] === "png" && bin.length > 24 && bin.readUInt32BE(12) === 0x49484452) {
    return { width: bin.readUInt32BE(16), height: bin.readUInt32BE(20) };
  }
  if (m[1] === "jpeg") {
    let off = 2;
    while (off + 9 < bin.length) {
      if (bin[off] !== 0xff) { off++; continue; }
      const marker = bin[off + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { off += 2; continue; }
      const len = bin.readUInt16BE(off + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: bin.readUInt16BE(off + 7), height: bin.readUInt16BE(off + 5) };
      }
      off += 2 + len;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// .ppjs inline html → Tiptap tree
// ---------------------------------------------------------------------------

type TiptapMark = { type: string; attrs?: Record<string, unknown> };
type TiptapNode = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: TiptapMark[]; content?: TiptapNode[] };

interface Run {
  text: string;
  marks: TiptapMark[];
}

function markKey(marks: TiptapMark[]): string {
  return marks.map((m) => `${m.type}:${JSON.stringify(m.attrs ?? {})}`).join("|");
}

function mergeRuns(runs: Run[]): TiptapNode[] {
  const nodes: TiptapNode[] = [];
  for (const run of runs) {
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type === "text" && prev.marks && markKey(prev.marks) === markKey(run.marks)) {
      prev.text += run.text;
    } else {
      nodes.push({ type: "text", text: run.text, ...(run.marks.length ? { marks: run.marks } : {}) });
    }
  }
  return nodes.filter((n) => (n.text ?? "").length > 0);
}

/** Convert the sanitized inline subset to a single-paragraph Tiptap doc. */
export function htmlToTiptap(html: string, warnings: string[], where: string): TiptapNode {
  const runs: (Run | { br: true })[] = [];
  interface OpenTag {
    name: string;
    addedMarks: TiptapMark[];
  }
  const openTags: OpenTag[] = [];
  const currentMarks = (): TiptapMark[] => openTags.flatMap((t) => t.addedMarks);
  let i = 0;
  let text = "";
  const flush = () => {
    if (text) runs.push({ text, marks: currentMarks() });
    text = "";
  };
  const warnSpanStyle = (prop: string) => warnings.push(`${where}: span style ${prop} is approximated/dropped`);

  while (i < html.length) {
    if (html[i] === "<") {
      const end = html.indexOf(">", i);
      if (end === -1) { text += html[i]; i++; continue; }
      const tag = html.slice(i + 1, end);
      i = end + 1;
      const closing = tag.startsWith("/");
      const rawName = (closing ? tag.slice(1) : tag).trim().toLowerCase();
      const name = /^([a-z0-9]+)/.exec(rawName)?.[1] ?? rawName;
      flush();
      if (closing) {
        const idx = openTags.map((t) => t.name).lastIndexOf(name);
        if (idx !== -1) openTags.splice(idx, openTags.length - idx);
        continue;
      }
      switch (name) {
        case "br":
          runs.push({ br: true });
          break;
        case "b":
          openTags.push({ name, addedMarks: [{ type: "bold", attrs: {} }] });
          break;
        case "i":
          openTags.push({ name, addedMarks: [{ type: "italic", attrs: {} }] });
          break;
        case "u":
          openTags.push({ name, addedMarks: [{ type: "underline", attrs: {} }] });
          break;
        case "s":
          openTags.push({ name, addedMarks: [] });
          warnings.push(`${where}: strikethrough <s> has no SlideKit mark; rendered as plain text`);
          break;
        case "code":
          openTags.push({ name, addedMarks: [{ type: "textStyle", attrs: { fontFamily: "Courier New" } }] });
          warnings.push(`${where}: <code> approximated as monospace textStyle`);
          break;
        case "a":
          // SlideKit's Tiptap validator only allows bold/italic/underline/textStyle
          // marks, so a text hyperlink cannot be a mark. Plain text enters the
          // editor; exact <a href> spans ride in the sidecar and are re-applied
          // by fromSlideKit (see ppjsLinkSegments).
          openTags.push({ name, addedMarks: [] });
          break;
        case "span": {
          const attrs: Record<string, unknown> = {};
          const attrsMatch = /style\s*=\s*"([^"]*)"/i.exec(tag);
          if (attrsMatch) {
            for (const decl of attrsMatch[1].split(";")) {
              const dm = /^\s*([\w-]+)\s*:\s*(.+?)\s*$/.exec(decl);
              if (!dm) continue;
              const [, prop, value] = dm;
              if (prop.toLowerCase() === "color") {
                const c = sanitizeColor(value, "#000000", warnings, where);
                if (/^#[0-9a-fA-F]{6}$/.test(c)) attrs.color = c;
              } else if (prop.toLowerCase() === "font-size") {
                const fm = /^([\d.]+)\s*px$/.exec(value);
                if (fm) {
                  const pt = Math.min(256, Math.max(1, round2(parseFloat(fm[1]) * PX_TO_PT)));
                  attrs.fontSize = `${pt}pt`;
                } else warnSpanStyle(`font-size: ${value}`);
              } else {
                warnSpanStyle(`${prop}: ${value}`);
              }
            }
          }
          openTags.push({ name, addedMarks: Object.keys(attrs).length > 0 ? [{ type: "textStyle", attrs }] : [] });
          break;
        }
        default:
          warnings.push(`${where}: unexpected tag <${name}> kept as text`);
          text += `<${tag}>`;
          break;
      }
    } else {
      text += html[i];
      i++;
    }
  }
  flush();

  // split runs at <br> into paragraphs? SlideKit hardBreak keeps one paragraph.
  const content: TiptapNode[] = [];
  let pending: Run[] = [];
  for (const run of runs) {
    if ("br" in run) {
      content.push(...mergeRuns(pending));
      content.push({ type: "hardBreak" });
      pending = [];
    } else {
      pending.push(run);
    }
  }
  content.push(...mergeRuns(pending));
  // hardBreaks must not be trailing
  while (content.length > 0 && content[content.length - 1].type === "hardBreak") content.pop();
  return { type: "doc", content: [{ type: "paragraph", content }] };
}

// ---------------------------------------------------------------------------
// Tiptap tree → .ppjs inline html
// ---------------------------------------------------------------------------

export function tiptapToHtml(doc: TiptapNode, warnings: string[], where: string): string {
  const out: string[] = [];
  const renderInline = (nodes: TiptapNode[] | undefined, marks: TiptapMark[]) => {
    for (const node of nodes ?? []) {
      const markList = [...marks, ...(node.marks ?? [])];
      if (node.type === "text") {
        const text = escapeHtmlText(node.text ?? "");
        let html = text;
        for (const mark of markList) {
          if (mark.type === "bold") html = `<b>${html}</b>`;
          else if (mark.type === "italic") html = `<i>${html}</i>`;
          else if (mark.type === "underline") html = `<u>${html}</u>`;
          else if (mark.type === "textStyle") {
            const attrs = mark.attrs ?? {};
            const style: string[] = [];
            if (typeof attrs.color === "string") style.push(`color: ${attrs.color}`);
            if (typeof attrs.fontSize === "string") {
              const pt = parseFloat(attrs.fontSize);
              if (isFiniteNumber(pt)) style.push(`font-size: ${round2(pt * PT_TO_PX)}px`);
            }
            if (typeof attrs.fontFamily === "string" && attrs.fontFamily === "Courier New") {
              // approximate <code> back
              html = `<code>${html}</code>`;
              continue;
            }
            if (style.length > 0) html = `<span style="${style.join("; ")}">${html}</span>`;
          }
        }
        out.push(html);
      } else if (node.type === "hardBreak") {
        out.push("<br>");
      } else if (node.type === "paragraph") {
        renderInline(node.content, markList);
      } else if (node.type === "bulletList" || node.type === "orderedList" || node.type === "listItem") {
        warnings.push(`${where}: list node <${node.type}> flattened into lines`);
        renderInline(node.content, marks);
        out.push("<br>");
      } else {
        warnings.push(`${where}: unsupported rich-text node <${node.type}> dropped`);
      }
    }
  };
  renderInline(doc.content, []);
  return out.join("");
}

// ---------------------------------------------------------------------------
// toSlideKit
// ---------------------------------------------------------------------------

export function toSlideKit(doc: PpjsDoc): AdapterResult<SlideKitDeck> {
  const warnings: string[] = [];
  const size = resolveSize(doc);
  const usedIds = new Set<string>();
  const assets: Record<string, SlideKitAsset> = {};

  const deck: SlideKitDeck = {
    schemaVersion: 1,
    title: typeof doc.title === "string" ? doc.title.slice(0, 500) : "未命名演示文稿",
    width: size.width,
    height: size.height,
    slides: [],
    assets,
  };

  // doc-level sidecar (everything SlideKit does not own)
  const knownDocKeys = new Set([
    "format", "version", "docId", "title", "ratio", "size", "theme",
    "meta", "assets", "fonts", "motionTokens", "slides",
  ]);
  const extras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) {
    if (!knownDocKeys.has(k)) extras[k] = v;
  }
  deck.ppjs = {
    format: doc.format,
    version: doc.version,
    docId: doc.docId,
    ratio: doc.ratio,
    theme: doc.theme,
    meta: doc.meta,
    fonts: doc.fonts,
    motionTokens: doc.motionTokens,
    extras,
  };

  const uniqueId = (base: string): string => {
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let n = 1;
    while (usedIds.has(`${base}@${n}`)) n++;
    const id = `${base}@${n}`;
    usedIds.add(id);
    return id;
  };

  // assets: key → prefixed id (deterministic; avoids collisions with element ids)
  const assetIdOf = (key: string): string => uniqueId(`ppjsAsset-${key}`);

  doc.slides.forEach((slide, si) => {
    const deckSlide: SlideKitSlide = {
      id: uniqueId(slide.id),
      name: typeof slide.name === "string" && slide.name.length > 0 ? slide.name : `幻灯片 ${si + 1}`,
      background: sanitizeColor(slide.background, "#ffffff", warnings, `slides[${si}].background`),
      elements: [],
    };
    if (slide.background !== deckSlide.background) {
      deckSlide.ppjsBackground = slide.background;
    }
    // SlideKit requires a concrete background; remember which display defaults
    // were invented so fromSlideKit does not invent fields in the .ppjs.
    if (slide.background === undefined) {
      deckSlide.ppjsNativeDefaults = { background: deckSlide.background };
    }
    // .ppjs-only slide fields pass through (validator ignores unknown fields)
    for (const [k, v] of Object.entries(slide)) {
      if (k === "id" || k === "name" || k === "background" || k === "elements") continue;
      deckSlide[k] = v;
    }

    slide.elements.forEach((el, ei) => {
      const where = `slides[${si}].elements[${ei}]`;
      const deckId = uniqueId(el.id);
      const base: SlideKitElement = {
        id: deckId,
        // Step 2 will map table/chart/media/svg explicitly; cast keeps the
        // compile green until the extension path is decided against SlideKit.
        type: el.type as SlideKitElement["type"],
        x: isFiniteNumber(el.x) ? el.x : 0,
        y: isFiniteNumber(el.y) ? el.y : 0,
        width: isFiniteNumber(el.w) ? el.w : 100,
        height: isFiniteNumber(el.h) ? el.h : 100,
        rotation: isFiniteNumber(el.rotation) ? el.rotation : 0,
        opacity: isFiniteNumber(el.opacity) ? el.opacity : 1,
        locked: false,
      };
      if (deckId !== el.id) base.ppjsId = el.id;
      // SlideKit has no per-element radius field (only the roundRect preset),
      // so carry the exact value including the canonical default 0.
      if (isFiniteNumber(el.radius)) base.ppjsRadius = el.radius;
      const elNativeDefaults: Record<string, unknown> = {};

      if (el.type === "table" || el.type === "chart" || el.type === "media" || el.type === "svg" ||
          el.type === "connector" || el.type === "group") {
        // PATH B (v0.2.0, judged against SlideKit 0.2.0 sources):
        // - vendor document.js:209 `check(['text','shape','image'].includes(element.type),
        //   '不支持的元素类型')` — the element type set is closed;
        // - render.js dispatches rendering by that fixed set; guide.md explicitly
        //   states "unsupported attributes are not an extension protocol" and there
        //   is no custom-renderer registration API → Path A does not exist.
        // Placeholder strategy: transparent rect mirroring geometry, carrying the
        // full original element in ppjsData (unknown fields survive SlideKit's
        // validator/history — verified in v0.1.0). The host paints the real
        // surface over the placeholder node (see src/app/surfaces.ts).
        base.type = "shape";
        base.shape = "rect";
        base.fill = "transparent";
        // SlideKit stroke colors must be #RRGGBB (document.js COLOR regex);
        // strokeWidth 0 keeps it invisible.
        base.stroke = "#000000";
        base.strokeWidth = 0;
        base.ppjsType = el.type;
        base.ppjsData = JSON.parse(JSON.stringify(el)) as Record<string, unknown>;
        deckSlide.elements.push(base);
        return;
      }

      if (el.type === "text") {
        base.content = htmlToTiptap(el.html, warnings, `${where}.html`);
        const themeFont =
          doc.theme && typeof (doc.theme as { fontFamily?: unknown }).fontFamily === "string"
            ? (doc.theme as { fontFamily: string }).fontFamily
            : "Arial";
        base.fontFamily = sanitizeFontFamily(el.fontFamily ?? themeFont, "Arial", warnings, `${where}.fontFamily`);
        if (el.fontFamily === undefined) elNativeDefaults.fontFamily = base.fontFamily;
        if (isFiniteNumber(el.fontSize)) {
          const pt = Math.min(256, Math.max(1, round2(el.fontSize * PX_TO_PT)));
          if (round2(el.fontSize * PX_TO_PT) > 256) warnings.push(`${where}.fontSize clamped to 256pt`);
          base.fontSize = pt;
        } else {
          base.fontSize = 28;
          elNativeDefaults.fontSize = 28;
        }
        base.color = sanitizeColor(el.color, "#202a3a", warnings, `${where}.color`);
        if (el.color === undefined) elNativeDefaults.color = base.color;
        if (el.color !== base.color) base.ppjsColor = el.color;
        const align = el.align === "center" || el.align === "right" ? el.align : "left";
        base.align = align;
        base.valign = el.valign ?? "top";
        if (isFiniteNumber(el.lineHeight)) {
          const lh = Math.min(3, Math.max(0.8, el.lineHeight));
          if (lh !== el.lineHeight) warnings.push(`${where}.lineHeight clamped to ${lh}`);
          base.lineHeight = lh;
        } else {
          base.lineHeight = 1.2;
        }
        // paragraph-level textAlign must live in the Tiptap paragraph attrs
        if (align !== "left") {
          const paragraphs = (base.content as TiptapNode).content ?? [];
          for (const p of paragraphs) {
            if (p.type === "paragraph") p.attrs = { ...(p.attrs ?? {}), textAlign: align };
          }
        }
      } else if (el.type === "image") {
        const src = typeof el.src === "string" ? el.src : "";
        const assetMatch = /^asset:(.+)$/.exec(src);
        const dataUriMatch = /^data:image\/(png|jpeg);base64,/.exec(src);
        let data: string | undefined;
        let assetName = "";
        if (assetMatch && doc.assets && typeof doc.assets[assetMatch[1]] === "string") {
          data = doc.assets[assetMatch[1]];
          assetName = assetMatch[1];
        } else if (dataUriMatch) {
          data = src;
          assetName = String(el.id ?? `inline-${ei}`);
        }
        if (data !== undefined) {
          const dims = imageDataSize(data);
          if (dims) {
            const aid = assetIdOf(assetName);
            assets[aid] = { data, width: dims.width, height: dims.height, name: assetName };
            base.assetId = aid;
            base.fit = el.fit === "contain" ? "contain" : "cover";
            if (el.fit === undefined) elNativeDefaults.fit = base.fit;
            if (el.fit === "fill") warnings.push(`${where}.fit "fill" approximated as "cover"`);
            // Inline data: URI sources are kept verbatim in the sidecar so
            // fromSlideKit restores the original src instead of asset:<key>.
            if (dataUriMatch) base.ppjsSrc = src;
          } else {
            warnings.push(`${where}.src: asset is not an embedded PNG/JPEG; element skipped`);
            return;
          }
        } else {
          warnings.push(`${where}.src: ${JSON.stringify(src.slice(0, 64))} is not an asset: reference; element skipped`);
          return;
        }
      } else if (el.type === "shape") {
        const shape = el.shape === "ellipse" ? "ellipse" : el.shape === "line" ? "line" : "rect";
        // KNOWN APPROXIMATION (v0.1.0 close-out, registered in docs/format.md):
        // rect + radius>0 maps to SlideKit's "roundRect" preset because SlideKit
        // does not parameterize per-corner radius. Round-trip is lossless — the
        // original radius survives in ppjsRadius / el.radius — only the rendered
        // preview uses the preset's fixed corner curvature.
        base.shape = shape === "rect" && isFiniteNumber(el.radius) && el.radius > 0 ? "roundRect" : shape;
        if (shape === "rect" && base.shape === "roundRect") {
          warnings.push(`${where}: rect radius ${el.radius} approximated as roundRect (corner radius is not parameterized in SlideKit)`);
        }
        base.fill = el.fill === "transparent" ? "transparent" : sanitizeColor(el.fill, "#5969d9", warnings, `${where}.fill`);
        if (el.fill !== base.fill) base.ppjsFill = el.fill;
        if (el.fill === undefined) elNativeDefaults.fill = base.fill;
        base.stroke = sanitizeColor(el.stroke, "#000000", warnings, `${where}.stroke`);
        if (el.stroke !== base.stroke) base.ppjsStroke = el.stroke;
        if (el.stroke === undefined) elNativeDefaults.stroke = base.stroke;
        const sw = isFiniteNumber(el.strokeWidth) ? el.strokeWidth : 0;
        if (sw > 30) warnings.push(`${where}.strokeWidth ${sw} clamped to 30`);
        base.strokeWidth = Math.min(30, Math.max(0, sw));
        if (el.strokeWidth === undefined) elNativeDefaults.strokeWidth = base.strokeWidth;
      }

      // unknown .ppjs element fields pass through
      const knownElKeys = new Set(Object.keys(base));
      const ppjsExtras: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(el)) {
        if (!["id", "type", "x", "y", "w", "h", "rotation", "opacity", "radius", "html", "fontSize", "fontFamily", "fontWeight", "color", "align", "valign", "lineHeight", "src", "fit", "shape", "fill", "stroke", "strokeWidth", "link"].includes(k)) {
          ppjsExtras[k] = v;
        }
      }
      // fontWeight / link have no SlideKit counterpart — carry in sidecar
      if (el.type === "text" && isFiniteNumber((el as { fontWeight?: unknown }).fontWeight)) {
        ppjsExtras.fontWeight = (el as { fontWeight: number }).fontWeight;
      }
      if ("link" in el && el.link !== undefined) ppjsExtras.link = el.link;
      if (Object.keys(ppjsExtras).length > 0) base.ppjsExtras = ppjsExtras;
      if (Object.keys(elNativeDefaults).length > 0) base.ppjsNativeDefaults = elNativeDefaults;
      if (el.type === "text" && typeof el.html === "string") {
        const links = extractLinkSegments(el.html);
        if (links.length > 0) base.ppjsLinkSegments = links;
      }
      void knownElKeys;

      deckSlide.elements.push(base);
    });

    deck.slides.push(deckSlide);
  });

  return { value: deck, warnings };
}

// ---------------------------------------------------------------------------
// fromSlideKit
// ---------------------------------------------------------------------------

export function fromSlideKit(deck: SlideKitDeck): AdapterResult<PpjsDoc> {
  const warnings: string[] = [];
  const sidecar: PpjsSidecar = deck.ppjs ?? {
    format: "spower/slides",
    version: 1,
    docId: mintDocId(),
    ratio: deck.width / deck.height === 4 / 3 ? "4:3" : "16:9",
    theme: undefined,
    meta: undefined,
    fonts: undefined,
    motionTokens: undefined,
    extras: {},
  };

  const doc = {
    format: "spower/slides",
    version: 1,
    docId: sidecar.docId,
    title: typeof deck.title === "string" ? deck.title : "未命名演示文稿",
    ratio: (sidecar.ratio === "16:9" || sidecar.ratio === "4:3" || sidecar.ratio === "custom" ? sidecar.ratio : "16:9") as PpjsDoc["ratio"],
    size: { width: deck.width, height: deck.height },
    slides: [],
  } as unknown as PpjsDoc;
  if (sidecar.theme !== undefined) doc.theme = sidecar.theme as PpjsDoc["theme"];
  if (sidecar.meta !== undefined) doc.meta = sidecar.meta as PpjsDoc["meta"];
  if (sidecar.fonts !== undefined) doc.fonts = sidecar.fonts as PpjsDoc["fonts"];
  if (sidecar.motionTokens !== undefined) doc.motionTokens = sidecar.motionTokens as PpjsDoc["motionTokens"];
  for (const [k, v] of Object.entries(sidecar.extras ?? {})) doc[k] = v;
  if (doc.theme === undefined) {
    doc.theme = { background: "#101418", color: "#F2F0EA", accent: "#FF9E8A", fontFamily: "DengXian, SimSun, sans-serif" };
  }
  if (doc.meta === undefined) doc.meta = {};
  if (doc.fonts === undefined) doc.fonts = [];
  if (doc.motionTokens === undefined) doc.motionTokens = { fast: 300, normal: 600, slow: 1200 };

  // assets back-map: ppjsAsset-<key> → key. Assets created only to display
  // inline data: URI images (ppjsSrc) are not part of the .ppjs assets table.
  const inlineAssetIds = new Set<string>();
  for (const s of deck.slides) {
    for (const el of s.elements) {
      if (typeof el.ppjsSrc === "string" && typeof el.assetId === "string") inlineAssetIds.add(el.assetId);
    }
  }
  const ppjsAssets: Record<string, string> = {};
  for (const [aid, asset] of Object.entries(deck.assets ?? {})) {
    if (inlineAssetIds.has(aid)) continue;
    const key = aid.startsWith("ppjsAsset-") ? aid.slice("ppjsAsset-".length) : aid;
    ppjsAssets[key] = asset.data;
  }
  if (Object.keys(ppjsAssets).length > 0) doc.assets = ppjsAssets;
  else doc.assets = {};

  deck.slides.forEach((slide, si) => {
    const usedElIds = new Set<string>();
    const slideDefaults = (slide.ppjsNativeDefaults && typeof slide.ppjsNativeDefaults === "object"
      ? slide.ppjsNativeDefaults : undefined) as Record<string, unknown> | undefined;
    const slideBackground = typeof slide.ppjsBackground === "string" ? slide.ppjsBackground : slide.background;
    const ppjsSlide: Slide = {
      id: typeof slide.ppjsId === "string" ? slide.ppjsId : slide.id,
      name: slide.name,
      background: slideBackground,
      elements: [],
      steps: [],
    };
    for (const [k, v] of Object.entries(slide)) {
      if (["id", "name", "background", "elements", "ppjsId", "ppjsBackground", "ppjsNativeDefaults"].includes(k)) continue;
      if (k === "steps" && Array.isArray(v)) {
        ppjsSlide.steps = v as Slide["steps"];
        continue;
      }
      if (k === "ppjsExtras") continue;
      ppjsSlide[k] = v;
    }
    // Do not invent fields the source .ppjs never had; if the user changed the
    // background in the editor, slideBackground differs from the default and
    // is kept as a real edit.
    const slideOut = ppjsSlide as unknown as Record<string, unknown>;
    if (slide.ppjsBackground === undefined && isInheritedDefault(slideDefaults, "background", slideBackground)) {
      delete slideOut.background;
    }
    if (!Array.isArray(slide.steps)) delete slideOut.steps;

    slide.elements.forEach((el, ei) => {
      const where = `slides[${si}].elements[${ei}]`;
      const extras = (el.ppjsExtras ?? {}) as Record<string, unknown>;
      const nativeDefaults = (el.ppjsNativeDefaults && typeof el.ppjsNativeDefaults === "object"
        ? el.ppjsNativeDefaults : undefined) as Record<string, unknown> | undefined;
      const keep = (key: string, value: unknown): unknown =>
        isInheritedDefault(nativeDefaults, key, value) ? undefined : value;
      const setKeep = (key: string, value: unknown): void => {
        if (value !== undefined) pe[key] = value;
      };
      const pe: Record<string, unknown> = {
        id: typeof el.ppjsId === "string" ? el.ppjsId : el.id,
        type: el.type,
        x: el.x,
        y: el.y,
        w: el.width,
        h: el.height,
        rotation: el.rotation ?? 0,
        opacity: el.opacity ?? 1,
      };
      usedElIds.add(String(pe.id));
      pe.radius = typeof el.ppjsRadius === "number" ? el.ppjsRadius : isFiniteNumber(el.radius) ? el.radius : 0;

      // PATH B restore: placeholder shape → original extended element
      const ppjsType = (el as { ppjsType?: unknown }).ppjsType;
      if (ppjsType === "table" || ppjsType === "chart" || ppjsType === "media" || ppjsType === "svg" ||
          ppjsType === "connector" || ppjsType === "group") {
        // the placeholder claimed its deck id above; the restored element IS
        // the same logical element — release the claim before minting.
        usedElIds.delete(String(pe.id));
        const data = (el as { ppjsData?: unknown }).ppjsData;
        if (data !== null && typeof data === "object" && !Array.isArray(data)) {
          const restored = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
          // mirror live geometry (user may have moved/resized the placeholder)
          restored.x = el.x;
          restored.y = el.y;
          restored.w = el.width;
          restored.h = el.height;
          restored.rotation = el.rotation ?? 0;
          restored.opacity = el.opacity ?? 1;
          // editor duplicates mint fresh deck ids; keep .ppjs ids unique
          const origId = typeof restored.id === "string" ? restored.id : el.id;
          if (usedElIds.has(origId)) {
            let n = 1;
            while (usedElIds.has(`${origId}@${n}`)) n++;
            restored.id = `${origId}@${n}`;
            warnings.push(`${where}: duplicated extended element minted id "${restored.id}"`);
          } else {
            restored.id = origId;
          }
          usedElIds.add(String(restored.id));
          pe.id = restored.id;
          pe.type = ppjsType;
          for (const [k, v] of Object.entries(restored)) {
            if (k === "id" || k === "type" || k === "x" || k === "y" || k === "w" || k === "h" || k === "rotation" || k === "opacity") continue;
            pe[k] = v;
          }
          ppjsSlide.elements.push(pe as unknown as PpjsElement);
          return;
        }
        warnings.push(`${where}: placeholder has no ppjsData; element skipped`);
        return;
      }

      if (el.type === "text") {
        let html = tiptapToHtml(el.content as TiptapNode, warnings, `${where}.content`);
        if (Array.isArray(el.ppjsLinkSegments)) html = restoreLinkSegments(html, el.ppjsLinkSegments as LinkSegment[]);
        pe.html = html;
        // Native display defaults invented by toSlideKit are omitted unless the
        // user changed them in the editor (checked via ppjsNativeDefaults).
        setKeep("fontFamily", keep("fontFamily", typeof el.fontFamily === "string" ? el.fontFamily : undefined));
        // nativeDefaults.fontSize is stored in SlideKit pt; compare before px conversion
        setKeep("fontSize", isFiniteNumber(el.fontSize) && !isInheritedDefault(nativeDefaults, "fontSize", el.fontSize)
          ? round2(el.fontSize * PT_TO_PX) : undefined);
        setKeep("color", typeof el.ppjsColor === "string" ? el.ppjsColor : keep("color", el.color));
        // align: prefer paragraph attrs, else element-level
        const p0 = (el.content as TiptapNode | undefined)?.content?.[0];
        const align = (p0?.attrs?.textAlign as string | undefined) ?? el.align;
        pe.align = align === "center" || align === "right" || align === "left" ? align : "left";
        pe.valign = typeof el.valign === "string" ? el.valign : "top";
        pe.lineHeight = isFiniteNumber(el.lineHeight) ? el.lineHeight : 1.2;
        if (isFiniteNumber(extras.fontWeight)) pe.fontWeight = extras.fontWeight;
        if (extras.link !== undefined) pe.link = extras.link;
      } else if (el.type === "image") {
        const aid = typeof el.assetId === "string" ? el.assetId : "";
        const key = aid.startsWith("ppjsAsset-") ? aid.slice("ppjsAsset-".length) : aid;
        pe.src = typeof el.ppjsSrc === "string" ? el.ppjsSrc : `asset:${key}`;
        setKeep("fit", keep("fit", el.fit === "contain" ? "contain" : "cover"));
      } else if (el.type === "shape") {
        pe.shape = el.shape === "ellipse" ? "ellipse" : el.shape === "line" ? "line" : "rect";
        setKeep("fill", typeof el.ppjsFill === "string" ? el.ppjsFill : keep("fill", el.fill));
        setKeep("stroke", typeof el.ppjsStroke === "string" ? el.ppjsStroke : keep("stroke", el.stroke));
        setKeep("strokeWidth", keep("strokeWidth", isFiniteNumber(el.strokeWidth) ? el.strokeWidth : 0));
      }

      for (const [k, v] of Object.entries(extras)) {
        if (k === "fontWeight" || k === "link") continue;
        pe[k] = v;
      }

      ppjsSlide.elements.push(pe as unknown as PpjsElement);
    });

    doc.slides.push(ppjsSlide);
  });

  return { value: doc, warnings };
}

// ---------------------------------------------------------------------------
// Linear rescale (Step 5): scale geometry against the canvas height ratio
// ---------------------------------------------------------------------------

/**
 * Scale every numeric `fontSize` leaf inside an ECharts-shaped option tree
 * by `factor` (linear-scaling iron rule; other option values are untouched).
 */
function scaleOptionFontSizes(option: unknown, factor: number): unknown {
  if (Array.isArray(option)) return option.map((v) => scaleOptionFontSizes(v, factor));
  if (option === null || typeof option !== "object") return option;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(option as Record<string, unknown>)) {
    if (k === "fontSize" && isFiniteNumber(v)) {
      out[k] = round2(v * factor);
    } else {
      out[k] = scaleOptionFontSizes(v, factor);
    }
  }
  return out;
}

export function rescalePpjs(doc: PpjsDoc, targetSize: { width: number; height: number }): PpjsDoc {
  const current = resolveSize(doc);
  const factor = current.height > 0 ? targetSize.height / current.height : 1;
  const scaleNum = (v: unknown, keepInt = true): number => {
    const n = round2((v as number) * factor);
    return keepInt ? Math.round(n) : n;
  };

  const scaleElement = (el: PpjsElement): PpjsElement => {
    const out: Record<string, unknown> = { ...el };
    out.x = scaleNum(el.x);
    out.y = scaleNum(el.y);
    out.w = Math.max(1, scaleNum(el.w));
    out.h = Math.max(1, scaleNum(el.h));
    if (isFiniteNumber((el as { radius?: unknown }).radius)) out.radius = scaleNum((el as { radius: number }).radius);
    if (el.type === "text") {
      const t = el as PpjsElement & { fontSize?: number };
      if (isFiniteNumber(t.fontSize)) out.fontSize = round2(t.fontSize * factor);
    }
    if (el.type === "shape") {
      const s = el as PpjsElement & { strokeWidth?: number };
      if (isFiniteNumber(s.strokeWidth) && s.strokeWidth > 0) out.strokeWidth = Math.max(1, scaleNum(s.strokeWidth));
    }
    if (el.type === "table") {
      // column widths live in the canvas coordinate space -> scale linearly
      const t = el as PpjsElement & { columns?: Array<{ w: number; [k: string]: unknown }> };
      if (Array.isArray(t.columns)) {
        out.columns = t.columns.map((c) => ({ ...c, w: Math.max(1, scaleNum(c.w)) }));
      }
    }
    if (el.type === "chart") {
      // chart option is ECharts-shaped: scale fontSize leaves linearly
      const c = el as PpjsElement & { option?: Record<string, unknown> };
      if (c.option && typeof c.option === "object") {
        out.option = scaleOptionFontSizes(c.option, factor);
      }
    }
    return out as PpjsElement;
  };

  const scaleAction = (a: PpjsAction): PpjsAction => {
    const out: Record<string, unknown> = { ...a };
    if (isFiniteNumber((a as { dx?: unknown }).dx)) out.dx = round2((a as { dx: number }).dx * factor);
    if (isFiniteNumber((a as { dy?: unknown }).dy)) out.dy = round2((a as { dy: number }).dy * factor);
    // motionPath: `path` points are RELATIVE (0.0–1.0 slide coordinates) —
    // dimensionless, so they do NOT scale; durations never scale either.
    if (Array.isArray((a as unknown as { path?: unknown }).path)) out.path = (a as unknown as { path: unknown }).path;
    if ((a.type === "parallel" || a.type === "sequence") && Array.isArray(a.actions)) {
      out.actions = a.actions.map(scaleAction);
    }
    return out as PpjsAction;
  };

  return {
    ...doc,
    size: { ...targetSize },
    slides: doc.slides.map((s) => ({
      ...s,
      elements: s.elements.map(scaleElement),
      steps: (s.steps ?? []).map((st) => ({
        ...st,
        actions: st.actions.map(scaleAction),
      })),
    })),
  };
}

/** Derive the 4K-baseline size for a ratio (Step 5 / new-document flow). */
export function sizeForRatio(ratio: "16:9" | "4:3", height1080 = false): { width: number; height: number } {
  const base = RATIO_SIZES[ratio];
  return height1080 ? { width: base.width / 2, height: base.height / 2 } : { ...base };
}
