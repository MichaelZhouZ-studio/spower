/**
 * v0.7.0 Step 3 dual-acceptance regression tests.
 * Guards the C1/B1 adapter round trip and PPTX no-silent-drop invariants.
 */
import { describe, it, expect } from "vitest";
import { createStarterDeck } from "../src/model";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { toSlideKit, fromSlideKit, type SlideKitElement } from "../src/adapter/slidekitAdapter";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";

const PNG_1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

function minimalDoc() {
  const d = createStarterDeck("C1 回归") as unknown as Record<string, unknown>;
  const slide = (d.slides as Array<Record<string, unknown>>)[0];
  // Minimal elements: no explicit fontFamily/fontSize/color/fill/stroke/strokeWidth
  slide.elements = [
    { id: "t1", type: "text", x: 100, y: 100, w: 900, h: 200, html: '标题 <a href="#s1">跳转</a>' },
    { id: "im1", type: "image", x: 1100, y: 100, w: 400, h: 300, src: PNG_1, crop: { left: 0.1 } },
    { id: "sh1", type: "shape", shape: "rect", x: 100, y: 400, w: 400, h: 200,
      fillGradient: { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#203040" }] } },
  ];
  const out = parseCanon(JSON.stringify(d));
  return out;
}

describe("v0.7.0 Step 3 dual acceptance", () => {
  it("adapter round trip invents no native defaults and preserves inline links/data-URI images", () => {
    const doc = minimalDoc();
    expect(validateDoc(doc).filter((x) => x.severity === "error")).toEqual([]);
    const deck = toSlideKit(doc).value;
    const restored = fromSlideKit(deck).value;
    const ops = diffDocs(doc, restored).filter((o) => o.path !== "pptxRaw");
    expect(ops.map((o) => o.path)).toEqual([]);
    expect(serializeCanon(parseCanon(serializeCanon(restored)))).toBe(serializeCanon(restored));
    expect((restored.slides[0].elements[0] as { html?: string }).html).toBe('标题 <a href="#s1">跳转</a>');
    expect((restored.slides[0].elements[1] as { src?: string }).src).toBe(PNG_1);
    expect(Object.keys(restored.assets ?? {})).toEqual([]);
  });

  it("ppjsNativeDefaults only suppresses untouched display defaults, not real edits", () => {
    const doc = minimalDoc();
    const deck = toSlideKit(doc).value;
    const t = deck.slides[0].elements[0] as SlideKitElement;
    expect((t.ppjsNativeDefaults as Record<string, unknown>).fontFamily).toBeDefined();
    // User edits fontSize in the editor → must survive into .ppjs
    t.fontSize = 40;
    deck.slides[0].background = "#224466";
    const restored = fromSlideKit(deck).value;
    expect((restored.slides[0].elements[0] as { fontSize?: number }).fontSize).toBe(53.33);
    expect(restored.slides[0].background).toBe("#224466");
    expect((restored.slides[0].elements[0] as { fontFamily?: string }).fontFamily).toBeUndefined();
  });

  it("PPTX keeps solid background in PPTX_RAW when a gradient overrides <p:bg>", () => {
    const doc = minimalDoc() as unknown as Record<string, unknown>;
    const slide = (doc.slides as Array<Record<string, unknown>>)[0];
    slide.background = "#101418";
    slide.backgroundGradient = { stops: [{ at: 0, color: "#ED7D31" }, { at: 1, color: "#203040" }], angle: 135 };
    const canonical = parseCanon(JSON.stringify(doc));
    const exported = ppjsToPptx(canonical);
    expect(exported.ledger.some((e) => e.code === "NATIVE_BG_GRADIENT" && e.category === "carried")).toBe(true);
    expect(exported.ledger.some((e) => e.code === "DROP_BG_SOLID_OVERRIDDEN" && e.category === "dropped")).toBe(true);
    const back = pptxToPptxRoundTrip(exported.pptx);
    expect(diffDocs(canonical, back).filter((o) => o.path !== "pptxRaw").map((o) => o.path)).toEqual([]);
  });
});

function pptxToPptxRoundTrip(pptx: Buffer) {
  return pptxToPpjs(pptx).doc;
}
