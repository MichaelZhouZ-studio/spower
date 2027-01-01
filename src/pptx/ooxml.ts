/**
 * v0.6.0 Step 2: OOXML (ECMA-376) element builders/parsers for .ppjs ↔ PPTX.
 * Pure data, zero dependencies. Geometry uses a uniform 2160-basis scale:
 * EMU_PER_UNIT = 914400 / 288 = 3175 (2160 units = 7.5 inches = 540pt),
 * so 16:9 (3840×2160) → 12192000×6858000 EMU, 4:3 (2880×2160) → 9144000×6858000.
 */

import { xmlAttrEscape, xmlDecode, xmlEscape, type FidelityLedger } from "./ledger";
import { cropToSrcRect, gradientCss } from "../features";

export const EMU_PER_UNIT = 3175;
export const PT_PER_UNIT = 0.25;
export const nsA = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const nsR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const nsP = "http://schemas.openxmlformats.org/presentationml/2006/main";

export function emu(units: number): number {
  return Math.round(Number(units || 0) * EMU_PER_UNIT);
}
export function unitsFromEmu(value: number): number {
  return Math.round(value / EMU_PER_UNIT);
}
export function szFromFontSize(fontSize: number): number {
  return Math.round(fontSize * PT_PER_UNIT * 100); // hundredths of a point
}
export function fontSizeFromSz(sz: number): number {
  return Math.round((sz / 100) / PT_PER_UNIT);
}
export function rgb(value: unknown, fallback = "000000"): string {
  const s = typeof value === "string" ? value.trim() : "";
  const m = /^#?([0-9a-fA-F]{6})$/.exec(s);
  return m ? m[1].toUpperCase() : fallback;
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** v0.7.0: internal slide link from `<a href="#slideId">`. */
  link?: string;
}

/** Flatten the .ppjs sanitized inline HTML subset into paragraphs of styled runs. */
export function htmlToParagraphs(html: string): TextRun[][] {
  const src = String(html ?? "");
  const paragraphs: TextRun[][] = [[]];
  const stack: Array<{ tag: string; style: Partial<TextRun> }> = [];
  let i = 0;
  const current = (): Partial<TextRun> => {
    const out: Partial<TextRun> = {};
    for (const s of stack) Object.assign(out, s.style);
    return out;
  };
  const pushText = (text: string) => {
    if (!text) return;
    const decoded = xmlDecode(text.replace(/&nbsp;/g, " "));
    const last = paragraphs[paragraphs.length - 1];
    const style = current();
    const prev = last[last.length - 1];
    if (prev && JSON.stringify({ ...prev, text: "" }) === JSON.stringify({ ...style, text: "" })) {
      prev.text += decoded;
    } else {
      last.push({ text: decoded, ...style });
    }
  };
  while (i < src.length) {
    if (src[i] === "<") {
      const end = src.indexOf(">", i);
      if (end < 0) { pushText(src.slice(i)); break; }
      const raw = src.slice(i + 1, end).trim();
      const close = raw.startsWith("/");
      const tag = (close ? raw.slice(1) : raw.split(/[\s/]/)[0]).toLowerCase();
      const selfClose = raw.endsWith("/");
      if (close) {
        for (let k = stack.length - 1; k >= 0; k--) {
          if (stack[k].tag === tag) { stack.splice(k, 1); break; }
        }
      } else if (tag === "br") {
        paragraphs.push([]);
      } else if (["p", "div", "h1", "h2", "li", "ul", "ol"].includes(tag)) {
        if (paragraphs[paragraphs.length - 1].length > 0) paragraphs.push([]);
        if (tag === "h1" || tag === "h2") stack.push({ tag, style: { bold: true } });
      } else if (tag === "b" || tag === "strong") stack.push({ tag: "b", style: { bold: true } });
      else if (tag === "i" || tag === "em") stack.push({ tag: "i", style: { italic: true } });
      else if (tag === "u") stack.push({ tag: "u", style: { underline: true } });
      else if (tag === "s" || tag === "strike") stack.push({ tag: "s", style: { strike: true } });
      else if (tag === "code") stack.push({ tag: "code", style: { code: true } });
      else if (tag === "a") {
        const href = /href="#([^"]+)"/.exec(raw)?.[1];
        stack.push({ tag: "a", style: { ...(href ? { link: href } : {}), underline: true } });
      }
      if (!close && !selfClose && !["br", "p", "div", "h1", "h2", "li", "ul", "ol", "b", "strong", "i", "em", "u", "s", "strike", "code", "a"].includes(tag)) {
        stack.push({ tag, style: {} });
      }
      i = end + 1;
    } else {
      const next = src.indexOf("<", i);
      pushText(next < 0 ? src.slice(i) : src.slice(i, next));
      i = next < 0 ? src.length : next;
    }
  }
  return paragraphs.filter((p, idx) => p.length > 0 || idx === paragraphs.length - 1);
}

