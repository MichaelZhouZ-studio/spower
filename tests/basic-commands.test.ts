import { describe, expect, it } from "vitest";
import { createStarterDeck, type PpjsDoc } from "../src/model";
import { toSlideKit, type SlideKitDeck } from "../src/adapter/slidekitAdapter";
import { validateDoc } from "../src/validate";
import { serializeCanon, parseCanon } from "../src/canon";
import {
  deckToPpjs, visibleOrder, patchDocExtras, patchSlideMeta, patchElementExtras,
  applyFormatPainter, findAndReplace, applyCrop, insertConnector, insertGroup,
  tableOp, chartOp, setLink, type DeckApi,
} from "../src/app/basicCommands";

function makeApi(doc: PpjsDoc): DeckApi {
  let deck: SlideKitDeck = toSlideKit(doc).value;
  const api: DeckApi = {
    getDocument: () => deck,
    setDocument: (d) => { deck = d; },
    updateSlide: (id, patch) => {
      deck = { ...deck, slides: deck.slides.map((s) => String(s.id) === id ? { ...s, ...patch } : s) };
    },
    updateElement: (id, patch) => {
      deck = {
        ...deck,
        slides: (deck.slides as Array<Record<string, unknown>>).map((s) => ({
          ...s,
          elements: (s.elements as Array<Record<string, unknown>>).map((e) => String(e.id) === id ? { ...e, ...patch } : e),
        })),
      } as unknown as SlideKitDeck;
    },
    addElement: (type, patch = {}) => {
      const id = `new-${deck.slides[0].elements.length + 1}`;
      const el = { id, type, x: 0, y: 0, width: 100, height: 100, ...patch };
      deck = {
        ...deck,
        slides: (deck.slides as Array<Record<string, unknown>>).map((s, i) =>
          i === 0 ? { ...s, elements: [...(s.elements as Array<Record<string, unknown>>), el] } : s),
      } as unknown as SlideKitDeck;
      return id;
    },
  };
  return api;
}

function docWithFeatures(): PpjsDoc {
  const base = createStarterDeck("commands") as unknown as Record<string, unknown>;
  const slide0 = (base.slides as Array<Record<string, unknown>>)[0];
  const els = slide0.elements as Array<Record<string, unknown>>;
  els[0].fontSize = 80;
  els[0].color = "#ED7D31";
  els.push({ id: "second-text", type: "text", x: 200, y: 200, w: 600, h: 200, html: "SPower second" });
  return parseCanon(JSON.stringify(base));
}

describe("v0.7.0 Step 2: basic feature editor commands over the real adapter", () => {
  it("round-trips doc/slide/element additive fields through the deck sidecars", () => {
    const api = makeApi(docWithFeatures());
    patchDocExtras(api, { footer: { showNumber: true, text: "Z" }, playback: { loop: true } });
    patchSlideMeta(api, "s1", { hidden: true, advance: { afterMs: 4000 }, notes: "hi" });
    const deck = api.getDocument();
    const elId = String(deck.slides[0].elements[0].id);
    patchElementExtras(api, elId, { indent: 30, list: { type: "bullet" }, autofit: "shrink", cropPreset: "1:1" });
    setLink(api, elId, "s1");
    const out = deckToPpjs(api.getDocument());
    expect(validateDoc(out).filter((i) => i.severity === "error")).toEqual([]);
    expect(out.footer).toEqual({ showNumber: true, text: "Z" });
    expect(out.playback).toEqual({ loop: true });
    expect(out.slides[0].hidden).toBe(true);
    expect(out.slides[0].advance).toEqual({ afterMs: 4000 });
    expect(out.slides[0].notes).toBe("hi");
    const e = out.slides[0].elements[0] as unknown as Record<string, unknown>;
    expect(e.indent).toBe(30);
    expect(e.list).toEqual({ type: "bullet" });
    expect(e.autofit).toBe("shrink");
    expect(e.cropPreset).toBe("1:1");
    expect(e.link).toEqual({ slideId: "s1" });
    expect(visibleOrder(out)).toEqual([]);
  });

  it("format painter, find/replace and crop presets act on real elements", () => {
    const api = makeApi(docWithFeatures());
    const deck = api.getDocument();
    const [a, b] = deck.slides[0].elements;
    expect(applyFormatPainter(api, String(a.id), String(b.id))).toBe(true);
    const after = deckToPpjs(api.getDocument());
    expect((after.slides[0].elements[1] as unknown as Record<string, unknown>).fontSize).toBe(80);
    expect((after.slides[0].elements[1] as unknown as Record<string, unknown>).color).toBe("#ED7D31");
    const cnt = findAndReplace(api, "SPower", "ZPower");
    expect(cnt).toBeGreaterThan(0);
    expect(serializeCanon(deckToPpjs(api.getDocument()))).toContain("ZPower");
    applyCrop(api, String(b.id), "16:9");
    const cropped = deckToPpjs(api.getDocument()).slides[0].elements[1] as unknown as Record<string, unknown>;
    expect(cropped.cropPreset).toBe("16:9");
    expect(cropped.crop).toBeDefined();
  });

  it("connector/group insertion and table/chart ops survive adapter round trip", () => {
    const api = makeApi(docWithFeatures());
    const cxId = insertConnector(api, { x: 10, y: 20 }, { x: 300, y: 200 }, "#8CC7B5", "both");
    const grpId = insertGroup(api, [{ id: "m1", type: "text", x: 5, y: 5, w: 50, h: 30 }]);
    let out = deckToPpjs(api.getDocument());
    const types = out.slides[0].elements.map((e) => e.type);
    expect(types).toContain("connector");
    expect(types).toContain("group");
    expect(validateDoc(out).filter((i) => i.severity === "error")).toEqual([]);

    const doc = docWithFeatures() as unknown as Record<string, unknown>;
    const s0 = (doc.slides as Array<Record<string, unknown>>)[0];
    s0.elements = [
      { id: "tb", type: "table", x: 10, y: 10, w: 600, h: 300,
        columns: [{ w: 200 }, { w: 200 }, { w: 200 }],
        rows: [{ cells: [{ html: "A" }, { html: "B" }, { html: "C" }] }] },
      { id: "ch", type: "chart", x: 10, y: 350, w: 600, h: 300,
        option: { type: "bar", xAxis: { data: ["Q1", "Q2"] }, series: [{ name: "S1", data: [1, 2] }] } },
    ];
    const api2 = makeApi(parseCanon(JSON.stringify(doc)));
    const els = api2.getDocument().slides[0].elements as Array<Record<string, unknown>>;
    const tbId = String(els[0].id), chId = String(els[1].id);
    tableOp(api2, tbId, "insertRow", { r: 0 });
    tableOp(api2, tbId, "merge", { r: 0, c: 0, r2: 0, c2: 1 });
    chartOp(api2, chId, "type", "line");
    chartOp(api2, chId, "categories", ["Jan", "Feb"]);
    out = deckToPpjs(api2.getDocument());
    expect(validateDoc(out).filter((i) => i.severity === "error")).toEqual([]);
    const tb = out.slides[0].elements[0] as unknown as { rows: Array<{ cells: Array<Record<string, unknown>> }> };
    expect(tb.rows).toHaveLength(2);
    expect(tb.rows[0].cells[0].colSpan).toBe(2);
    const ch = out.slides[0].elements[1] as unknown as { option: Record<string, unknown> };
    expect((ch.option.series as Array<{ type: string }>)[0].type).toBe("line");
    expect((ch.option.xAxis as { data: string[] }).data).toEqual(["Jan", "Feb"]);
    void cxId; void grpId;
  });
});
