/**
 * Browser evidence page for v0.2.0 acceptance ②/③/④:
 * loads table-chart.ppjs through the REAL editor (createEditor + Path B
 * adapter + surface injection) and reports results on window.__EVIDENCE__.
 * Driven by scripts/ui-evidence.ts (one-shot, no manual clicking loop).
 */
import { createEditor, validateDocument } from "@local/slidekit";
import "@local/slidekit/style.css";
import { parseCanon, serializeCanon } from "../canon";
import { toSlideKit, fromSlideKit } from "../adapter/slidekitAdapter";
import { syncSurfaces } from "./surfaces";
import type { PpjsDoc } from "../model";

declare global {
  interface Window {
    __EVIDENCE__: Record<string, unknown>;
  }
}

async function run(): Promise<void> {
  const ev: Record<string, unknown> = {};
  window.__EVIDENCE__ = ev;
  try {
    const res = await fetch("/tests/fixtures/table-chart.ppjs");
    const text = await res.text();
    const doc = parseCanon(text) as PpjsDoc;
    ev.docLoaded = doc.title;

    const { value: deck, warnings } = toSlideKit(doc);
    ev.adapterWarnings = warnings;

    // SlideKit's own validator accepts the placeholder deck
    validateDocument(JSON.parse(JSON.stringify(deck)));
    ev.slidekitValidate = "PASS";

    const container = document.getElementById("editor-root")!;
    const editor = (createEditor as unknown as (c: HTMLElement, o?: unknown) => { on: (e: string, f: (p?: unknown) => void) => () => void; getDocument: () => unknown; destroy: () => void; undo?: unknown })(container, {
      document: JSON.parse(JSON.stringify(deck)),
      locale: "zh-CN",
      ui: { toolbar: true, thumbnails: true, inspector: true },
    });
    (window as unknown as { __EDITOR__: unknown }).__EDITOR__ = editor;

    const paint = () => syncSurfaces(container, editor.getDocument() as never, {});
    editor.on("change", paint);
    editor.on("slideChange", paint);
    await new Promise((r) => setTimeout(r, 600));
    paint();
    await new Promise((r) => setTimeout(r, 400));

    // surface injection over placeholders (canvas + thumbnails)
    // geometry diagnostics: where did the injected surfaces land?
    const firstSurface = container.querySelector(".ppjs-surface-inner") as HTMLElement | null;
    const surfaceRect = firstSurface ? firstSurface.parentElement!.getBoundingClientRect() : null;
    ev.surfaceRect = surfaceRect ? { x: Math.round(surfaceRect.x), y: Math.round(surfaceRect.y), w: Math.round(surfaceRect.width), h: Math.round(surfaceRect.height) } : null;
    const pageNode = container.querySelector(".sk-page, .sk-canvas > *") as HTMLElement | null;
    ev.canvasNodeCount = container.querySelectorAll("[data-element-id]").length;
    ev.firstSurfaceHTMLPrefix = firstSurface ? firstSurface.innerHTML.slice(0, 80) : null;
    ev.tableSurfaces = container.querySelectorAll("table.ppjs-table").length;
    ev.chartSurfaces = container.querySelectorAll(".ppjs-surface-inner svg").length;
    ev.mediaSurfaces = container.querySelectorAll(".ppjs-surface-inner video, .ppjs-surface-inner audio").length;

    // save → reopen equality (canonical bytes)
    const reopened = fromSlideKit(editor.getDocument() as never).value;
    ev.saveReopenIdentical = serializeCanon(reopened) === serializeCanon(doc);

    // undo stack reachable (table cell edit path uses store.updateElement)
    ev.undoApiAvailable = typeof (editor as unknown as { undo?: unknown }).undo === "function";
    ev.status = "OK";
  } catch (e) {
    ev.status = "FAILED";
    ev.error = String(e);
  }
}

void run();
