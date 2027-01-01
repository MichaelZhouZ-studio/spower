/**
 * Static slide renderer for export (PDF / PNG / long image / handouts).
 *
 * Settled-frame discipline: renders the final state of every element —
 * animation frames do not exist here, and this renderer stays the "last frame"
 * surface for every export path.
 *
 * Linear-scaling iron rule: elements are positioned 1:1 in declared canvas
 * units (px at scale 1). No responsive reflow — @page / viewport sizes are
 * derived from the declared size by the export script.
 *
 * v0.7.0: four-surface same-source with `src/app/surfaces.ts` and `src/features.ts`
 * (masters/layouts, backgrounds, footer/page number, crop, gradient, dash,
 * connector, group, table merge, text extras).
 */

import type { PpjsDoc, PpjsElement, Slide } from "../model";
import { resolveSize } from "../model";
import { renderSurfaceInner } from "../app/surfaces";
import {
  autofitScale, cssBackground, dashArray, effectiveElements, footerParts,
  gradientCss, imageCropCss, layoutOf, listPrefix, textStyleCss,
  type ConnectorSpec,
} from "../features";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function shapeSvg(el: PpjsElement & Record<string, unknown>, w: number, h: number): string {
  const fill = typeof el.fill === "string" ? el.fill : "transparent";
  const stroke = typeof el.stroke === "string" ? el.stroke : "none";
  const sw = typeof el.strokeWidth === "number" ? el.strokeWidth : 0;
  const radius = typeof el.radius === "number" ? el.radius : 0;
  const grad = gradientCss(el.fillGradient as never);
  const dash = dashArray(el.strokeDash as never);
  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
  const fillAttr = grad ? "__GRADIENT__" : fill;
  if (el.shape === "ellipse") {
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fillAttr}" stroke="${stroke}" stroke-width="${sw}"${dashAttr}/></svg>`;
  }
  if (el.shape === "line") {
    const arrow = el.arrowHead;
    const marker = arrow === "end" || arrow === "both"
      ? `<defs><marker id="ah-${esc(String(el.id))}" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto"><path d="M0,0 L12,6 L0,12 Z" fill="${stroke === "none" ? fill : stroke}"/></marker></defs>` : "";
    const endAttr = arrow === "end" || arrow === "both" ? ` marker-end="url(#ah-${esc(String(el.id))})"` : "";
    const startAttr = arrow === "both" ? ` marker-start="url(#ah-${esc(String(el.id))})"` : "";
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${marker}<line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="${fill === "transparent" ? stroke : fill}" stroke-width="${Math.max(sw, 1)}"${dashAttr}${endAttr}${startAttr}/></svg>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="${radius}" fill="${fillAttr}" stroke="${stroke}" stroke-width="${sw}"${dashAttr}/></svg>`;
}

function elementHtml(el: PpjsElement, doc: PpjsDoc, slideElements: PpjsElement[]): string {
  const e = el as PpjsElement & Record<string, unknown>;
  const extraStyle = imageCropCss(e.crop as never) + (e.cropPreset === "circle" ? ";clip-path:circle(50% at 50% 50%)" : "");
  const style =
    `position:absolute;left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px;` +
    `transform:rotate(${typeof e.rotation === "number" ? e.rotation : 0}deg);` +
    `opacity:${typeof e.opacity === "number" ? e.opacity : 1};${extraStyle}`;
  const linkAttr = typeof (e.link as { slideId?: string } | undefined)?.slideId === "string"
    ? ` data-link-slide="${esc(String((e.link as { slideId: string }).slideId))}"` : "";
  const inner = (html: string) => `<div style="${style}"${linkAttr}>${html}</div>`;

  switch (e.type) {
    case "text": {
      const fs = typeof e.fontSize === "number" ? e.fontSize : 24;
      const scale = autofitScale(e);
      const lh = typeof e.lineHeight === "number" ? e.lineHeight : 1.2;
      const align = typeof e.align === "string" ? e.align : "left";
      const valign = e.valign === "middle" ? "center" : e.valign === "bottom" ? "flex-end" : "flex-start";
      const color = typeof e.color === "string" ? e.color : "#202a3a";
      const family = typeof e.fontFamily === "string" ? e.fontFamily : (doc.theme?.fontFamily ?? "sans-serif");
      const weight = typeof e.fontWeight === "number" ? e.fontWeight : 400;
      const list = e.list as { type: "bullet" | "number"; start?: number } | undefined;
      const body = list
        ? String(e.html ?? "").replace(/<[^>]*>/g, "").split("\n")
          .map((line, i) => `${esc(listPrefix(list, i))}${esc(line)}`).join("<br/>")
        : String(e.html ?? "");
      return inner(
        `<div style="width:100%;height:100%;display:flex;align-items:${valign};font-family:${esc(family)};font-size:${(fs * scale).toFixed(2)}px;line-height:${lh};font-weight:${weight};color:${color};text-align:${align};${textStyleCss(e)}">${body}</div>`,
      );
    }
    case "image": {
      const key = /^asset:(.+)$/.exec(typeof e.src === "string" ? e.src : "")?.[1];
      const data = key ? doc.assets?.[key] : (typeof e.src === "string" && e.src.startsWith("data:") ? e.src : undefined);
      const fit = typeof e.fit === "string" ? e.fit : "cover";
      if (data) return inner(`<img src="${data}" style="width:100%;height:100%;object-fit:${fit};display:block"/>`);
      return inner(`<div style="width:100%;height:100%;background:#eee;display:flex;align-items:center;justify-content:center;color:#999">图片缺失</div>`);
    }
    case "shape": {
      const grad = gradientCss(e.fillGradient as never);
      const svg = shapeSvg(e, e.w, e.h);
      return inner(grad ? `<div style="width:100%;height:100%;background-image:${grad};border-radius:${Number(e.radius) || 0}px">${svg.replace('fill="__GRADIENT__"', 'fill="transparent"')}</div>` : svg);
    }
    case "connector": {
      const c: ConnectorSpec = { from: e.from as never, to: e.to as never, arrow: e.arrow as never,
        color: typeof e.color === "string" ? e.color : undefined, width: typeof e.strokeWidth === "number" ? e.strokeWidth : undefined };
      return inner(`<div style="width:100%;height:100%">${connectorSvgStat(c, e.w, e.h)}</div>`);
    }
    case "table":
    case "chart":
    case "media":
    case "svg":
    case "group": {
      const placeholder = { ppjsType: e.type, ppjsData: e, id: e.id } as Record<string, unknown>;
      const resolveAsset = (key: string) => doc.assets?.[key];
      const html = renderSurfaceInner(placeholder, { resolveAsset }, slideElements as unknown as Array<Record<string, unknown>>);
      return inner(`<div style="width:100%;height:100%;font-family:${esc(doc.theme?.fontFamily ?? "sans-serif")}">${html}</div>`);
    }
    default:
      return "";
  }
}

function connectorSvgStat(c: ConnectorSpec, w: number, h: number): string {
  const x1 = c.from?.x ?? 0, y1 = c.from?.y ?? 0, x2 = c.to?.x ?? w, y2 = c.to?.y ?? h;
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

/** One slide as a fixed-size absolutely-positioned surface (settled frame). */
export function renderSlideHtml(slide: Slide, doc: PpjsDoc, index = 0): string {
  const size = resolveSize(doc);
  const { layout, master } = layoutOf(doc, slide);
  const bg = cssBackground(doc, slide, layout, master);
  const elements = effectiveElements(doc, slide) as unknown as PpjsElement[];
  const f = footerParts(doc, index, doc.slides.length);
  const footer = (f.date || f.number || f.text)
    ? `<div style="position:absolute;left:40px;right:40px;bottom:20px;display:flex;justify-content:space-between;font-size:28px;color:${esc(doc.theme?.color ?? "#333")};opacity:.75">` +
      `<span>${esc([f.date, f.text].filter(Boolean).join(" · "))}</span><span>${esc(f.number)}</span></div>` : "";
  return `<div class="ppjs-page" data-page="${esc(String(slide.id))}" style="position:relative;width:${size.width}px;height:${size.height}px;background:${bg};overflow:hidden">${elements
    .map((el) => elementHtml(el, doc, elements))
    .join("")}${footer}</div>`;
}

