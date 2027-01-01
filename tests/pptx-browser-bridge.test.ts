/**
 * v0.7.0 F55/F56: browser PPTX bridge validation without a browser.
 * Node 22 provides the same Web Streams CompressionStream/DecompressionStream
 * as Edge, so this exercises the real stored-ZIP conversion path.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";
import { installBrowserBufferPolyfill, storedZipOf } from "../src/app/pptxBrowser";

describe("v0.7.0 browser PPTX bridge", () => {
  it("inflates deflate PPTX via Web Streams into stored ZIP with identical .ppjs", async () => {
    const doc = parseCanon(readFileSync("tests/fixtures/v070-basic.ppjs", "utf8"));
    const deflated = ppjsToPptx(doc); // method 8 (CLI default)
    const stored = await storedZipOf(deflated.pptx);
    expect(readZip(Buffer.from(stored) as never).size).toBe(readZip(deflated.pptx).size);
    const back = pptxToPpjs(stored as never);
    expect(diffDocs(doc, back.doc).filter((o) => o.path !== "pptxRaw").map((o) => o.path)).toEqual([]);
    expect(serializeCanon(parseCanon(serializeCanon(back.doc)))).toBe(serializeCanon(back.doc));
  });

  it("stored export from ppjsToPptx(zipMethod=0) round trips through the same reader", async () => {
    const doc = parseCanon(readFileSync("tests/fixtures/table-chart.ppjs", "utf8"));
    const stored = ppjsToPptx(doc, undefined, 0).pptx;
    await expect(storedZipOf(stored)).resolves.toBeInstanceOf(Uint8Array);
    const back = pptxToPpjs(stored);
    expect(diffDocs(doc, back.doc).filter((o) => o.path !== "pptxRaw").map((o) => o.path)).toEqual([]);
  });

  it("minimal Buffer polyfill suffices for the full OOXML export/import cycle", async () => {
    const original = globalThis.Buffer;
    try {
      // Simulate a browser where global Buffer does not exist.
      (globalThis as unknown as { Buffer?: unknown }).Buffer = undefined;
      installBrowserBufferPolyfill();
      const poly = globalThis.Buffer;
      expect(poly.from("SQ==", "base64").toString("utf8")).toBe("I");
      const doc = parseCanon(readFileSync("tests/fixtures/v070-basic.ppjs", "utf8"));
      const stored = ppjsToPptx(doc, undefined, 0).pptx;
      const inflated = await storedZipOf(new Uint8Array(stored));
      const back = pptxToPpjs(inflated as never);
      expect(diffDocs(doc, back.doc).filter((o) => o.path !== "pptxRaw").map((o) => o.path)).toEqual([]);
    } finally {
      globalThis.Buffer = original;
    }
  });
});