export interface TextBodyStyle {
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;
  color?: string;
  align?: string;
  /** v0.7.0 additive paragraph / autofit / list fields. */
  indent?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  list?: { type: "bullet" | "number"; start?: number };
  autofit?: "none" | "shrink" | "overflow";
}

export function textBodyXml(html: string, style: TextBodyStyle = {}, linkRels?: Record<string, string>): string {
  const anchor = style.align === "center" ? "ctr" : style.align === "right" ? "r" : "t";
  const algn = style.align === "center" ? "ctr" : style.align === "right" ? "r" : "l";
  const paragraphs = htmlToParagraphs(html);
  const extraPPr = (style.indent ? ` marL="${emu(style.indent)}" indent="${emu(style.indent)}"` : "") +
    (style.spaceBefore ? `<a:spcBef><a:spcPts val="${Math.round(style.spaceBefore * PT_PER_UNIT * 100)}"/></a:spcBef>` : "") +
    (style.spaceAfter ? `<a:spcAft><a:spcPts val="${Math.round(style.spaceAfter * PT_PER_UNIT * 100)}"/></a:spcAft>` : "") +
    (style.list?.type === "bullet" ? '<a:buChar char="•"/>' : style.list?.type === "number"
      ? `<a:buAutoNum type="arabicPeriod" startAt="${style.list.start ?? 1}"/>` : "");
  const pXml = paragraphs.map((runs, pi) => {
    const rXml = runs.map((r) => {
      const b = r.bold || (style.fontWeight ?? 400) >= 600 ? ' b="1"' : "";
      const i = r.italic ? ' i="1"' : "";
      const u = r.underline ? ' u="sng"' : "";
      const s = r.strike ? ' strike="sngStrike"' : "";
      const sz = style.fontSize ? ` sz="${szFromFontSize(style.fontSize)}"` : "";
      const latin = style.fontFamily ? `<a:latin typeface="${xmlAttrEscape(style.fontFamily.split(",")[0].trim())}"/>` : "";
      const color = rgb(r.code ? "#ED7D31" : style.color, "000000");
      const rid = r.link ? linkRels?.[r.link] : undefined;
      const hlink = rid ? `<a:hlinkClick r:id="${rid}" action="ppaction://hlinksldjump"/>` : "";
      return `<a:r><a:rPr lang="zh-CN"${sz}${b}${i}${u}${s} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${latin}${hlink}</a:rPr><a:t>${xmlEscape(r.text)}</a:t></a:r>`;
    }).join("");
    return `<a:p><a:pPr algn="${algn}"${pi === 0 ? extraPPr : ""}/>${rXml}<a:endParaRPr lang="zh-CN"/></a:p>`;
  }).join("");
  const bodyPrExtra = style.autofit === "shrink" ? "<a:normAutofit/>" : "";
  return `<a:bodyPr anchor="${anchor}" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0">${bodyPrExtra}</a:bodyPr><a:lstStyle/>${pXml || `<a:p><a:endParaRPr lang="zh-CN"/></a:p>`}`;
}