export interface ExportLayoutOptions {
  gapPx?: number;
  /** v0.7.0 F61: handout pages-per-sheet (2/4/6/9) or notes pages. */
  handoutPerPage?: 2 | 4 | 6 | 9;
  notesPages?: boolean;
}

/** Full export document: vertical stack (long-image ready) + per-page markers. */
export function renderExportHtml(doc: PpjsDoc, opts?: ExportLayoutOptions): string {
  const gap = opts?.gapPx ?? 0;
  let body: string;
  const size = resolveSize(doc);
  if (opts?.notesPages) {
    body = doc.slides.map((s, i) => {
      const scale = 1120 / size.width;
      const scaled = renderSlideHtml(s, doc, i).replace(
        `width:${size.width}px;height:${size.height}px`,
        `width:${size.width}px;height:${size.height}px;transform:scale(${scale});transform-origin:top left`,
      );
      return `<div class="ppjs-notes-page" style="width:1200px;height:1600px;padding:40px;box-sizing:border-box;background:#fff;color:#111;font-family:sans-serif">` +
        `<div style="height:675px;overflow:hidden;border:1px solid #ddd">${scaled}</div>` +
        `<div style="margin-top:40px;font-size:24px;white-space:pre-wrap">${esc(s.notes ?? "")}</div>` +
        `<div style="margin-top:20px;font-size:16px;color:#666">备注页 · ${i + 1} / ${doc.slides.length}</div></div>`;
    }).join("\n");
  } else if (opts?.handoutPerPage) {
    const n = opts.handoutPerPage;
    const cols = n === 2 ? 1 : n === 9 ? 3 : 2;
    const cellW = 1000 / cols;
    const cellH = cellW * size.height / size.width;
    const pages: string[] = [];
    for (let start = 0; start < doc.slides.length; start += n) {
      const cells = doc.slides.slice(start, start + n).map((s, j) =>
        `<div style="width:${cellW}px;height:${cellH}px;overflow:hidden;border:1px solid #ddd;box-sizing:border-box">` +
        renderSlideHtml(s, doc, start + j).replace(
          `width:${size.width}px;height:${size.height}px`,
          `width:${size.width}px;height:${size.height}px;transform:scale(${cellW / size.width});transform-origin:top left`,
        ) + `</div>`).join("");
      pages.push(`<div class="ppjs-handout" style="width:1000px;height:1414px;padding:40px;box-sizing:border-box;background:#fff;display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:16px">${cells}</div>`);
    }
    body = pages.join("\n");
  } else {
    body = doc.slides.map((s, i) => renderSlideHtml(s, doc, i)).join("\n");
  }
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  * { margin: 0; padding: 0; }
  body { background: #333; }
  .ppjs-stack { display: flex; flex-direction: column; }
  .ppjs-page, .ppjs-handout, .ppjs-notes-page { flex-shrink: 0; }
  table.ppjs-table th, table.ppjs-table td { box-sizing: border-box; }
</style></head>
<body><div class="ppjs-stack" style="gap:${gap}px">
${body}
</div></body></html>`;
}
