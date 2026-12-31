/**
 * Static slide renderer for export (PDF / PNG / long image).
 *
 * Settled-frame discipline: renders the final state of every element —
 * animation frames do not exist yet (runtime is out of scope for v0.2.0),
 * and when they arrive this renderer stays the "last frame" surface.
 *
 * Linear-scaling iron rule: elements are positioned 1:1 in declared canvas
 * units (px at scale 1). No responsive reflow — @page / viewport sizes are
 * derived from the declared size by the export script.
 */

import type { PpjsDoc, PpjsElement, Slide } from "../model";
import { resolveSize } from "../model";
import { renderSurfaceInner } from "../app/surfaces";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function shapeSvg(el: PpjsElement & Record<string, unknown>, w: number, h: number): string {
  const fill = typeof el.fill === "string" ? el.fill : "transparent";
  const stroke = typeof el.stroke === "string" ? el.stroke : "none";
  const sw = typeof el.strokeWidth === "number" ? el.strokeWidth : 0;
  const radius = typeof el.radius === "number" ? el.radius : 0;
  if (el.shape === "ellipse") {
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg>`;
  }
  if (el.shape === "line") {
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="${fill === "transparent" ? stroke : fill}" stroke-width="${Math.max(sw, 1)}"/></svg>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/></svg>`;
}

function elementHtml(el: PpjsElement, doc: PpjsDoc, slideElements: PpjsElement[]): string {
  const e = el as PpjsElement & Record<string, unknown>;
  const style =
    `position:absolute;left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px;` +
    `transform:rotate(${typeof e.rotation === "number" ? e.rotation : 0}deg);` +
    `opacity:${typeof e.opacity === "number" ? e.opacity : 1};`;
  const inner = (html: string) => `<div style="${style}">${html}</div>`;

  switch (e.type) {
    case "text": {
      const fs = typeof e.fontSize === "number" ? e.fontSize : 24;
      const lh = typeof e.lineHeight === "number" ? e.lineHeight : 1.2;
      const align = typeof e.align === "string" ? e.align : "left";
      const valign = e.valign === "middle" ? "center" : e.valign === "bottom" ? "flex-end" : "flex-start";
      const color = typeof e.color === "string" ? e.color : "#202a3a";
      const family = typeof e.fontFamily === "string" ? e.fontFamily : (doc.theme?.fontFamily ?? "sans-serif");
      const weight = typeof e.fontWeight === "number" ? e.fontWeight : 400;
      return inner(
        `<div style="width:100%;height:100%;display:flex;align-items:${valign};font-family:${esc(family)};font-size:${fs}px;line-height:${lh};font-weight:${weight};color:${color};text-align:${align};white-space:pre-wrap;overflow:hidden">${e.html}</div>`,
      );
    }
    case "image": {
      const key = /^asset:(.+)$/.exec(typeof e.src === "string" ? e.src : "")?.[1];
      const data = key ? doc.assets?.[key] : undefined;
      const fit = typeof e.fit === "string" ? e.fit : "cover";
      if (data) return inner(`<img src="${data}" style="width:100%;height:100%;object-fit:${fit};display:block"/>`);
      return inner(`<div style="width:100%;height:100%;background:#eee;display:flex;align-items:center;justify-content:center;color:#999">图片缺失</div>`);
    }
    case "shape":
      return inner(shapeSvg(e, e.w, e.h));
    case "table":
    case "chart":
    case "media":
    case "svg": {
      const placeholder = { ppjsType: e.type, ppjsData: e, id: e.id } as Record<string, unknown>;
      const resolveAsset = (key: string) => doc.assets?.[key];
      const html = renderSurfaceInner(placeholder, { resolveAsset }, slideElements as unknown as Array<Record<string, unknown>>);
      return inner(`<div style="width:100%;height:100%;font-family:${esc(doc.theme?.fontFamily ?? "sans-serif")}">${html}</div>`);
    }
    default:
      return "";
  }
}

/** One slide as a fixed-size absolutely-positioned surface (settled frame). */
export function renderSlideHtml(slide: Slide, doc: PpjsDoc): string {
  const size = resolveSize(doc);
  const bg = typeof slide.background === "string" ? slide.background : doc.theme?.background ?? "#ffffff";
  return `<div class="ppjs-page" data-page="${esc(String(slide.id))}" style="position:relative;width:${size.width}px;height:${size.height}px;background:${bg};overflow:hidden">${slide.elements
    .map((el) => elementHtml(el, doc, slide.elements))
    .join("")}</div>`;
}

/** Full export document: vertical stack (long-image ready) + per-page markers. */
export function renderExportHtml(doc: PpjsDoc, opts?: { gapPx?: number }): string {
  const gap = opts?.gapPx ?? 0;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  * { margin: 0; padding: 0; }
  body { background: #333; }
  .ppjs-stack { display: flex; flex-direction: column; }
  .ppjs-page { flex-shrink: 0; }
  table.ppjs-table th, table.ppjs-table td { box-sizing: border-box; }
</style></head>
<body><div class="ppjs-stack" style="gap:${gap}px">
${doc.slides.map((s) => renderSlideHtml(s, doc)).join("\n")}
</div></body></html>`;
}
