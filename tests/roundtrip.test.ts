import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalize, resolveSize, scaleOf, createStarterDeck, mintId, type PpjsDoc } from "../src/model";
import { serializeCanon, parseCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { savePpjsFile } from "../src/io/saveFile";
import { toSlideKit, fromSlideKit, rescalePpjs } from "../src/adapter/slidekitAdapter";

const FIX = (name: string) => resolve(__dirname, "fixtures", name);
const read = (name: string) => readFileSync(FIX(name), "utf8");
const load = (name: string): PpjsDoc => parseCanon(read(name));

describe("canonical round trip", () => {
  it("canon(canon(x)) is byte-identical (idempotent)", () => {
    const once = serializeCanon(load("minimal.ppjs"));
    const twice = serializeCanon(parseCanon(once));
    expect(twice).toBe(once);
  });

  it("parse(canon(x)) deep-equals normalized parse(x)", () => {
    const doc = load("v1.ppjs");
    const canon = serializeCanon(doc);
    expect(parseCanon(canon)).toEqual(normalize(JSON.parse(read("v1.ppjs"))));
  });

  it("unknown fields survive canon and the SlideKit adapter round trip", () => {
    const raw = JSON.parse(read("v1.ppjs")) as Record<string, unknown>;
    raw.customTopLevel = { keep: true, nested: { list: [1, 2] } };
    (raw.slides as Record<string, unknown>[])[2].futureSlideField = "kept";
    ((raw.slides as Record<string, unknown>[])[2].elements as Record<string, unknown>[])[0].futureElementField = 42;
    const doc = normalize(raw);
    const throughCanon = parseCanon(serializeCanon(doc));
    expect((throughCanon as unknown as Record<string, unknown>).customTopLevel).toEqual({ keep: true, nested: { list: [1, 2] } });
    expect((throughCanon.slides[2] as unknown as Record<string, unknown>).futureSlideField).toBe("kept");
    expect(((throughCanon.slides[2].elements[0] as unknown) as Record<string, unknown>).futureElementField).toBe(42);

    const deck = toSlideKit(throughCanon).value;
    const back = fromSlideKit(deck).value;
    expect((back as unknown as Record<string, unknown>).customTopLevel).toEqual({ keep: true, nested: { list: [1, 2] } });
    expect((back.slides[2] as unknown as Record<string, unknown>).futureSlideField).toBe("kept");
    expect(((back.slides[2].elements[0] as unknown) as Record<string, unknown>).futureElementField).toBe(42);
  });

  it("save → load → save is byte-identical (write-then-read-back discipline)", () => {
    const tmp = resolve(__dirname, "out", "roundtrip-tmp.ppjs");
    const doc = load("v1.ppjs");
    savePpjsFile(tmp, doc);
    const first = readFileSync(tmp, "utf8");
    savePpjsFile(tmp, parseCanon(first));
    expect(readFileSync(tmp, "utf8")).toBe(first);
  });
});

describe("validation", () => {
  it("minimal fixture: OK, 0 problems", () => {
    expect(validateDoc(load("minimal.ppjs"))).toEqual([]);
  });

  const badCases: [string, string][] = [
    ["bad-format.ppjs", "format"],
    ["bad-version.ppjs", "version"],
    ["bad-duplicate-id.ppjs", "duplicate element id"],
    ["bad-target.ppjs", "does not exist in this slide"],
    ["bad-order.ppjs", "continuous"],
    ["bad-duration.ppjs", "non-negative"],
    ["bad-script.ppjs", "</script"],
    ["bad-tag.ppjs", "not allowed"],
    ["bad-custom-nosize.ppjs", "custom"],
  ];
  for (const [file, needle] of badCases) {
    it(`${file}: error with a path mentioning ${JSON.stringify(needle)}`, () => {
      const issues = validateDoc(load(file));
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((i) => i.message.includes(needle))).toBe(true);
      expect(errors[0].path).not.toBe("");
    });
  }

  it("4K magnitude: small title fontSize triggers warning, not error", () => {
    const doc = load("minimal.ppjs");
    (doc.slides[0].elements[0] as { fontSize: number }).fontSize = 60; // title floor 84
    const issues = validateDoc(doc);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(issues.some((i) => i.severity === "warning" && i.path.endsWith(".fontSize") && i.message.includes("4K magnitude"))).toBe(true);
  });

  it("same element id across slides is legal (morph continuity)", () => {
    const doc = load("v1.ppjs");
    const ids = doc.slides.map((s) => s.elements.map((e) => e.id).join(","));
    expect(ids[1]).toContain("subtitle");
    expect(ids[2]).toContain("subtitle");
    expect(validateDoc(doc)).toEqual([]);
  });
});

