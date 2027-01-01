/**
 * v0.6.0 Step 1: `.ppjs.html` self-contained distribution contract.
 *
 * Reference discipline (Bento save.ts / docs/format.md / architecture.md §7):
 * - one plaintext `<script id="spower-doc" type="application/json">` data block;
 * - every `<` in the JSON is escaped to `\u003c` so the document can never
 *   close its own tag or smuggle executable code;
 * - saving replaces ONLY the data block content; the rest of the shell is
 *   fixed bytes (capturePristine at boot, serializeDocInto on save/update);
 * - unpack yields canon-identical `.ppjs`; the kernel only ever sees JSON.
 *
 * Theme preferences stay in localStorage only, never in .ppjs or this shell.
 */

import { parseCanon } from "../canon";
import { OPEN_TAG, RUNTIME_MARK, readShellContract } from "../ppjshtml/contract";
import type { PpjsDoc } from "../model";

export const DATA_BLOCK_ID = "spower-doc";
export const EMBEDDED_SHELL_VERSION = "0.6.0";
const SCRIPT_CLOSE = "</" + "script>";

declare global {
  interface Window {
    __SPOWER_PRISTINE_HTML__?: string;
    __SPOWER_SHELL_CONTRACT__?: BrowserShellContract;
    __SPOWER_EMBEDDED_HANDLE__?: FileSystemFileHandle;
  }
}

/** Escape `<` so the JSON block can never contain a script close or HTML tag. */
export function escapeDocJson(json: string): string {
  return json.replace(/</g, "\\u003c");
}

/** True when running inside a packed `.ppjs.html` shell. */
export function isEmbeddedHtmlMode(doc: Document = window.document): boolean {
  return !!doc.getElementById(DATA_BLOCK_ID);
}

/** Read raw JSON text from the #spower-doc block. */
export function readEmbeddedJson(doc: Document = window.document): string {
  const node = doc.getElementById(DATA_BLOCK_ID);
  if (!node) throw new Error("not a .ppjs.html shell: #spower-doc block missing");
  return (node.textContent ?? "").trim();
}

/** Read and validate the embedded document. Returns null for normal Web/Tauri app. */
export function readEmbeddedDoc(doc: Document = window.document): PpjsDoc | null {
  const node = doc.getElementById(DATA_BLOCK_ID);
  if (!node) return null;
  const text = node.textContent ?? "";
  if (!text.trim()) return null;
  const parsed = JSON.parse(text) as PpjsDoc;
  if (parsed?.format !== "spower/slides" || parsed?.version !== 1) {
    throw new Error("内嵌文档不是有效的 spower/slides v1 .ppjs");
  }
  return parseCanon(text);
}

/** Snapshot the untouched HTML shell before the app mutates the DOM. */
interface BrowserShellContract {
  headChrome: string;
  tail: string;
  prefix: string;
}

export function capturePristine(doc: Document = window.document): string {
  if (!window.__SPOWER_PRISTINE_HTML__) {
    const clone = doc.documentElement.cloneNode(true) as HTMLElement;
    // The head's first-frame guard already wrote runtime data-sp-* attributes;
    // they are localStorage-only theme state and must not alter shell bytes.
    for (const attr of [...clone.attributes]) {
      if (attr.name.startsWith("data-sp-")) clone.removeAttribute(attr.name);
    }
    window.__SPOWER_PRISTINE_HTML__ = "<!doctype html>\n" + clone.outerHTML;
    const contract = readShellContract(window.__SPOWER_PRISTINE_HTML__);
    const tag = /<html\b[^>]*>/i.exec(window.__SPOWER_PRISTINE_HTML__);
    if (contract && tag) {
      window.__SPOWER_SHELL_CONTRACT__ = {
        headChrome: contract.headChrome,
        tail: contract.tail,
        prefix: window.__SPOWER_PRISTINE_HTML__.slice(0, tag.index + tag[0].length),
      };
    }
  }
  return window.__SPOWER_PRISTINE_HTML__;
}

/** Replace ONLY the data block inside a pristine shell; every other byte stays fixed. */
export function serializeDocInto(shellHtml: string, canonicalJson: string): string {
  const fixedShell = shellHtml.replace(/\r\n/g, "\n");
  const body = escapeDocJson(canonicalJson);
  if (body.includes(SCRIPT_CLOSE)) {
    throw new Error("文档块转义失败：检测到脚本闭合序列");
  }
  const contract = window.__SPOWER_SHELL_CONTRACT__;
  if (contract) {
    const runtime = capturePristine();
    const middle = runtime.slice(runtime.indexOf(RUNTIME_MARK), runtime.indexOf(OPEN_TAG));
    return contract.prefix + contract.headChrome + middle + OPEN_TAG + "\n" + body + "\n" + SCRIPT_CLOSE + contract.tail;
  }
  const start = fixedShell.indexOf(OPEN_TAG);
  if (start < 0) throw new Error("外壳缺少 #spower-doc 文档块，拒绝写入");
  const contentStart = start + OPEN_TAG.length;
  const end = shellHtml.indexOf(SCRIPT_CLOSE, contentStart);
  if (end < 0) throw new Error("外壳文档块未闭合，拒绝写入");
  const head = fixedShell.slice(0, contentStart);
  const tail = fixedShell.slice(end);
  const result = head + "\n" + body + "\n" + tail;
  // Verify that no script close exists inside the data block body itself.
  const checkStart = result.indexOf(OPEN_TAG) + OPEN_TAG.length;
  const checkEnd = result.indexOf(SCRIPT_CLOSE, checkStart);
  const block = result.slice(checkStart, checkEnd);
  if (block.includes(SCRIPT_CLOSE)) throw new Error("写入后文档块自我闭合，拒绝");
  return result;
}

/** Save current document into the `.ppjs.html` shell, preserving all other bytes. */
export async function saveEmbeddedHtml(
  canonicalJson: string,
  suggestedName = "presentation.ppjs.html",
): Promise<string | null> {
  const pristine = capturePristine();
  const html = serializeDocInto(pristine, canonicalJson);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const handle = window.__SPOWER_EMBEDDED_HANDLE__;
  if (handle?.createWritable) {
    try {
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return null;
    } catch {
      // Permission revoked or handle stale → fall back to a fresh download.
    }
  }
  // On file:// the File System Access picker is unreliable / blocks headless
  // checks; always hand back a fresh .ppjs.html download so the on-disk file
  // stays untouched as its own rollback copy (Bento applyUpdate discipline).
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);
  return null;
}
