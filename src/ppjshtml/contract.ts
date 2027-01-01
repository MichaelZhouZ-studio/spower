/**
 * v0.6.0 Step 1/4: browser-safe `.ppjs.html` document-block contract.
 * Zero Node imports — shared by the packed shell runtime and Node pack tools.
 *
 * Only the DOM-normalization-sensitive chrome (~4KB) and tail (~100B) are
 * stored base64 in `data-shell-contract`; the multi-MB inlined runtime between
 * them is preserved verbatim by DOM serialization, keeping file size minimal.
 */

export const DATA_BLOCK_ID = "spower-doc";
export const OPEN_TAG = '<script id="' + DATA_BLOCK_ID + '" type="application/json">';
export const CLOSE_TAG = "</" + "script>";
export const RUNTIME_MARK = '<script type="module">';

export interface ShellContract {
  /** Exact bytes from after <html ...> up to the inlined runtime <script>. */
  headChrome: string;
  /** Exact bytes from the document block's closing tag to EOF. */
  tail: string;
}

export function escapeDocJson(json: string): string {
  return json.replace(/</g, "\\u003c");
}

/**
 * Structural gate for the inert #spower-doc block.
 * A legitimate shell has exactly one data block: zero raw `<` inside the JSON
 * body (escapeDocJson escapes every `<`), exactly one closing script tag after
 * OPEN_TAG, and no extra `<script` opener in the tail. Refuses self-closing /
 * injected-script shells BEFORE any splice.
 */
export function assertSafeDocumentBlock(html: string): string {
  const start = html.indexOf(OPEN_TAG);
  if (start < 0) throw new Error("not a .ppjs.html shell: #spower-doc block missing");
  const contentStart = start + OPEN_TAG.length;
  const end = html.indexOf(CLOSE_TAG, contentStart);
  if (end < 0) throw new Error("#spower-doc block is unclosed");
  const body = html.slice(contentStart, end);
  if (body.includes("<") || /<\/script/i.test(body)) {
    throw new Error("#spower-doc block contains raw '<' — refusing self-closing script");
  }
  const tail = html.slice(end + CLOSE_TAG.length);
  if (tail.includes(CLOSE_TAG) || /<script\b/i.test(tail)) {
    throw new Error("#spower-doc block closes its own script or injects extra script — refusing it");
  }
  return body.trim();
}

export function readEmbeddedJson(html: string): string {
  return assertSafeDocumentBlock(html);
}

/** Read exact pristine chrome/tail bytes captured at pack time. */
export function readShellContract(html: string): ShellContract | null {
  const tag = /<html\b[^>]*>/i.exec(html);
  if (!tag) return null;
  const m = /\bdata-shell-contract="([A-Za-z0-9+/=]+)"/.exec(tag[0]);
  if (!m) return null;
  const parsed = JSON.parse(atob(m[1])) as Partial<ShellContract>;
  if (typeof parsed.headChrome !== "string" || typeof parsed.tail !== "string") return null;
  return { headChrome: parsed.headChrome, tail: parsed.tail };
}

/** Extract the multi-MB inlined runtime slice that precedes #spower-doc. */
export function extractRuntimeMiddle(html: string): string {
  const runtime = html.indexOf(RUNTIME_MARK);
  const start = html.indexOf(OPEN_TAG);
  if (runtime < 0 || start < runtime) return "";
  return html.slice(runtime, start);
}

/** Replace ONLY the data block content of a fixed shell (Bento save.ts discipline). */
export function serializeDocInto(shellHtml: string, canonicalJson: string): string {
  const fixedShell = shellHtml.replace(/\r\n/g, "\n");
  const body = escapeDocJson(canonicalJson);
  if (body.includes(CLOSE_TAG)) throw new Error("document escaped incorrectly: script close detected");
  const contract = readShellContract(fixedShell);
  if (contract && contract.headChrome) {
    const prefix = /<html\b[^>]*>/i.exec(fixedShell);
    if (prefix) {
      return fixedShell.slice(0, prefix.index + prefix[0].length) +
        contract.headChrome + extractRuntimeMiddle(fixedShell) +
        OPEN_TAG + "\n" + body + "\n" + CLOSE_TAG + contract.tail;
    }
  }
  const start = fixedShell.indexOf(OPEN_TAG);
  if (start < 0) throw new Error("shell missing #spower-doc block");
  const contentStart = start + OPEN_TAG.length;
  const end = fixedShell.indexOf(CLOSE_TAG, contentStart);
  if (end < 0) throw new Error("shell #spower-doc block is unclosed");
  return fixedShell.slice(0, contentStart) + "\n" + body + "\n" + fixedShell.slice(end);
}