describe("ratio derivation and custom scale", () => {
  it("derives 4K sizes for 16:9 and 4:3", () => {
    expect(resolveSize({ ratio: "16:9" })).toEqual({ width: 3840, height: 2160 });
    expect(resolveSize({ ratio: "4:3" })).toEqual({ width: 2880, height: 2160 });
  });

  it("declared size wins over ratio default", () => {
    expect(resolveSize({ ratio: "16:9", size: { width: 1920, height: 1080 } })).toEqual({ width: 1920, height: 1080 });
  });

  it("custom reports scale = height / 2160", () => {
    const doc = load("ratio-custom.ppjs");
    expect(scaleOf(resolveSize(doc))).toBeCloseTo(1125 / 2160);
    const issues = validateDoc(doc);
    expect(issues.some((i) => i.path === "size" && i.message.includes("scale ="))).toBe(true);
  });

  it("rescalePpjs scales geometry linearly by height factor", () => {
    const doc = load("ratio-4x3.ppjs"); // 2880x2160
    const scaled = rescalePpjs(doc, { width: 1440, height: 1080 });
    expect(scaled.size).toEqual({ width: 1440, height: 1080 });
    const el = scaled.slides[1].elements[2] as { x: number; w: number; shape: string; strokeWidth?: number };
    expect(el.x).toBe(144);
    expect(el.w).toBe(600);
    expect(el.strokeWidth).toBe(3);
  });
});

describe("escaping and identity invariants", () => {
  it("canon output escapes every < as \\u003c", () => {
    const doc = load("minimal.ppjs");
    (doc.slides[0].elements[1] as { html: string }).html = "a<b tag & stuff";
    const text = serializeCanon(doc);
    expect(text).not.toMatch(/</);
    expect(text).toContain("\\u003c");
    expect((parseCanon(text).slides[0].elements[1] as { html: string }).html).toBe("a<b tag & stuff");
  });

  it("docId is minted once and preserved; format/version unchanged", () => {
    const doc = createStarterDeck("t");
    const back = fromSlideKit(toSlideKit(doc).value).value;
    expect(back.docId).toBe(doc.docId);
    expect(back.format).toBe("spower/slides");
    expect(back.version).toBe(1);
  });

  it("mintId is deterministic and collision-free", () => {
    const doc = createStarterDeck("t");
    expect(mintId(doc, "slide")).toBe("slide-1");
    doc.slides.push({ ...doc.slides[0], id: "s2", elements: [], steps: [] });
    expect(mintId(doc, "slide")).toBe("slide-1");
    doc.slides.push({ ...doc.slides[0], id: "slide-1", elements: [], steps: [] });
    expect(mintId(doc, "slide")).toBe("slide-2");
  });
});

describe("spctl diff semantics (library level)", () => {
  it("v1 vs v2 differs in exactly one place: slides[2].steps[0].actions[0].durationMs", () => {
    const ops = diffDocs(load("v1.ppjs"), load("v2.ppjs"));
    expect(ops).toHaveLength(1);
    expect(ops[0].op).toBe("change");
    expect(ops[0].path).toBe("slides[2].steps[0].actions[0].durationMs");
    expect(ops[0].before).toBe(600);
    expect(ops[0].after).toBe(300);
  });

  it("canon output of v1 and v2 also differs in exactly one place", () => {
    const ops = diffDocs(parseCanon(serializeCanon(load("v1.ppjs"))), parseCanon(serializeCanon(load("v2.ppjs"))));
    expect(ops).toHaveLength(1);
  });
});

