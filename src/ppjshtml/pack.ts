/**
 * v0.6.0 Step 1: pack/unpack `.ppjs.html` distribution (Node side).
 *
 * Contract mirrors src/app/embeddedDoc.ts:
 * - one plaintext `#spower-doc` JSON block, `<` escaped as `\u003c`;
 * - shell built from `dist-single` with all JS/CSS assets inlined (data: URIs);
 * - saving / updating replaces ONLY the data block; all other shell bytes fixed;
 * - kernel only ever reads JSON; unpack returns canon-identical `.ppjs`.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCanon, serializeCanon } from "../canon";

export const DATA_BLOCK_ID = "spower-doc";
export const OPEN_TAG = '<script id="' + DATA_BLOCK_ID + '" type="application/json">';
export const CLOSE_TAG = "</" + "script>";

export function escapeDocJson(json: string): string {
  return json.replace(/</g, "\\u003c");
}

/** Build a fixed, self-contained HTML shell from `dist-single/`. */
export function buildSingleShell(distDir = "dist-single"): string {
  const index = readFileSync(join(distDir, "index.html"), "utf8");
  // Inline all <script type="module" ... src="..."></script>
  let html = index.replace(
    /<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>\s*<\/script>/g,
    (_m, before: string, src: string, after: string) => {
      const file = join(distDir, src.replace(/^\.?\//, ""));
      const code = readFileSync(file, "utf8");
      const attrs = `${before}${after}`.replace(/\bcrossorigin\b/g, "").trim();
      return `<script${attrs ? " " + attrs : ""}>\n${code}\n</script>`;
    },
  );
  // Inline all <link rel="stylesheet" ... href="...">
  html = html.replace(
    /<link\b([^>]*\brel="stylesheet"[^>]*)>/g,
    (_m, attrs: string) => {
      const m = /\bhref="([^"]+)"/.exec(attrs);
      if (!m) return _m;
      const file = join(distDir, m[1].replace(/^\.?\//, ""));
      const css = readFileSync(file, "utf8");
      return `<style>\n${css}\n</style>`;
    },
  );
  if (/<script\b[^>]*\bsrc=/.test(html) || /<link\b[^>]*\brel="stylesheet"[^>]*\bhref=/.test(html)) {
    throw new Error("shell still contains external script or stylesheet references");
  }
  // Insert the sole mutable document block before the first mounted script.
  const marker = '<div id="root"></div>';
  const block = `${OPEN_TAG}\n{}\n${CLOSE_TAG}`;
  if (!html.includes(marker)) throw new Error("shell is missing #root mount");
  html = html.replace(marker, `${block}\n  ${marker}`);
  // Capture exact head/tail bytes in an inert <html> attribute so save/update
  // reproduce the pristine shell byte-for-byte without DOM normalization.
  const htmlTag = /<html\b[^>]*>/i.exec(html);
  if (!htmlTag) throw new Error("shell missing <html> tag");
  const afterHtml = htmlTag.index + htmlTag[0].length;
  const start = html.indexOf(OPEN_TAG);
  const end = html.indexOf(CLOSE_TAG, start) + CLOSE_TAG.length;
  const contract = {
    head: html.slice(afterHtml, start),
    tail: html.slice(end),
  };
  const encoded = Buffer.from(JSON.stringify(contract), "utf8").toString("base64");
  html = html.slice(0, afterHtml - 1) + ` data-shell-contract="${encoded}">` + html.slice(afterHtml);
  // Defensive check: no external asset paths left behind.
  if (/\bassets\/[A-Za-z0-9._-]+\.(js|css|wasm|ttf|pfb|bcmap|icc)\b/.test(html)) {
    throw new Error("shell still references emitted asset files");
  }
  return html;
}

/** Replace ONLY the data block content of a fixed shell (Bento save.ts discipline). */
export function serializeDocInto(shellHtml: string, canonicalJson: string): string {
  const fixedShell = shellHtml.replace(/\r\n/g, "\n");
  const contract = readShellContract(fixedShell);
  if (contract) {
    const body = escapeDocJson(canonicalJson);
    if (body.includes(CLOSE_TAG)) throw new Error("document escaped incorrectly: script close detected");
    return contract.head + OPEN_TAG + "\n" + body + "\n" + CLOSE_TAG + contract.tail;
  }
  const body = escapeDocJson(canonicalJson);
  if (body.includes(CLOSE_TAG)) throw new Error("document escaped incorrectly: script close detected");
  const start = fixedShell.indexOf(OPEN_TAG);
  if (start < 0) throw new Error("shell missing #spower-doc block");
  const contentStart = start + OPEN_TAG.length;
  const end = fixedShell.indexOf(CLOSE_TAG, contentStart);
  if (end < 0) throw new Error("shell #spower-doc block is unclosed");
  return fixedShell.slice(0, contentStart) + "\n" + body + "\n" + fixedShell.slice(end);
}

/** Read the raw JSON string out of a `.ppjs.html` file. */
/** Read exact pristine head/tail bytes captured at pack time. */
export function readShellContract(html: string): { head: string; tail: string; prefix: string } | null {
  const tag = /<html\b[^>]*>/i.exec(html);
  if (!tag) return null;
  const m = /\bdata-shell-contract="([A-Za-z0-9+/=]+)"/.exec(tag[0]);
  if (!m) return null;
  const parsed = JSON.parse(Buffer.from(m[1], "base64").toString("utf8")) as { head: string; tail: string };
  if (typeof parsed.head !== "string" || typeof parsed.tail !== "string") return null;
  return { head: parsed.head, tail: parsed.tail, prefix: html.slice(0, tag.index) + tag[0] };
}

export function readEmbeddedJson(html: string): string {
  const start = html.indexOf(OPEN_TAG);
  if (start < 0) throw new Error("not a .ppjs.html shell: #spower-doc block missing");
  const contentStart = start + OPEN_TAG.length;
  const end = html.indexOf(CLOSE_TAG, contentStart);
  if (end < 0) throw new Error("#spower-doc block is unclosed");
  return html.slice(contentStart, end).trim();
}

/** Pack a canonical `.ppjs` document into a `.ppjs.html` shell. */
export function packDocument(docJson: string, shellHtml: string): string {
  const canonical = serializeCanon(parseCanon(docJson));
  return serializeDocInto(shellHtml, canonical);
}

/** Unpack back to canon-identical `.ppjs` text. */
export function unpackDocument(html: string): string {
  const raw = readEmbeddedJson(html);
  return serializeCanon(parseCanon(raw));
}

/** CLI entry. */
export function main(argv = process.argv.slice(2)): void {
  const [cmd, a, b] = argv;
  if (cmd === "shell") {
    const shell = buildSingleShell(argv[2] ?? "dist-single");
    writeFileSync(a ?? "dist-single/shell.ppjs.html", shell, "utf8");
    console.log(`SHELL_OK ${shell.length} bytes`);
    return;
  }
  if (cmd === "pack") {
    if (!a || !b) throw new Error("usage: pack <doc.ppjs> <out.ppjs.html> [distDir]");
    const shell = buildSingleShell(argv[3] ?? "dist-single");
    const packed = packDocument(readFileSync(a, "utf8"), shell);
    writeFileSync(b, packed, "utf8");
    console.log(`PACK_OK ${b} ${Buffer.byteLength(packed, "utf8")} bytes`);
    return;
  }
  if (cmd === "unpack") {
    if (!a || !b) throw new Error("usage: unpack <in.ppjs.html> <out.ppjs>");
    const canon = unpackDocument(readFileSync(a, "utf8"));
    writeFileSync(b, canon, "utf8");
    console.log(`UNPACK_OK ${b} ${Buffer.byteLength(canon, "utf8")} bytes`);
    return;
  }
  if (cmd === "verify") {
    if (!a || !b) throw new Error("usage: verify <doc.ppjs> <packed.ppjs.html>");
    const srcCanon = serializeCanon(parseCanon(readFileSync(a, "utf8")));
    const html = readFileSync(b, "utf8");
    const unpacked = unpackDocument(html);
    if (unpacked !== srcCanon) throw new Error("unpack canon mismatch");
    const shell = html.replace(
      new RegExp(`${OPEN_TAG.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${CLOSE_TAG.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      `${OPEN_TAG}\n{}\n${CLOSE_TAG}`,
    );
    const repacked = packDocument(unpacked, shell);
    if (repacked !== html) throw new Error("pack→unpack→pack unstable");
    console.log(`PACK_UNPACK_PACK_STABLE_OK canon=${srcCanon.length} chars`);
    return;
  }
  throw new Error(`unknown command: ${cmd ?? ""}`);
}

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("pack.ts")) {
  main();
}
