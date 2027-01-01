import { describe, expect, it } from "vitest";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";

const PNG_1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

function baseDeck(): Record<string, unknown> {
  return {
    format: "spower/slides", version: 1, docId: "v070-pptx", title: "v0.7.0 PPTX",
    ratio: "16:9", size: { width: 3840, height: 2160 },
    theme: { background: "#101418", color: "#F2F0EA", accent: "#ED7D31" },
    assets: {}, fonts: [],
    slides: [
      { id: "s1", name: "First", elements: [] },
      { id: "s2", name: "Second", elements: [] },
    ],
  };
}

function roundTrip(raw: Record<string, unknown>) {
  const doc = parseCanon(JSON.stringify(raw));
  expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
  const { pptx, ledger, raw: rawBlock } = ppjsToPptx(doc);
  const zip = readZip(pptx);
  const back = pptxToPpjs(pptx);
  expect(validateDoc(back.doc).filter((i) => i.severity === "error")).toEqual([]);
  expect(diffDocs(doc, back.doc).filter((o) => o.path !== "pptxRaw")).toEqual([]);
  expect(serializeCanon(parseCanon(serializeCanon(back.doc)))).toBe(serializeCanon(back.doc));
  return { doc, pptx, zip, ledger, raw: rawBlock, back };
}