describe("SlideKit adapter mapping", () => {
  it("maps px→pt (×0.75) and back without drift for typical sizes", () => {
    const doc = load("minimal.ppjs");
    const deck = toSlideKit(doc).value;
    expect(deck.width).toBe(3840);
    expect(deck.height).toBe(2160);
    const t = deck.slides[0].elements[0];
    expect(t.fontSize).toBe(189); // 252px * 0.75
    const back = fromSlideKit(deck).value;
    expect((back.slides[0].elements[0] as { fontSize: number }).fontSize).toBe(252);
  });

  it("remaps duplicate element ids across slides and restores them", () => {
    const doc = load("v1.ppjs"); // "subtitle" exists on slides 2 and 3
    const deck = toSlideKit(doc).value;
    const deckIds = deck.slides.flatMap((s) => s.elements.map((e) => e.id));
    expect(new Set(deckIds).size).toBe(deckIds.length); // globally unique
    const back = fromSlideKit(deck).value;
    expect((back.slides[1].elements[1] as { id: string }).id).toBe("subtitle");
    expect((back.slides[2].elements[0] as { id: string }).id).toBe("subtitle");
  });

  it("preserves steps (animations) through the adapter", () => {
    const doc = load("v1.ppjs");
    const back = fromSlideKit(toSlideKit(doc).value).value;
    expect(back.slides[1].steps).toEqual(doc.slides[1].steps);
  });

  it("converts <b>/<br> html to Tiptap and back", () => {
    const doc = load("minimal.ppjs");
    (doc.slides[0].elements[1] as { html: string }).html = "普通<b>加粗</b><br>第二行<i>斜体</i>";
    const deck = toSlideKit(doc).value;
    type TNode = { type: string; text?: string; marks?: { type: string }[]; content?: TNode[] };
    const para = (deck.slides[0].elements[1].content as TNode).content?.[0];
    expect(para?.type).toBe("paragraph");
    expect(para?.content?.some((n) => n.type === "hardBreak")).toBe(true);
    expect(para?.content?.some((n) => n.marks?.some((m) => m.type === "bold"))).toBe(true);
    const back = fromSlideKit(deck).value;
    expect((back.slides[0].elements[1] as { html: string }).html).toBe("普通<b>加粗</b><br>第二行<i>斜体</i>");
  });

  it("shape rect with radius maps to roundRect and restores radius", () => {
    const doc = load("v1.ppjs");
    const deck = toSlideKit(doc).value;
    expect(deck.slides[1].elements[2].shape).toBe("roundRect");
    const back = fromSlideKit(deck).value;
    const el = back.slides[1].elements[2] as { shape: string; radius?: number };
    expect(el.shape).toBe("rect");
    expect(el.radius).toBe(24);
  });
});

