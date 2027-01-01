import { describe, expect, it } from "vitest";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { validateDoc } from "../src/validate";
import { createStarterDeck, newTextElement } from "../src/model";
import {
  applyFormatStyle, applyLayoutToSlide, autofitScale, chartEditCategories, chartEditSeries,
  chartSetType, connectorSvg, cropPresetGeometry, cropToSrcRect, cssBackground, dashArray,
  effectiveElements, findInDoc, footerParts, formatStyleOf, gradientCss, imageCropCss,
  insertLayout, isHidden, layoutOf, listPrefix, mastersOf, replaceInDoc, resetSlideToLayout,
  setElementLink, spellCheckDoc, spellCheckText, tableDeleteCol, tableDeleteRow,
  tableInsertCol, tableInsertRow, tableMergeCells, tableSplitCells, textStyleCss, visibleSlides,
  type SlideMaster,
} from "../src/features";

const master: SlideMaster = {
  id: "m1", name: "官方母版", background: "#102030",
  layouts: [{ id: "l1", name: "标题页", background: "#203040",
    elements: [{ id: "layout-title", type: "text", x: 100, y: 100, w: 1000, h: 200, html: "母版标题", fontSize: 84 }] }],
};

describe("v0.7.0 additive feature kernel", () => {
  it("masters & layouts: master→layout inheritance, per-layout isolation, insert/reset", () => {
    const doc = createStarterDeck("Deck");
    (doc as Record<string, unknown>).masters = [master];
    doc.slides[0].layoutId = "l1";
    expect(mastersOf(doc)).toHaveLength(1);
    expect(layoutOf(doc, doc.slides[0]).layout?.id).toBe("l1");
    expect(effectiveElements(doc, doc.slides[0]).map((e) => e.id)).toContain("layout-title");
    delete doc.slides[0].background; // slide override cleared → inherits layout background
    expect(cssBackground(doc, doc.slides[0], layoutOf(doc, doc.slides[0]).layout, master)).toContain("#203040");
    doc.slides[0].background = "#101418"; // explicit slide override wins
    // Changing a single layout affects only slides bound to it.
    const moved = applyLayoutToSlide(doc, doc.slides[0], "unknown");
    expect(effectiveElements(moved, moved.slides[0]).map((e) => e.id)).not.toContain("layout-title");
    const inserted = insertLayout(doc, "m1", { id: "l2", name: "空白版式" });
    expect((mastersOf(inserted)[0].layouts).map((l) => l.id)).toEqual(["l1", "l2"]);
    doc.slides[0].background = "#abcdef";
    const reset = resetSlideToLayout(doc, doc.slides[0]);
    expect(reset.slides[0].background).toBeUndefined();
    expect(validateDoc(reset).filter((i) => i.severity === "error")).toEqual([]);
    const c1 = serializeCanon(doc);
    expect(serializeCanon(parseCanon(c1))).toBe(c1);
  });

  it("theme colors/fonts, gradient & image backgrounds are pure data and validate", () => {
    const doc = createStarterDeck("Deck");
    doc.theme = { background: "#101418", color: "#f2f0ea", accent: "#ed7d31", fontFamily: "DengXian" };
    const grad = { stops: [{ at: 0, color: "#000000" }, { at: 1, color: "#ffffff" }], angle: 90 };
    doc.slides[0].backgroundGradient = grad;
    expect(gradientCss(grad)).toContain("linear-gradient(90deg");
    expect(cssBackground(doc, doc.slides[0])).toContain("linear-gradient");
    (doc.slides[0] as Record<string, unknown>).backgroundImage = { src: "data:image/png;base64,AAA" };
    expect(cssBackground(doc, doc.slides[0])).toContain("url(");
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
    doc.slides[0].backgroundGradient = { stops: [{ at: 2, color: "#000" }] } as never;
    expect(validateDoc(doc).some((i) => i.path === "slides[0].backgroundGradient.stops[0].at")).toBe(true);
  });

  it("hidden slides, footer, playback and autofit", () => {
    const doc = createStarterDeck("Deck");
    doc.slides.push({ id: "s2", elements: [], hidden: true });
    expect(isHidden(doc.slides[1])).toBe(true);
    expect(visibleSlides(doc).map((s) => s.id)).toEqual(["s1"]);
    doc.footer = { showDate: true, date: "2027-01-01", showNumber: true, text: "内参" };
    expect(footerParts(doc, 2, 5)).toEqual({ date: "2027-01-01", number: "3 / 5", text: "内参" });
    doc.playback = { loop: true, autoAdvanceMs: 3000 };
    doc.slides[0].advance = { afterMs: 1500 };
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
    const el = { ...newTextElement({ id: "t", html: "hello", w: 100, h: 30, fontSize: 40, autofit: "shrink" }) };
    expect(autofitScale(el)).toBeLessThan(1);
    expect(textStyleCss({ indent: 20, spaceBefore: 10, autofit: "overflow" })).toContain("overflow:auto");
    expect(listPrefix({ type: "number", start: 3 }, 1)).toBe("4. ");
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("image crop presets, shape gradient/dash, connectors & groups", () => {
    expect(cropPresetGeometry("16:9", 1000, 1000).crop?.top).toBeGreaterThan(0);
    expect(cropPresetGeometry("circle", 100, 100).clipPath).toContain("circle");
    expect(imageCropCss({ left: 0.1, right: 0.2 })).toContain("inset(");
    expect(cropToSrcRect({ left: 0.1 })).toEqual({ l: 10000, t: 0, r: 0, b: 0 });
    expect(dashArray("dash")).toBe("14 8");
    expect(connectorSvg({ from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, arrow: "end" }, 100, 100)).toContain("<path");
    const doc = createStarterDeck("Deck");
    doc.slides[0].elements.push({
      id: "c1", type: "connector", x: 0, y: 0, w: 100, h: 100,
      from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, arrow: "both",
    } as never);
    doc.slides[0].elements.push({ id: "g1", type: "group", x: 0, y: 0, w: 100, h: 100, elements: [] } as never);
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("table row/col add/delete, merge/split, and per-cell border", () => {
    const table: { columns: Array<{ w: number }>; rows: Array<{ cells: Array<Record<string, unknown>> }> } = {
      columns: [{ w: 100 }, { w: 100 }, { w: 100 }],
      rows: [{ cells: [{ html: "A" }, { html: "B" }, { html: "C" }] },
        { cells: [{ html: "D" }, { html: "E" }, { html: "F" }] }],
    };
    tableInsertRow(table, 1);
    tableInsertCol(table, 1);
    expect(table.rows).toHaveLength(3);
    expect(table.columns).toHaveLength(4);
    tableMergeCells(table, 0, 0, 1, 1);
    expect(table.rows[0].cells[0].colSpan).toBe(2);
    expect(table.rows[1].cells[1].merged).toBe(true);
    tableSplitCells(table, 0, 0);
    expect(table.rows[0].cells[0].colSpan).toBeUndefined();
    tableDeleteRow(table, 2);
    tableDeleteCol(table, 3);
    expect(table.rows).toHaveLength(2);
    expect(table.columns).toHaveLength(3);
    table.rows[0].cells[0].border = "1px solid #ed7d31";
    const doc = createStarterDeck("Deck");
    doc.slides[0].elements.push({ id: "tb", type: "table", x: 0, y: 0, w: 900, h: 300, ...table } as never);
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("chart data editing & type switch stay pure JSON", () => {
    const option: Record<string, unknown> = { series: [{ type: "bar", data: [1, 2, 3] }] };
    chartEditCategories(option, ["Q1", "Q2", "Q3"]);
    chartEditSeries(option, 0, { type: "bar", data: [4, 5, 6] });
    expect((option.xAxis as { data: string[] }).data).toEqual(["Q1", "Q2", "Q3"]);
    chartSetType(option, "pie");
    expect((option.series as Array<{ type: string }>)[0].type).toBe("pie");
    expect((option.series as Array<{ data: Array<{ name: string }> }>)[0].data[0].name).toBe("Q1");
  });

  it("format painter, find/replace, spell check and hyperlinks", () => {
    const doc = createStarterDeck("Slide deck");
    const styleSrc = { fontSize: 84, color: "#ed7d31", indent: 20 };
    const style = formatStyleOf(styleSrc);
    const target: Record<string, unknown> = { html: "teh report" };
    applyFormatStyle(target, style);
    expect(target.color).toBe("#ed7d31");
    expect(target.indent).toBe(20);
    doc.slides[0].elements.push(newTextElement({ id: "t2", x: 0, y: 0, w: 100, h: 100, html: "teh report" }));
    doc.slides[0].notes = "teh speaker note";
    expect(findInDoc(doc, "teh")).toHaveLength(2);
    const rep = replaceInDoc(doc, "teh", "the");
    expect(rep.count).toBe(2);
    expect(findInDoc(rep.doc, "teh")).toHaveLength(0);
    expect(validateDoc(rep.doc).filter((i) => i.severity === "error")).toEqual([]);
    const spell = spellCheckText("teh report presentation");
    expect(spell.map((s) => s.word)).toEqual(["teh"]);
    expect(spell[0].suggestions).toContain("the");
    expect(spellCheckDoc(doc).length).toBeGreaterThan(0);
    setElementLink(target, "s2");
    expect((target.link as { slideId: string }).slideId).toBe("s2");
  });

  it("canon idempotence and single-field diff on additive fields", () => {
    const doc = createStarterDeck("Deck");
    doc.slides[0].hidden = true;
    const c1 = serializeCanon(parseCanon(serializeCanon(doc)));
    const c2 = serializeCanon(parseCanon(c1));
    expect(c1).toBe(c2);
    const other = parseCanon(c1);
    other.slides[0].hidden = false;
    expect(diffDocs(parseCanon(c1), other)).toEqual([{
      op: "change", path: "slides[0].hidden", before: true, after: false,
    }]);
  });
});
