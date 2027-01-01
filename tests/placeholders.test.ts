/**
 * v0.5.5 Step 3 · placeholder & WYSIWYG magnitude tests.
 * Placeholders are real .ppjs TextElement records (id, geometry, font size,
 * theme font/color), linearly scaled from the 2160-height 4K baseline and
 * free of 4K magnitude warnings / validation errors.
 */
import { describe, it, expect } from "vitest";
import {
  createStarterDeck, placeholderElements,
  PLACEHOLDER_TITLE_TEXT, PLACEHOLDER_SUBTITLE_TEXT,
  type PpjsDoc,
} from "../src/model";
import { validateDoc } from "../src/validate";
import { serializeCanon, parseCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";

function docWithPlaceholders(width = 3840, height = 2160): PpjsDoc {
  const doc = createStarterDeck("占位符测试", { ratio: "custom", size: { width, height } });
  doc.slides[0].elements = placeholderElements(String(doc.slides[0].id), { width, height }, doc.theme);
  return doc;
}

describe("v0.5.5 placeholders & 4K WYSIWYG", () => {
  it("placeholders are real text elements with id/geometry/font/color, not fake overlay text", () => {
    const doc = docWithPlaceholders();
    const [title, subtitle] = doc.slides[0].elements;
    expect(title.type).toBe("text");
    expect(subtitle.type).toBe("text");
    expect(title.id).toBe("s1-title");
    expect(subtitle.id).toBe("s1-subtitle");
    expect(title.html).toBe(PLACEHOLDER_TITLE_TEXT);
    expect(subtitle.html).toBe(PLACEHOLDER_SUBTITLE_TEXT);
    expect((title as { fontSize?: number }).fontSize).toBe(180);
    expect((subtitle as { fontSize?: number }).fontSize).toBe(96);
    expect((title as { fontFamily?: string }).fontFamily).toBe(doc.theme.fontFamily);
    expect((title as { color?: string }).color).toBe(doc.theme.color);
    expect(validateDoc(doc).filter((i) => i.severity === "error" || /4K magnitude/.test(i.message))).toEqual([]);
  });

  it("linear scaling from 2160 baseline keeps 4K magnitude floors on custom sizes", () => {
    for (const [w, h] of [[3840, 2160], [2880, 2160], [1920, 1080], [1280, 720]] as const) {
      const doc = docWithPlaceholders(w, h);
      const sy = h / 2160;
      const [title, subtitle] = doc.slides[0].elements;
      expect((title as { fontSize?: number }).fontSize).toBe(Math.round(180 * sy));
      expect((subtitle as { fontSize?: number }).fontSize).toBe(Math.round(96 * sy));
      expect(title.x).toBe(Math.round(420 * (w / 3840)));
      expect(title.w).toBe(Math.round(3000 * (w / 3840)));
      expect(validateDoc(doc).filter((i) => i.severity === "error" || /4K magnitude/.test(i.message))).toEqual([]);
    }
  });

  it("placeholder round-trip through SlideKit adapter preserves geometry/text/style (lossless since v0.7.0)", () => {
    const doc = docWithPlaceholders();
    const deck = toSlideKit(doc).value;
    const restored = fromSlideKit(deck).value;
    // v0.1.0 used to drop element fontFamily when it equaled doc.theme.fontFamily;
    // v0.7.0 ppjsNativeDefaults sidecar distinguishes an explicit theme font from
    // an inherited SlideKit display default, so the round trip is now lossless.
    const ops = diffDocs(parseCanon(serializeCanon(doc)), parseCanon(serializeCanon(restored)))
      .filter((o) => o.path !== "docId");
    expect(ops.map((o) => o.path)).toEqual([]);
    expect(serializeCanon(parseCanon(serializeCanon(doc)))).toBe(serializeCanon(doc));
  });

  it("editing a placeholder writes plain text into .ppjs and passes validate", () => {
    const doc = docWithPlaceholders();
    doc.slides[0].elements[0].html = "季度经营复盘";
    doc.slides[0].elements[1].html = "2027 年 1 月";
    expect(validateDoc(doc).filter((i) => i.severity === "error")).toEqual([]);
    const deck = toSlideKit(doc).value;
    const first = deck.slides[0].elements[0].content as { content: Array<{ content: Array<{ text: string }> }> };
    expect(first.content[0].content[0].text).toBe("季度经营复盘");
  });
});