describe("v0.2.0 extended elements (table/chart/media/svg)", () => {
  it("table-chart fixture validates with 0 problems", () => {
    expect(validateDoc(load("table-chart.ppjs"))).toEqual([]);
  });

  it("canon round trip preserves cells, option, unknown fields and restores defaults", () => {
    const doc = load("table-chart.ppjs");
    const table = doc.slides[1].elements.find((e) => e.type === "table") as Record<string, unknown>;
    const chart = doc.slides[1].elements.find((e) => e.type === "chart") as Record<string, unknown>;
    expect(table.customTag).toEqual({ note: "unknown field must survive" });
    expect((chart.option as Record<string, unknown>).unknownOption).toEqual({ keep: "me" });
    const through = parseCanon(serializeCanon(doc));
    const t2 = through.slides[1].elements.find((e) => e.type === "table") as Record<string, unknown>;
    const c2 = through.slides[1].elements.find((e) => e.type === "chart") as Record<string, unknown>;
    expect(t2).toEqual(table);
    expect(c2).toEqual(chart);
    // defaults: header:true kept through normalize, zebra:true survives, bold:false stripped
    expect(t2.header).toBe(true);
    expect((t2.style as Record<string, unknown>).zebra).toBe(true);
  });

  it("diff pinpoints a single cell change", () => {
    const a = load("table-chart.ppjs");
    const b = JSON.parse(JSON.stringify(a));
    const table = b.slides[1].elements.find((e: { type: string }) => e.type === "table");
    table.rows[1].cells[1].html = "1,999";
    const ops = diffDocs(a, b);
    expect(ops.length).toBe(1);
    expect(ops[0].path).toContain("rows[1].cells[1].html");
  });

  it("diff pinpoints a single option leaf change", () => {
    const a = load("table-chart.ppjs");
    const b = JSON.parse(JSON.stringify(a));
    const chart = b.slides[1].elements.find((e: { type: string }) => e.type === "chart");
    chart.option.series[0].data[0] = 999;
    const ops = diffDocs(a, b);
    expect(ops.length).toBe(1);
    expect(ops[0].path).toContain("option.series[0].data[0]");
  });

  it("rescalePpjs scales table columns and chart option fontSize leaves linearly", () => {
    const doc = load("table-chart.ppjs");
    const out = rescalePpjs(doc, { width: 1920, height: 1080 }); // factor 0.5
    const table = out.slides[1].elements.find((e) => e.type === "table") as Record<string, unknown>;
    const chart = out.slides[1].elements.find((e) => e.type === "chart") as Record<string, unknown>;
    expect((table.columns as Array<{ w: number }>).map((c) => c.w)).toEqual([250, 200, 200]);
    const opt = chart.option as Record<string, unknown>;
    expect((opt.title as { textStyle: { fontSize: number } }).textStyle.fontSize).toBe(24);
    expect((opt.series as Array<{ label: { fontSize: number } }>)[0].label.fontSize).toBe(22);
    expect((opt.xAxis as { axisLabel: { fontSize: number } }).axisLabel.fontSize).toBe(22);
    expect((opt.legend as { textStyle: { fontSize: number } }).textStyle.fontSize).toBe(22);
    // non-fontSize values untouched
    expect((opt.series as Array<{ data: number[] }>)[0].data).toEqual([1200, 1450, 1780]);
  });

  const newBadCases: [string, string][] = [
    ["bad-table-rows.ppjs", "declares 2 columns"],
    ["bad-table-colw.ppjs", "column width"],
    ["bad-table-celltag.ppjs", "not allowed"],
    ["bad-chart-source.ppjs", "does not exist in this slide"],
    ["bad-chart-exec.ppjs", "executable string"],
    ["bad-media-kind.ppjs", 'kind must be video | audio'],
  ];
  for (const [file, needle] of newBadCases) {
    it(`${file}: error mentioning ${JSON.stringify(needle)}`, () => {
      const issues = validateDoc(load(file));
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((i) => i.message.includes(needle))).toBe(true);
    });
  }
});

