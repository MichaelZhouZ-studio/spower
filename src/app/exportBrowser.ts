/**
 * Browser-side export helpers for the editor (v0.7.0 F61 / F64).
 *
 * Both paths reuse the settled-frame renderer in src/export/staticSlide.ts —
 * no second rendering model. Printable handout / notes-page HTML opens in a
 * new window and invokes the browser Print dialog (Save as PDF); JPEG uses
 * SVG foreignObject → canvas raster of the exact same slide HTML.
 */
import type { PpjsDoc } from "../model";
import { resolveSize } from "../model";
import { renderExportHtml, renderSlideHtml } from "../export/staticSlide";

export function openPrintableExport(html: string, title = "SPower 导出"): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.title = title;
  w.document.close();
  w.focus();
  window.setTimeout(() => { try { w.print(); } catch { /* print dialog dismissed */ } }, 300);
  return true;
}

export function openHandoutExport(doc: PpjsDoc, perPage: 2 | 4 | 6 | 9 = 4): boolean {
  return openPrintableExport(renderExportHtml(doc, { handoutPerPage: perPage }), "SPower 讲义");
}

export function openNotesPagesExport(doc: PpjsDoc): boolean {
  return openPrintableExport(renderExportHtml(doc, { notesPages: true }), "SPower 备注页");
}

function triggerDownload(href: string, filename: string): void {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Rasterize one settled slide frame to a JPEG data URI in-browser. */
export async function slideJpegDataUri(doc: PpjsDoc, index = 0, quality = 0.92): Promise<string> {
  const slide = doc.slides[index];
  if (!slide) throw new Error("slide index out of range");
  const size = resolveSize(doc);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;width:100vw;height:100vh;pointer-events:none;";
  host.innerHTML = renderSlideHtml(slide, doc, index);
  document.body.appendChild(host);
  try {
    // XMLSerializer produces well-formed XHTML for the SVG foreignObject parser.
    const inner = new XMLSerializer().serializeToString(host.firstElementChild as Element);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}">` +
      `<foreignObject width="100%" height="100%">${inner}</foreignObject></svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      img.decoding = "sync";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("SVG rasterization failed"));
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas 2d context unavailable");
      ctx.fillStyle = "#101418";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(img, 0, 0, size.width, size.height);
      return canvas.toDataURL("image/jpeg", quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  } finally {
    host.remove();
  }
}

export async function exportSlideJpeg(doc: PpjsDoc, index = 0): Promise<string> {
  const uri = await slideJpegDataUri(doc, index);
  const name = `slide-${String(index + 1).padStart(2, "0")}.jpg`;
  triggerDownload(uri, name);
  return name;
}
