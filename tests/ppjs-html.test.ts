import { describe, expect, it } from "vitest";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { DATA_BLOCK_ID, OPEN_TAG, CLOSE_TAG, escapeDocJson,
  packDocument, unpackDocument, serializeDocInto, readEmbeddedJson, buildSingleShell } from "../src/ppjshtml/pack";
import { readFileSync, existsSync } from "node:fs";

const shell = (): string =>
  `<!doctype html><html lang="zh-CN"><head><title>SPower</title></head><body>` +
  `${OPEN_TAG}\n{}\n${CLOSE_TAG}\n<div id="root"></div></body></html>`;

describe("v0.6.0 Step 1: .ppjs.html self-contained distribution", () => {
  it("pack → unpack → pack is byte-stable and canon-identical to source .ppjs", () => {
    const source = readFileSync("tests/fixtures/anim-nested.ppjs", "utf8");
    const canon = serializeCanon(parseCanon(source));
    const packed = packDocument(source, shell());
    const unpacked = unpackDocument(packed);
    expect(unpacked).toBe(canon);
    expect(diffDocs(parseCanon(source), parseCanon(unpacked))).toEqual([]);
    const repacked = packDocument(unpacked, packed.replace(
      new RegExp(`${OPEN_TAG.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${CLOSE_TAG.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      `${OPEN_TAG}\n{}\n${CLOSE_TAG}`,
    ));
    expect(repacked).toBe(packed);
  });

  it("escapes every '<' as \\u003c so a document can never close its own script block", () => {
    const doc = parseCanon(readFileSync("tests/fixtures/minimal.ppjs", "utf8")) as Record<string, unknown>;
    doc.title = '</script><script>alert("xss")</script>';
    const packed = packDocument(JSON.stringify(doc), shell());
    const rawBlock = readEmbeddedJson(packed);
    expect(rawBlock.includes("<")).toBe(false);
    expect(rawBlock.includes("\\u003c/script>")).toBe(true);
    const start = packed.indexOf(OPEN_TAG) + OPEN_TAG.length;
    const end = packed.indexOf(CLOSE_TAG, start);
    expect(packed.slice(start, end).includes(CLOSE_TAG)).toBe(false);
    expect((parseCanon(unpackDocument(packed)) as Record<string, unknown>).title)
      .toBe('</script><script>alert("xss")</script>');
    expect(escapeDocJson("<") ).toBe("\\u003c");
  });

  it("saving replaces ONLY the data block; all shell bytes stay fixed", () => {
    const s = shell();
    const doc = serializeCanon(parseCanon(readFileSync("tests/fixtures/minimal.ppjs", "utf8")));
    const a = serializeDocInto(s, doc);
    const doc2 = doc.replace('"title":"', '"title":"v2 ');
    const b = serializeDocInto(a, doc2);
    const aHead = a.slice(0, a.indexOf(OPEN_TAG) + OPEN_TAG.length);
    const bHead = b.slice(0, b.indexOf(OPEN_TAG) + OPEN_TAG.length);
    const aTail = a.slice(a.indexOf(CLOSE_TAG));
    const bTail = b.slice(b.indexOf(CLOSE_TAG));
    expect(aHead).toBe(bHead);
    expect(aTail).toBe(bTail);
    expect(readEmbeddedJson(b)).toBe(escapeDocJson(doc2));
  });

  it("unknown fields survive pack/unpack and theme preferences never enter the document", () => {
    const raw = JSON.parse(readFileSync("tests/fixtures/minimal.ppjs", "utf8"));
    raw.vendorNote = "keep-me-verbatim";
    raw.themePreference = "glass-dark"; // must NOT be a schema field; preserved as unknown only if present
    const packed = packDocument(JSON.stringify(raw), shell());
    const block = readEmbeddedJson(packed);
    expect(block.includes("spower.theme.v1")).toBe(false);
    const out = parseCanon(unpackDocument(packed)) as Record<string, unknown>;
    expect(out.vendorNote).toBe("keep-me-verbatim");
    expect((unpackDocument(packed).match(new RegExp(DATA_BLOCK_ID, "g")) ?? []).length).toBe(0);
  });

  it("built dist-single shell is truly self-contained (zero external script/css/asset refs)", () => {
    if (!existsSync("dist-single/index.html")) return;
    const html = buildSingleShell("dist-single");
    expect(html).not.toMatch(/<script\b[^>]*\bsrc=/);
    expect(html).not.toMatch(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref=/);
    expect(html).not.toMatch(/\bassets\/[A-Za-z0-9._-]+\.(js|css|wasm|ttf|pfb|bcmap|icc)\b/);
  });
});