export function gradFillXml(g: unknown): string {
  const stops = (g && typeof g === "object" && Array.isArray((g as { stops?: unknown }).stops)
    ? (g as { stops: Array<{ at?: number; color?: string }> }).stops : []) as Array<{ at?: number; color?: string }>;
  if (stops.length < 2) return "<a:noFill/>";
  const gs = stops.map((s) => `<a:gs pos="${Math.round(Math.min(1, Math.max(0, Number(s.at ?? 0))) * 100000)}"><a:srgbClr val="${rgb(s.color, "ED7D31")}"/></a:gs>`).join("");
  const angle = Math.round(((Number((g as { angle?: number }).angle ?? 135)) * 60000));
  return `<a:gradFill rotWithShape="1"><a:gsLst>${gs}</a:gsLst><a:lin ang="${angle}" scaled="1"/></a:gradFill>`;
}
function prstDashVal(dash: unknown): string | null {
  return dash === "dash" ? "dash" : dash === "dot" ? "sysDot" : dash === "longDash" ? "lgDash" : null;
}
/** v0.7.0: arrow heads on shapes/connectors → <a:headEnd>/<a:tailEnd>. */
function arrowHeadXml(arrow: unknown): string {
  return arrow === "both" ? '<a:headEnd type="triangle"/><a:tailEnd type="triangle"/>'
    : arrow === "end" ? '<a:tailEnd type="triangle"/>' : "";
}
function cellBorderXml(border: unknown): string {
  if (typeof border !== "string") return "";
  const m = /#([0-9a-fA-F]{6})/.exec(border);
  if (!m) return "";
  const c = m[1].toUpperCase();
  return ["lnL", "lnR", "lnT", "lnB"].map((t) =>
    `<a:${t} w="9525"><a:solidFill><a:srgbClr val="${c}"/></a:solidFill></a:${t}>`).join("");
}

export function xfrmXml(x: number, y: number, w: number, h: number, rotation = 0): string {
  const rot = rotation ? ` rot="${Math.round(rotation * 60000)}"` : "";
  return `<a:xfrm${rot}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`;
}

export function nvPrXml(id: number, name: string, hlink = "", hidden = false): string {
  return `<p:cNvPr id="${id}" name="${xmlAttrEscape(name)}"${hidden ? ' hidden="1"' : ""}${hlink ? `>${hlink}</p:cNvPr>` : "/>"}`;
}

export interface MediaPart {
  name: string;
  data: Buffer;
  relType: string;
  ext: string;
  /** Owning shape id (used to bind media relationships inside groups). */
  shapeId: number;
}

export interface ElementBuild {
  xml: string;
  media: MediaPart[];
  shapeId: number;
}

/** v0.7.0: contextual link relationships and child shape-id allocation for groups. */
export interface ElementBuildOptions {
  linkRels?: Record<string, string>;
  nextShapeId?: () => number;
}

const REL_IMAGE = `${nsR}/image`;
const REL_VIDEO = `${nsR}/video`;
const REL_AUDIO = `${nsR}/audio`;

export function parseDataUri(src: string): { ext: string; data: Buffer } | null {
  const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(src ?? "").trim());
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const extMap: Record<string, string> = {
    "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif",
    "image/webp": "webp", "image/bmp": "bmp", "image/svg+xml": "svg",
    "video/mp4": "mp4", "video/webm": "webm", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav",
  };
  return { ext: extMap[mime] ?? "bin", data: Buffer.from(m[2].replace(/\s/g, ""), "base64") };
}