describe("v0.7.0 Step 2/G2: native OOXML mapping for basic features", () => {
  it("carries paragraph extras, lists, autofit and internal slide links natively", () => {
    const deck = baseDeck();
    (deck.slides as Array<Record<string, unknown>>)[0].elements = [
      {
        id: "t1", type: "text", x: 100, y: 100, w: 800, h: 400,
        html: 'Line <a href="#s2">jump</a>', fontSize: 48, color: "#F2F0EA",
        indent: 40, spaceBefore: 20, spaceAfter: 30,
        list: { type: "bullet" }, autofit: "shrink",
        link: { slideId: "s2" },
      },
      {
        id: "t2", type: "text", x: 100, y: 600, w: 800, h: 300,
        html: "Numbered", list: { type: "number", start: 3 },
      },
    ];
    const { zip, ledger } = roundTrip(deck);
    const xml = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(xml).toContain('marL="127000"');
    expect(xml).toContain("<a:spcBef><a:spcPts val=\"500\"/>");
    expect(xml).toContain("<a:spcAft><a:spcPts val=\"750\"/>");
    expect(xml).toContain('<a:buChar char="•"/>');
    expect(xml).toContain('<a:buAutoNum type="arabicPeriod" startAt="3"/>');
    expect(xml).toContain("<a:normAutofit/>");
    expect(xml).toContain('action="ppaction://hlinksldjump"');
    for (const code of ["NATIVE_PARAGRAPH_EXTRAS", "NATIVE_LIST", "NATIVE_AUTOFIT", "NATIVE_LINK", "NATIVE_TEXT_LINK"]) {
      expect(ledger.some((e) => e.code === code && e.category === "carried"), code).toBe(true);
    }
  });

  it("carries gradient fill, dash, arrow heads and image crop natively", () => {
    const deck = baseDeck();
    (deck.slides as Array<Record<string, unknown>>)[0].elements = [
      {
        id: "sh1", type: "shape", shape: "rect", x: 100, y: 100, w: 400, h: 300,
        fillGradient: { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#7EA8D8" }], angle: 90 },
        stroke: "#F2F0EA", strokeDash: "dash", arrowHead: "both",
      },
      {
        id: "im1", type: "image", x: 600, y: 100, w: 400, h: 300,
        src: PNG_1, crop: { left: 0.1, top: 0.2, right: 0.3, bottom: 0.4 },
      },
    ];
    const { zip, ledger } = roundTrip(deck);
    const xml = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(xml).toContain("<a:gradFill");
    expect(xml).toContain('<a:prstDash val="dash"/>');
    expect(xml).toContain('<a:headEnd type="triangle"/>');
    expect(xml).toContain('<a:srcRect l="10000" t="20000" r="30000" b="40000"/>');
    for (const code of ["NATIVE_GRADIENT", "NATIVE_DASH", "NATIVE_ARROW", "NATIVE_CROP"]) {
      expect(ledger.some((e) => e.code === code && e.category === "carried"), code).toBe(true);
    }
  });

  it("carries merged table cells, cell borders and background natively", () => {
    const deck = baseDeck();
    (deck.slides as Array<Record<string, unknown>>)[0].elements = [{
      id: "tb1", type: "table", x: 100, y: 100, w: 900, h: 400,
      columns: [{ w: 300 }, { w: 300 }, { w: 300 }],
      rows: [
        { cells: [{ html: "Merged", colSpan: 2, border: "1px solid #8CC7B5", bg: "#1B2229" }, { html: "C" }] },
        { cells: [{ html: "A" }, { html: "B" }, { html: "D" }] },
      ],
    }];
    const { zip, ledger } = roundTrip(deck);
    const xml = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(xml).toContain('gridSpan="2"');
    expect(xml).toContain("<a:lnL");
    for (const code of ["NATIVE_TABLE_MERGE", "NATIVE_TABLE_BORDER"]) {
      expect(ledger.some((e) => e.code === code && e.category === "carried"), code).toBe(true);
    }
  });

  it("carries connector and group natively without falling into DROP_UNKNOWN_ELEMENT", () => {
    const deck = baseDeck();
    (deck.slides as Array<Record<string, unknown>>)[0].elements = [
      { id: "cx1", type: "connector", x: 100, y: 100, w: 500, h: 200,
        from: { x: 100, y: 100 }, to: { x: 600, y: 300 }, arrow: "end", color: "#ED7D31", strokeWidth: 4 },
      {
        id: "gr1", type: "group", x: 0, y: 0, w: 800, h: 600,
        elements: [
          { id: "ch1", type: "text", x: 50, y: 50, w: 300, h: 100, html: "inside group" },
          { id: "ch2", type: "shape", shape: "ellipse", x: 400, y: 200, w: 200, h: 200, fill: "#8CC7B5" },
        ],
      },
    ];
    const { zip, ledger, back } = roundTrip(deck);
    const xml = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(xml).toContain("<p:cxnSp>");
    expect(xml).toContain('prst="straightConnector1"');
    expect(xml).toContain("<p:grpSp>");
    expect(ledger.some((e) => e.code === "DROP_UNKNOWN_ELEMENT")).toBe(false);
    expect(back.doc.slides[0].elements.map((e) => e.type)).toEqual(["connector", "group"]);
    const grp = back.doc.slides[0].elements[1] as unknown as { elements: Array<{ type: string }> };
    expect(grp.elements.map((e) => e.type)).toEqual(["text", "shape"]);
  });

  it("no silent drop: every v0.7.0 field is either natively carried or explicitly preserved", () => {
    const deck = baseDeck();
    (deck.slides as Array<Record<string, unknown>>)[0].elements = [
      { id: "t1", type: "text", x: 10, y: 10, w: 100, h: 100, html: "hi",
        indent: 20, list: { type: "bullet" }, autofit: "shrink",
        cropPreset: "circle", name: "Named", hidden: true },
    ];
    const { zip, ledger, raw } = roundTrip(deck);
    const xml = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(xml).toContain('marL="63500"');
    expect(xml).toContain('hidden="1"');
    for (const code of ["NATIVE_PARAGRAPH_EXTRAS", "NATIVE_LIST", "NATIVE_AUTOFIT", "NATIVE_ELEMENT_HIDDEN"]) {
      expect(ledger.some((e) => e.code === code && e.category === "carried"), code).toBe(true);
    }
    for (const p of [
      "slides[0].elements[0].cropPreset", "slides[0].elements[0].name", "slides[0].elements[0]",
    ]) {
      expect(p in raw.passthrough || p in raw.fields || p in raw.unmapped, `silent drop: ${p}`).toBe(true);
    }
  });

  it("carries background gradient/image, hidden slide, native notesSlide, advance and loop", () => {
    const deck = baseDeck();
    deck.footer = { showDate: true, showNumber: true, text: "SPower 2026" };
    deck.playback = { loop: true };
    deck.masters = [{
      id: "m1", name: "Main Master", background: "#203040",
      layouts: [{ id: "l1", name: "Title & Content", background: "#24354A" }],
    }];
    const s0 = (deck.slides as Array<Record<string, unknown>>)[0];
    s0.layoutId = "l1";
    s0.notes = "Speaker notes line 1\nSpeaker notes line 2";
    s0.advance = { afterMs: 5000 };
    s0.backgroundGradient = { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#203040" }], angle: 90 };
    const s1 = (deck.slides as Array<Record<string, unknown>>)[1];
    s1.hidden = true;
    s1.backgroundImage = { src: PNG_1, fit: "cover" };
    const { zip, ledger, back } = roundTrip(deck);
    expect(zip.has("ppt/notesSlides/notesSlide1.xml")).toBe(true);
    expect(zip.has("ppt/notesMasters/notesMaster1.xml")).toBe(true);
    expect(zip.get("ppt/notesSlides/notesSlide1.xml")!.toString("utf8")).toContain("Speaker notes line 1");
    const x1 = zip.get("ppt/slides/slide1.xml")!.toString("utf8");
    const x2 = zip.get("ppt/slides/slide2.xml")!.toString("utf8");
    expect(x1).toContain("<a:gradFill");
    expect(x1).toContain('advTm="5000"');
    expect(x2).toContain('<p:sld xmlns:a=');
    expect(x2).toContain('show="0"');
    expect(x2).toContain("<a:blipFill>");
    expect(zip.get("ppt/presProps.xml")!.toString("utf8")).toContain('<p:showPr loop="1">');
    expect(zip.get("ppt/slideMasters/slideMaster1.xml")!.toString("utf8")).toContain('<p:hf sldNum="1" dt="1" ftr="1"/>');
    expect(zip.get("ppt/slideLayouts/slideLayout1.xml")!.toString("utf8")).toContain('name="Title &amp; Content"');
    for (const code of ["NATIVE_BG_GRADIENT", "NATIVE_BG_IMAGE", "NATIVE_HIDDEN", "NATIVE_NOTES",
      "NATIVE_ADVANCE", "NATIVE_LOOP", "NATIVE_LAYOUT", "NATIVE_FOOTER_VISIBILITY"]) {
      expect(ledger.some((e) => e.code === code && e.category === "carried"), code).toBe(true);
    }
    expect(back.doc.slides[0].notes).toContain("Speaker notes line 1");
    expect(back.doc.slides[0].advance).toEqual({ afterMs: 5000 });
    expect(back.doc.slides[1].hidden).toBe(true);
  });
});
