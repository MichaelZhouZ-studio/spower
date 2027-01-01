/**
 * v0.5.5 Step 4 · Path B direct manipulation neutrality.
 * Verifies that Moveable geometry patches on the four injected surface
 * placeholders (table/chart/media/svg) write back to the ORIGINAL .ppjs
 * element fields (not only the injected DOM), while the Path B sidecar,
 * unknown fields, validateDocument and C1 round-trip remain untouched.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateDocument } from "@local/slidekit";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { toSlideKit, fromSlideKit, type SlideKitDeck } from "../src/adapter/slidekitAdapter";
import { extendedElementId, surfaceStamp } from "../src/app/surfaces";
import type { PpjsDoc } from "../src/model";

function fixture(): PpjsDoc {
  return parseCanon(readFileSync(resolve("tests/fixtures/table-chart.ppjs"), "utf8"));
}

describe("v0.5.5 Path B direct manipulation neutrality", () => {
  it("all four extended types become selectable slidekit hosts carrying ppjsType/ppjsData", () => {
    const deck = toSlideKit(fixture()).value;
    const hosts = deck.slides.flatMap((s) => s.elements as Array<Record<string, unknown>>)
      .filter((e) => extendedElementId(e) !== null);
    expect(hosts.map((h) => h.ppjsType).sort()).toEqual(["chart", "media", "svg", "table"]);
    for (const h of hosts) {
      expect(h.type).toBe("shape");
      expect(h.shape).toBe("rect");
      expect(h.locked).toBe(false);
      expect(h.ppjsData).toBeTruthy();
      expect(typeof surfaceStamp(h)).toBe("string");
    }
    expect(() => validateDocument(JSON.parse(JSON.stringify(deck)))).not.toThrow();
  });

  it("Moveable geometry patch on a Path B host writes back to the original .ppjs element", () => {
    const before = fixture();
    const deck = toSlideKit(before).value;
    const tableHost = (deck.slides[1].elements as Array<Record<string, unknown>>)
      .find((e) => e.ppjsType === "table")!;
    // Simulate SlideKit Moveable finish() → store.updateElements([{id, patch}])
    Object.assign(tableHost, { x: 520, y: 940, width: 1420, height: 620 });
    const after = fromSlideKit(deck).value;
    const ops = diffDocs(before, after);
    const tablePath = "slides[1].elements[3]";
    // Adapter normalizes unrelated text fontFamily/radius defaults; only
    // geometry on the Path B element may change.
    expect(ops.map((o) => o.path).filter((p) => /\.(x|y|w|h)$/.test(p)).sort()).toEqual([
      `${tablePath}.h`, `${tablePath}.w`, `${tablePath}.x`, `${tablePath}.y`,
    ]);
    expect(ops.map((o) => o.path).filter((p) => p.includes("cells") || p.includes("ppjsData"))).toEqual([]);
    // Table payload (cells/style/option) untouched
    expect(after.slides[1].elements[3]).toMatchObject({
      type: "table",
      columns: (before.slides[1].elements[3] as { columns: unknown }).columns,
      rows: (before.slides[1].elements[3] as { rows: unknown }).rows,
    });
  });

  it("toSlideKit(fromSlideKit(deck)) structural diff = 0 for all Path B hosts", () => {
    const doc = fixture();
    const deck1 = toSlideKit(doc).value;
    const back = fromSlideKit(deck1).value;
    const deck2 = toSlideKit(back).value;
    expect(diffDocs(deck1, deck2)).toEqual([]);
    expect(() => validateDocument(JSON.parse(JSON.stringify(deck2)))).not.toThrow();
  });

  it("unknown fields on Path B elements survive direct geometry edits and canon", () => {
    const doc = fixture();
    (doc.slides[1].elements[3] as Record<string, unknown>).vendorNote = "keep-me";
    const deck: SlideKitDeck = toSlideKit(doc).value;
    const host = (deck.slides[1].elements as Array<Record<string, unknown>>).find((e) => e.ppjsType === "table")!;
    host.x = 999;
    const out = serializeCanon(fromSlideKit(deck).value);
    expect(out).toContain("vendorNote");
    expect(out).toContain("keep-me");
    expect(serializeCanon(parseCanon(out))).toBe(out);
  });
});