export function buildElementXml(
  el: Record<string, unknown>,
  shapeId: number,
  ledger: FidelityLedger,
  source: string,
  assets?: Record<string, unknown>,
  opts?: ElementBuildOptions,
): ElementBuild {
  const linkRels = opts?.linkRels;
  const hlinkXml = (() => {
    const sid = el.link && typeof el.link === "object" ? String((el.link as { slideId?: unknown }).slideId ?? "") : "";
    const rid = sid ? linkRels?.[sid] : undefined;
    return rid ? `<a:hlinkClick r:id="${rid}" action="ppaction://hlinksldjump"/>` : "";
  })();
  if (hlinkXml) ledger.add("NATIVE_LINK", "carried", source, "element link → <a:hlinkClick> (internal slide jump)");
  const resolveUri = (v: unknown): string => {
    const s = String(v ?? "");
    if (!s.startsWith("asset:")) return s;
    const hit = assets?.[s.slice(6)];
    return typeof hit === "string" ? hit : (hit && typeof hit === "object" ? String((hit as Record<string, unknown>).src ?? "") : "");
  };
  const media: MediaPart[] = [];
  const x = Number(el.x ?? 0), y = Number(el.y ?? 0), w = Number(el.w ?? 0), h = Number(el.h ?? 0);
  const rot = Number(el.rotation ?? 0);
  const type = String(el.type ?? "");
  const name = String(el.id ?? `el${shapeId}`);

  if (type === "text") {
    const style: TextBodyStyle = {
      fontSize: typeof el.fontSize === "number" ? el.fontSize : undefined,
      fontFamily: typeof el.fontFamily === "string" ? el.fontFamily : undefined,
      fontWeight: typeof el.fontWeight === "number" ? el.fontWeight : undefined,
      color: typeof el.color === "string" ? el.color : undefined,
      align: typeof el.align === "string" ? el.align : undefined,
      indent: typeof el.indent === "number" ? el.indent : undefined,
      spaceBefore: typeof el.spaceBefore === "number" ? el.spaceBefore : undefined,
      spaceAfter: typeof el.spaceAfter === "number" ? el.spaceAfter : undefined,
      list: el.list as TextBodyStyle["list"],
      autofit: el.autofit as TextBodyStyle["autofit"],
    };
    if (el.indent !== undefined || el.spaceBefore !== undefined || el.spaceAfter !== undefined) {
      ledger.add("NATIVE_PARAGRAPH_EXTRAS", "carried", source, "indent/paragraph spacing → <a:pPr>");
    }
    if (el.list !== undefined) ledger.add("NATIVE_LIST", "carried", source, "bullet/numbered list → <a:buChar>/<a:buAutoNum>");
    if (el.autofit === "shrink") ledger.add("NATIVE_AUTOFIT", "carried", source, "autofit=shrink → <a:normAutofit/>");
    if (/href="#/.test(String(el.html ?? ""))) ledger.add("NATIVE_TEXT_LINK", "carried", `${source}.html`, "inline <a href='#id'> → <a:hlinkClick>");
    ledger.add("NATIVE_TEXT", "carried", source, "text runs → <p:sp><p:txBody>");
    return {
      shapeId, media,
      xml: `<p:sp><p:nvSpPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
        `<p:spPr>${xfrmXml(x, y, w, h, rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
        `<p:txBody>${textBodyXml(String(el.html ?? ""), style, linkRels)}</p:txBody></p:sp>`,
    };
  }

  if (type === "shape") {
    const prst = el.shape === "ellipse" ? "ellipse" : el.shape === "line" ? "line" : "rect";
    const grad = gradientCss(el.fillGradient as never);
    const fill = grad ? gradFillXml(el.fillGradient)
      : el.fill ? `<a:solidFill><a:srgbClr val="${rgb(el.fill, "ED7D31")}"/></a:solidFill>` : "<a:noFill/>";
    const dash = prstDashVal(el.strokeDash);
    const arrows = arrowHeadXml(el.arrowHead);
    if (grad) ledger.add("NATIVE_GRADIENT", "carried", source, "fillGradient → <a:gradFill>");
    if (dash) ledger.add("NATIVE_DASH", "carried", source, "strokeDash → <a:prstDash>");
    if (arrows) ledger.add("NATIVE_ARROW", "carried", source, "arrowHead → <a:headEnd>/<a:tailEnd>");
    const stroke = el.stroke || dash || arrows
      ? `<a:ln w="${emu(Number(el.strokeWidth ?? 2))}"><a:solidFill><a:srgbClr val="${rgb(el.stroke, "000000")}"/></a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ""}${arrows}</a:ln>`
      : "<a:ln><a:noFill/></a:ln>";
    ledger.add("NATIVE_SHAPE", "carried", source, `shape:${prst} → <p:sp><a:prstGeom>`);
    return {
      shapeId, media,
      xml: `<p:sp><p:nvSpPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
        `<p:spPr>${xfrmXml(x, y, w, h, rot)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fill}${stroke}</p:spPr>` +
        `<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`,
    };
  }

  if (type === "image") {
    const parsed = parseDataUri(resolveUri(el.src));
    if (!parsed) {
      ledger.add("DROP_IMAGE_SRC", "dropped", `${source}.src`, "image src is not an embedded data: URI; omitted from PPTX and preserved in raw block");
      ledger.preserveField(`${source}.src`, el.src, "DROP_IMAGE_SRC", "non-data URI preserved verbatim");
      return { shapeId, media, xml: "" };
    }
    const mediaName = `image-${shapeId}.${parsed.ext}`;
    media.push({ name: mediaName, data: parsed.data, relType: REL_IMAGE, ext: parsed.ext, shapeId });
    ledger.add("NATIVE_IMAGE", "carried", source, "data: URI → ppt/media + <p:pic>");
    const cr = cropToSrcRect(el.crop as never);
    const srcRect = cr.l || cr.t || cr.r || cr.b
      ? `<a:srcRect l="${cr.l}" t="${cr.t}" r="${cr.r}" b="${cr.b}"/>` : "";
    if (srcRect) ledger.add("NATIVE_CROP", "carried", `${source}.crop`, "image crop → <a:srcRect> (1/100000 percent)");
    return {
      shapeId, media,
      xml: `<p:pic><p:nvPicPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
        `<p:blipFill><a:blip r:embed="rId${shapeId}"/>${srcRect}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
        `<p:spPr>${xfrmXml(x, y, w, h, rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
    };
  }

  if (type === "table") {
    const cols = (Array.isArray(el.columns) ? el.columns : []) as Array<{ w?: number }>;
    const rows = (Array.isArray(el.rows) ? el.rows : []) as Array<{ cells?: Array<{ html?: string; align?: string }> }>;
    const totalW = cols.reduce((a, c) => a + Number(c.w ?? 0), 0) || w;
    const grid = cols.map((c) => `<a:gridCol w="${emu(Math.round((Number(c.w ?? 0) / (totalW || 1)) * w))}"/>`).join("");
    const rowH = rows.length ? Math.round(h / rows.length) : h;
    const trs = rows.map((row) => {
      const cells = (Array.isArray(row?.cells) ? row.cells : []) as Array<Record<string, unknown>>;
      return `<a:tr h="${emu(rowH)}">` + cols.map((_c, ci) => {
        const cell = cells[ci] ?? { html: "" };
        const span = Number(cell.colSpan ?? 1);
        const rowSpan = Number(cell.rowSpan ?? 1);
        const merged = cell.merged === true;
        const attrs = `${span > 1 ? ` gridSpan="${span}"` : ""}${rowSpan > 1 ? ` rowSpan="${rowSpan}"` : ""}` +
          (merged ? (span > 1 ? ' hMerge="1"' : ' vMerge="1"') : "");
        if (attrs) ledger.add("NATIVE_TABLE_MERGE", "carried", `${source}.rows`, "colSpan/rowSpan/merged → <a:tcPr gridSpan/rowSpan/hMerge/vMerge>");
        if (cell.border) ledger.add("NATIVE_TABLE_BORDER", "carried", `${source}.rows`, "cell.border → <a:lnL/R/T/B>");
        const style: TextBodyStyle = {
          align: typeof cell.align === "string" ? cell.align : undefined,
          fontSize: 48,
          color: typeof cell.color === "string" ? cell.color : "#F2F0EA",
        };
        return `<a:tc><p:txBody>${textBodyXml(String(cell.html ?? ""), style)}</p:txBody>` +
          `<a:tcPr marL="45720" marR="45720" marT="22860" marB="22860"${attrs}>` +
          `${cellBorderXml(cell.border)}<a:solidFill><a:srgbClr val="${rgb(cell.bg ?? "1B2229", "1B2229")}"/></a:solidFill></a:tcPr></a:tc>`;
      }).join("") + `</a:tr>`;
    }).join("");
    ledger.add("NATIVE_TABLE", "carried", source, "table columns/rows/cells → <a:tbl>");
    return {
      shapeId, media,
      xml: `<p:graphicFrame><p:nvGraphicFramePr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}` +
        `<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
        `<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>` +
        `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
        `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
    };
  }

  if (type === "chart") {
    // Approximate as a native data table so PowerPoint opens and shows the data;
    // original chart option is preserved in PPTX_RAW.
    const option = el.option as Record<string, unknown> | undefined;
    const series = (option?.series as Array<{ name?: string; data?: number[] }> | undefined) ?? [];
    const xAxis = option?.xAxis as { data?: string[] } | Array<{ data?: string[] }> | undefined;
    const cats = (option?.categories as string[] | undefined) ??
      (Array.isArray(xAxis) ? (xAxis[0]?.data ?? []) : (xAxis?.data ?? []));
    const tableRows: Array<Array<{ html: string }>> = [];
    tableRows.push([{ html: "类别" }, ...series.map((s) => ({ html: String(s.name ?? "系列") }))]);
    const maxLen = Math.max(cats.length, ...series.map((s) => (s.data ?? []).length), 0);
    for (let r = 0; r < maxLen; r++) {
      tableRows.push([
        { html: String(cats[r] ?? r + 1) },
        ...series.map((s) => ({ html: String((s.data ?? [])[r] ?? "") })),
      ]);
    }
    const colCount = tableRows[0]?.length ?? 1;
    const colW = Math.round(w / colCount), rowH = tableRows.length ? Math.round(h / tableRows.length) : h;
    const grid = Array.from({ length: colCount }, () => `<a:gridCol w="${emu(colW)}"/>`).join("");
    const trs = tableRows.map((cells) =>
      `<a:tr h="${emu(rowH)}">` + cells.map((c) =>
        `<a:tc><p:txBody>${textBodyXml(c.html, { fontSize: 48, color: "#F2F0EA" })}</p:txBody><a:tcPr/></a:tc>`,
      ).join("") + `</a:tr>`,
    ).join("");
    ledger.preserveField(`${source}.option`, el.option, "APPROX_CHART_TABLE",
      "chart approximated as data table in PPTX; original option preserved in PPTX_RAW for lossless re-import");
    return {
      shapeId, media,
      xml: `<p:graphicFrame><p:nvGraphicFramePr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}` +
        `<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
        `<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>` +
        `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
        `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
    };
  }

  if (type === "media") {
    const kind = String(el.kind ?? "video");
    const parsed = parseDataUri(resolveUri(el.src));
    const poster = parseDataUri(String(el.poster ?? ""));
    const fallback = parsed ?? poster;
    const relType = kind === "audio" ? REL_AUDIO : REL_VIDEO;
    const mediaName = `media-${shapeId}.${fallback?.ext ?? "mp4"}`;
    if (fallback) media.push({ name: mediaName, data: fallback.data, relType, ext: fallback.ext, shapeId });
    for (const k of ["autoplay", "loop", "muted", "controls"] as const) {
      ledger.preserveField(`${source}.${k}`, el[k], "DROP_MEDIA_FLAG",
        `${k} has no PPTX semantic equivalent; preserved in PPTX_RAW`);
    }
    ledger.add("APPROX_MEDIA", "approximated", source,
      "media poster/embed mapped to <p:pic> + media relationship; playback flags preserved in PPTX_RAW");
    return {
      shapeId, media,
      xml: `<p:pic><p:nvPicPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>` +
        `<p:nvPr>${parsed ? `<a:${kind === "audio" ? "audioFile" : "videoFile"} r:link="rId${shapeId}"/>` : ""}</p:nvPr></p:nvPicPr>` +
        `<p:blipFill>${poster ? `<a:blip r:embed="rId${shapeId}p"/>` : "<a:blip/>"}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
        `<p:spPr>${xfrmXml(x, y, w, h, rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
    };
  }

  if (type === "svg") {
    const markup = String(el.markup ?? "");
    const svgName = `vector-${shapeId}.svg`;
    media.push({ name: svgName, data: Buffer.from(markup, "utf8"), relType: REL_IMAGE, ext: "svg", shapeId });
    ledger.preserveField(`${source}.css`, el.css, "DROP_SVG_CSS", "SVG inline css preserved in PPTX_RAW");
    ledger.add("APPROX_SVG", "approximated", source, "svg → ppt/media/*.svg + <p:pic> blip; css preserved in PPTX_RAW");
    return {
      shapeId, media,
      xml: `<p:pic><p:nvPicPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
        `<p:blipFill><a:blip r:embed="rId${shapeId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
        `<p:spPr>${xfrmXml(x, y, w, h, rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
    };
  }

  if (type === "connector") {
    const from = el.from as { x?: number; y?: number } | undefined;
    const to = el.to as { x?: number; y?: number } | undefined;
    const fx = Number(from?.x ?? x), fy = Number(from?.y ?? y);
    const tx = Number(to?.x ?? x + w), ty = Number(to?.y ?? y + h);
    const cx = Math.abs(tx - fx), cy = Math.abs(ty - fy);
    const ox = Math.min(fx, tx), oy = Math.min(fy, ty);
    const flipH = tx < fx ? ' flipH="1"' : "";
    const flipV = ty < fy ? ' flipV="1"' : "";
    const arrows = arrowHeadXml(el.arrow);
    if (arrows) ledger.add("NATIVE_ARROW", "carried", source, "connector.arrow → <a:headEnd>/<a:tailEnd>");
    ledger.add("NATIVE_CONNECTOR", "carried", source, "connector → <p:cxnSp><a:prstGeom prst='straightConnector1'>");
    return {
      shapeId, media,
      xml: `<p:cxnSp><p:nvCxnSpPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
        `<p:spPr><a:xfrm${flipH}${flipV}><a:off x="${emu(ox)}" y="${emu(oy)}"/><a:ext cx="${emu(cx)}" cy="${emu(cy)}"/></a:xfrm>` +
        `<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>` +
        `<a:ln w="${emu(Number(el.strokeWidth ?? 2))}"><a:solidFill><a:srgbClr val="${rgb(el.color, "ED7D31")}"/></a:solidFill>${arrows}</a:ln></p:spPr></p:cxnSp>`,
    };
  }

  if (type === "group") {
    const children = Array.isArray(el.elements) ? (el.elements as Array<Record<string, unknown>>) : [];
    const nextId = opts?.nextShapeId ?? (() => 100000 + shapeId * 64);
    const parts: string[] = [];
    const groupMedia: MediaPart[] = [];
    children.forEach((child, ci) => {
      const cid = nextId();
      const built = buildElementXml(child, cid, ledger, `${source}.elements[${ci}]`, assets, opts);
      if (built.xml) parts.push(built.xml);
      groupMedia.push(...built.media);
    });
    ledger.add("NATIVE_GROUP", "carried", source, "group → <p:grpSp> with child shape tree");
    return {
      shapeId, media: groupMedia,
      xml: `<p:grpSp><p:nvGrpSpPr>${nvPrXml(shapeId, name, hlinkXml, el.hidden === true)}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/>` +
        `<a:chOff x="${emu(x)}" y="${emu(y)}"/><a:chExt cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm></p:grpSpPr>` +
        parts.join("") + `</p:grpSp>`,
    };
  }

  ledger.add("DROP_UNKNOWN_ELEMENT", "dropped", source, `element type ${JSON.stringify(type)} has no PPTX mapping; preserved in PPTX_RAW`);
  ledger.preserveField(source, el, "DROP_UNKNOWN_ELEMENT", "unmapped element preserved verbatim");
  return { shapeId, media, xml: "" };
}
