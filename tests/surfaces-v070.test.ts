import { describe, expect, it } from "vitest";
import { createStarterDeck, newTextElement } from "../src/model";
import { renderExportHtml, renderSlideHtml } from "../src/export/staticSlide";
import { renderSurfaceInner, surfaceStamp } from "../src/app/surfaces";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";
import { validateDoc } from "../src/validate";

describe("v0.7.0 four-surface same-source rendering", () => {
  it("renders master/layout inheritance, gradient background, footer and page number", () => {
    const doc = createStarterDeck("Deck");
    (doc as Record<string, unknown>).masters = [{ id: "m1", name: "M", layouts: [
      { id: "l1", name: "L", elements: [{ id: "lt", type: "text", x: 10, y: 10, w: 500, h: 100, html: "母版标题" }] },
    ] }];
    doc.slides[0].layoutId = "l1";
    delete doc.slides[0].background;
    doc.slides[0].backgroundGradient = { stops: [{ at: 0, color: "#000000" }, { at: 1, color: "#ffffff" }] };
    doc.footer = { showNumber: true, showDate: true, date: "2027-01-01", text: "内参" };
    const html = renderSlideHtml(doc.slides[0], doc, 0);
    expect(html).toContain("母版标题");
    expect(html).toContain("linear-gradient");
    expect(html).toContain("1 / 1");
    expect(html).toContain("内参");
  });

  it("renders crop, gradient/dash shape, connector, group, merged table cells and text extras", () => {
    const doc = createStarterDeck("Deck");
    doc.assets = { pic: "data:image/png;base64,AAA" };
    doc.slides[0].elements.push(
      { id: "img1", type: "image", x: 0, y: 0, w: 200, h: 200, src: "asset:pic", crop: { left: 0.1, top: 0.2 } } as never,
      { id: "sh1", type: "shape", shape: "rect", x: 0, y: 0, w: 200, h: 100,
        fillGradient: { stops: [{ at: 0, color: "#000" }, { at: 1, color: "#fff" }] }, strokeDash: "dash" } as never,
      { id: "cn1", type: "connector", x: 0, y: 0, w: 300, h: 300,
        from: { x: 10, y: 10 }, to: { x: 290, y: 290 }, arrow: "end" } as never,
      { id: "gr1", type: "group", x: 0, y: 0, w: 400, h: 400, elements: [
        { id: "child1", type: "text", x: 0, y: 0, w: 100, h: 50, html: "组内文字", fontSize: 48 },
      ] } as never,
      { id: "tb1", type: "table", x: 0, y: 0, w: 600, h: 200, header: true,
        columns: [{ w: 100 }, { w: 100 }, { w: 100 }],
        rows: [
          { cells: [{ html: "A", colSpan: 2 }, { html: "C" }] },
          { cells: [{ html: "D", colSpan: 2 }, { html: "", merged: true }, { html: "F" }] },
        ] } as never,
      newTextElement({ id: "tx1", html: "a\nb", x: 0, y: 0, w: 400, h: 100, fontSize: 48,
        indent: 20, list: { type: "number", start: 1 }, autofit: "shrink" }),
    );
    const html = renderSlideHtml(doc.slides[0], doc);
    expect(html).toContain("clip-path:inset(20.00% 0.00% 0.00% 10.00%)");
    expect(html).toContain("background-image:linear-gradient");
    expect(html).toContain("stroke-dasharray=\"14 8\"");
    expect(html).toContain("<line x1=\"10\" y1=\"10\" x2=\"290\" y2=\"290\"");
    expect(html).toContain("组内文字");
    expect(html).toContain('colspan="2"');
    expect(html).toContain("1. a");
    expect(html).toContain("text-indent:20px");
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("handout and notes-page export layouts render", () => {
    const doc = createStarterDeck("Deck");
    doc.slides[0].notes = "开场白";
    const handout = renderExportHtml(doc, { handoutPerPage: 4 });
    const notes = renderExportHtml(doc, { notesPages: true });
    expect(handout).toContain("ppjs-handout");
    expect(notes).toContain("ppjs-notes-page");
    expect(notes).toContain("开场白");
  });

  it("Path B adapter round-trips connector & group without losing data", () => {
    const doc = createStarterDeck("Deck");
    doc.slides[0].elements.push({ id: "cn1", type: "connector", x: 0, y: 0, w: 100, h: 100,
      from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, arrow: "both" } as never);
    doc.slides[0].elements.push({ id: "gr1", type: "group", x: 0, y: 0, w: 100, h: 100, elements: [] } as never);
    const deck = toSlideKit(doc).value;
    const back = fromSlideKit(deck).value;
    expect(back.slides[0].elements.map((e) => e.type)).toContain("connector");
    expect(back.slides[0].elements.map((e) => e.type)).toContain("group");
    const conn = back.slides[0].elements.find((e) => e.id === "cn1") as Record<string, unknown>;
    expect(conn.arrow).toBe("both");
    const surf = { ppjsType: "connector", ppjsData: conn };
    expect(renderSurfaceInner(surf)).toContain("<svg");
    expect(surfaceStamp(surf)).toContain("connector");
  });
});
