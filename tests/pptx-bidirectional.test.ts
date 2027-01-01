import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { resolveSize } from "../src/model";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";
import { EMU_PER_UNIT, emu, unitsFromEmu } from "../src/pptx/ooxml";

describe("v0.6.0 Step 2/3: PPTX bidirectional static/element/timing closure", () => {
  const fixture = (name: string) => parseCanon(readFileSync(`tests/fixtures/${name}`, "utf8"));

  it("produces a structurally valid OOXML package with 2160-basis linear EMU scaling", () => {
    for (const name of ["minimal.ppjs", "v1.ppjs"] as const) {
      const doc = fixture(name);
      const { width: w, height: h } = resolveSize(doc);
      const { pptx } = ppjsToPptx(doc);
      const zip = readZip(pptx);
      for (const part of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml",
        "ppt/_rels/presentation.xml.rels", "ppt/slideMasters/slideMaster1.xml",
        "ppt/slideLayouts/slideLayout1.xml", "ppt/theme/theme1.xml", "docProps/custom.xml"]) {
        expect(zip.has(part), `${name} missing ${part}`).toBe(true);
      }
      const pres = zip.get("ppt/presentation.xml")!.toString("utf8");
      expect(pres).toContain(`cx="${emu(w)}" cy="${emu(h)}"`);
      expect(EMU_PER_UNIT).toBe(3175);
      expect(unitsFromEmu(emu(w))).toBe(w);
      expect(unitsFromEmu(emu(h))).toBe(h);
    }
  });

  it("keeps all four Path B element types + placeholders available before and after PPTX round trip", () => {
    const src = fixture("table-chart.ppjs");
    const { pptx } = ppjsToPptx(src);
    const back = pptxToPpjs(pptx).doc;
    const typesOf = (d: typeof src) => d.slides.flatMap((s) => s.elements.map((e) => e.type)).sort();
    expect(typesOf(back)).toEqual(typesOf(src));
    expect(validateDoc(back).filter((i) => i.severity === "error")).toEqual([]);
    expect(diffDocs(src, back).filter((o) => o.path !== "pptxRaw")).toEqual([]);
    // C1 double-source consistency: canonical idempotent on both sides
    expect(serializeCanon(parseCanon(serializeCanon(back)))).toBe(serializeCanon(back));
  });

  it("injects native <p:timing> for the PPTX-safe 12-effect vocabulary with trigger parity", () => {
    // Build a deck that exercises every one of the 12 effects (no-downgrade vocabulary).
    const base = fixture("minimal.ppjs") as unknown as Record<string, unknown>;
    const slide0 = (base.slides as Array<Record<string, unknown>>)[0];
    const effects = ["appear", "fade", "flyIn", "wipe", "zoomIn", "floatIn",
      "pulse", "spin", "disappear", "fadeOut", "flyOut", "motionPath"];
    const types: Record<string, string> = {
      appear: "fadeIn", fade: "fadeIn", flyIn: "fadeIn", wipe: "fadeIn", zoomIn: "fadeIn", floatIn: "fadeIn",
      pulse: "move", spin: "move", disappear: "fadeOut", fadeOut: "fadeOut", flyOut: "fadeOut", motionPath: "move",
    };
    const triggers = ["onClick", "withPrevious", "afterPrevious"];
    slide0.steps = effects.map((effect, i) => ({
      id: `s${i}`, order: i, trigger: { type: triggers[i % 3] },
      actions: [{
        type: types[effect], effect, targetShapeIds: ["title"], durationMs: 500, delayMs: 0,
        ...(effect === "flyIn" || effect === "wipe" || effect === "flyOut" ? { direction: "bottom" } : {}),
        ...(effect === "motionPath" ? { path: [{ x: 0, y: 0 }, { x: 0.2, y: 0.1 }] } : {}),
      }],
    }));
    const doc = parseCanon(JSON.stringify(base));
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
    const { pptx, ledger } = ppjsToPptx(doc);
    const slideXml = readZip(pptx).get("ppt/slides/slide1.xml")!.toString("utf8");
    expect(slideXml).toContain("<p:timing>");
    expect(slideXml).toContain('nodeType="clickEffect"');
    expect(slideXml).toContain('nodeType="withEffect"');
    expect(slideXml).toContain('nodeType="afterEffect"');
    for (const cls of ['presetClass="entr"', 'presetClass="emph"', 'presetClass="exit"', 'presetClass="path"']) {
      expect(slideXml).toContain(cls);
    }
    expect(ledger.filter((e) => e.code === "NATIVE_TIMING")).toHaveLength(12);
    const back = pptxToPpjs(pptx);
    expect(back.doc.slides[0]?.steps?.length).toBe(12);
    expect(diffDocs(doc, back.doc).filter((o) => o.path !== "pptxRaw")).toEqual([]);
  });

  it("grades native → approximated → json-only without silent drops (stable code/source/explanation)", () => {
    const src = fixture("anim-nested.ppjs");
    const { ledger, raw } = ppjsToPptx(src);
    expect(ledger.some((e) => e.code === "NATIVE_TIMING" && e.category === "carried")).toBe(true);
    expect(ledger.some((e) => e.code === "APPROX_GROUP_FLATTEN" && e.category === "approximated")).toBe(true);
    expect(ledger.some((e) => e.code === "APPROX_MORPH" && e.category === "approximated")).toBe(true);
    for (const code of ["DROP_WHEN", "DROP_GROUP_TRIGGER", "DROP_MOTION_TOKENS",
      "DROP_TOKEN_REF", "DROP_MOTION_FACTS_SEED", "DROP_GROUP_NODE_ID"]) {
      const hit = ledger.find((e) => e.code === code);
      expect(hit, `missing ${code}`).toBeDefined();
      expect(hit?.category).toBe("dropped");
      expect(hit?.source.length).toBeGreaterThan(0);
      expect(hit?.explanation.length).toBeGreaterThan(0);
      expect(raw.fields[hit?.source ?? ""]).toBeDefined();
    }
    for (const e of ledger.filter((x) => x.category === "approximated")) {
      expect(e.source.length).toBeGreaterThan(0);
      expect(e.explanation.length).toBeGreaterThan(0);
    }
  });

  it("no-downgrade: bad-unknown-effect remains rejected upstream, never silently exported", () => {
    const bad = parseCanon(readFileSync("tests/fixtures/bad-unknown-effect.ppjs", "utf8"));
    const issues = validateDoc(bad);
    expect(issues.some((i) => i.severity === "error" && /effect/i.test(i.message))).toBe(true);
  });

  it("A1 single-field diff and C1 double-source consistency are untouched", () => {
    const v1 = fixture("v1.ppjs");
    const v2 = fixture("v2.ppjs");
    const ops = diffDocs(v1, v2);
    expect(ops.length).toBe(1);
    expect(serializeCanon(parseCanon(serializeCanon(v1)))).toBe(serializeCanon(v1));
  });
});