describe("v0.2.0 Path B adapter (extended elements over placeholders)", () => {
  it("toSlideKit→fromSlideKit canonical bytes are identical for extended elements", () => {
    const doc = load("table-chart.ppjs");
    const back = fromSlideKit(toSlideKit(doc).value).value;
    expect(serializeCanon(back)).toBe(serializeCanon(doc));
  });

  it("toSlideKit(fromSlideKit(deck)) structural diff = 0", () => {
    const doc = load("table-chart.ppjs");
    const deck1 = toSlideKit(doc).value;
    const back = fromSlideKit(deck1).value;
    const deck2 = toSlideKit(back).value;
    expect(diffDocs(deck1 as unknown as PpjsDoc, deck2 as unknown as PpjsDoc).length).toBe(0);
  });

  it("unknown fields on extended elements survive the double round trip", () => {
    const doc = load("table-chart.ppjs");
    const back = fromSlideKit(toSlideKit(doc).value).value;
    const table = back.slides[1].elements.find((e) => e.type === "table") as Record<string, unknown>;
    const chart = back.slides[1].elements.find((e) => e.type === "chart") as Record<string, unknown>;
    expect(table.customTag).toEqual({ note: "unknown field must survive" });
    expect((chart.option as Record<string, unknown>).unknownOption).toEqual({ keep: "me" });
  });

  it("placeholder deck passes SlideKit's own validateDocument", async () => {
    const { validateDocument } = await import("@local/slidekit");
    const deck = toSlideKit(load("table-chart.ppjs")).value;
    expect(() => validateDocument(JSON.parse(JSON.stringify(deck)))).not.toThrow();
  });

  it("setTableCell mutates cells in place (data model basis for canvas editing)", async () => {
    const { setTableCell } = await import("../src/app/surfaces");
    const doc = load("table-chart.ppjs");
    const table = doc.slides[1].elements.find((e) => e.type === "table") as unknown as Record<string, unknown>;
    setTableCell(table, 1, 1, "updated");
    expect(((table.rows as Array<{ cells: Array<{ html: string }> }>)[1].cells[1]).html).toBe("updated");
    expect(validateDoc(doc).filter((i) => i.severity === "error").length).toBe(0);
  });
});

describe("v0.2.0 chart source={tableId} linkage (Bento-style)", () => {
  it("chartOptionFromTable derives categories and series from the linked table", async () => {
    const { chartOptionFromTable } = await import("../src/app/surfaces");
    const doc = load("table-chart.ppjs");
    const slide2 = doc.slides[1].elements as unknown as Array<Record<string, unknown>>;
    const table = slide2.find((e) => e.type === "table") as Record<string, unknown>;
    const chart = slide2.find((e) => e.type === "chart") as Record<string, unknown>;
    const merged = chartOptionFromTable(chart.option as Record<string, unknown>, table);
    expect((merged.xAxis as { data: string[] }).data).toEqual(["Q1", "Q2", "Q3"]);
    expect((merged.series as Array<{ name: string; data: number[] }>)[0].name).toBe("营收");
    expect((merged.series as Array<{ data: number[] }>)[0].data).toEqual([1200, 1450, 1780]);
  });
});

describe("v0.2.0 4K magnitude regression for new elements", () => {
  it("chart option fontSize below the floor triggers a warning with a full leaf path", () => {
    const doc = load("table-chart.ppjs");
    const chart = doc.slides[1].elements.find((e) => e.type === "chart") as Record<string, unknown>;
    ((chart.option as Record<string, unknown>).series as Array<Record<string, unknown>>)[0].label = { fontSize: 20 };
    const issues = validateDoc(doc);
    const warns = issues.filter((i) => i.severity === "warning" && i.message.includes("chart fontSize"));
    expect(warns.length).toBeGreaterThan(0);
    expect(warns[0].path).toContain(".option.series[0].label.fontSize");
  });

  it("chart option fontSize at/above the floor is silent; 4:3 ratio keeps floors equal", () => {
    const doc = load("table-chart.ppjs");
    expect(validateDoc(doc)).toEqual([]);
    const four3 = JSON.parse(JSON.stringify(doc)) as typeof doc;
    four3.ratio = "4:3";
    four3.size = { width: 2880, height: 2160 };
    expect(validateDoc(four3).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("rescalePpjs on custom canvas scales media geometry and table columns (custom ratio)", () => {
    const doc = load("table-chart.ppjs");
    const out = rescalePpjs(doc, { width: 2000, height: 1125 }); // factor 1125/2160
    const media = out.slides[1].elements.find((e) => e.type === "media") as Record<string, unknown>;
    expect(media.w).toBe(333); // 640 * (1125/2160) rounded
    expect(media.x).toBe(1042); // 2000 * (1125/2160) rounded
    const table = out.slides[1].elements.find((e) => e.type === "table") as Record<string, unknown>;
    expect((table.columns as Array<{ w: number }>).map((c) => c.w)).toEqual([260, 208, 208]);
  });
});
