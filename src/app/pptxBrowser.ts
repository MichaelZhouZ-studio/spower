/**
 * Browser PPTX import/export bridge (v0.7.0 F55/F56 editor entries).
 *
 * Reuses the exact same OOXML conversion core as the CLI (src/pptx/convert.ts),
 * with zero new dependencies: incoming deflate ZIP entries are asynchronously
 * inflated via Web Streams into a stored (method 0) ZIP, and export asks the
 * core for a stored ZIP. A minimal Buffer polyfill covers the Node Buffer calls
 * in src/pptx/*.ts; `node:zlib` is aliased to a throwing stub in browser builds.
 */
import type { PpjsDoc } from "../model";
import { ppjsToPptx, pptxToPpjs } from "../pptx/convert";
import { writeZip } from "../pptx/zip";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

class BrowserBufferImpl extends Uint8Array {
  override subarray(start?: number, end?: number): BrowserBufferImpl {
    return new BrowserBufferImpl(super.subarray(start, end));
  }
  override slice(start?: number, end?: number): BrowserBufferImpl {
    return new BrowserBufferImpl(super.slice(start, end));
  }
  readUInt16LE(off: number): number { return this[off] | (this[off + 1] << 8); }
  readUInt32LE(off: number): number {
    return (this[off] | (this[off + 1] << 8) | (this[off + 2] << 16) | (this[off + 3] << 24)) >>> 0;
  }
  writeUInt16LE(v: number, off: number): void {
    this[off] = v & 0xff; this[off + 1] = (v >>> 8) & 0xff;
  }
  writeUInt32LE(v: number, off: number): void {
    this[off] = v & 0xff; this[off + 1] = (v >>> 8) & 0xff;
    this[off + 2] = (v >>> 16) & 0xff; this[off + 3] = (v >>> 24) & 0xff;
  }
  toString(encoding?: string): string {
    return encoding === "base64" ? encodeBase64(this) : new TextDecoder().decode(this);
  }
}

type BrowserBuffer = BrowserBufferImpl;
/** Runtime shape matches the subset of Node Buffer used by src/pptx/*.ts. */
const BrowserBuffer = Object.assign(BrowserBufferImpl, {
  from(input: string | Uint8Array | ArrayBuffer, encoding?: string): BrowserBufferImpl {
    if (typeof input === "string") {
      return new BrowserBufferImpl(encoding === "base64" ? decodeBase64(input) : new TextEncoder().encode(input));
    }
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const out = new BrowserBufferImpl(u8.length);
    out.set(u8);
    return out;
  },
  alloc(size: number): BrowserBufferImpl { return new BrowserBufferImpl(size); },
  concat(list: Uint8Array[]): BrowserBufferImpl {
    const total = list.reduce((s, x) => s + x.length, 0);
    const out = new BrowserBufferImpl(total);
    let off = 0;
    for (const x of list) { out.set(x, off); off += x.length; }
    return out;
  },
}) as unknown as typeof Buffer;

function decodeBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, "");
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === "=" ? -1 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === "=" ? -1 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) break;
    out.push((a << 2) | (b >> 4));
    if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(out);
}

function encodeBase64(u8: Uint8Array): string {
  let out = "";
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i], b = u8[i + 1], c = u8[i + 2];
    out += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : B64[c & 63];
  }
  return out;
}

export function installBrowserBufferPolyfill(): void {
  const g = globalThis as unknown as { Buffer?: unknown };
  if (!g.Buffer) g.Buffer = BrowserBuffer;
}

function ensureBufferPolyfill(): void {
  installBrowserBufferPolyfill();
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  void writer.write(bytes as unknown as BufferSource).then(() => writer.close());
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/**
 * Convert a standard deflate ZIP PPTX into a stored-entry ZIP that the
 * synchronous OOXML reader can parse without node:zlib.
 */
export async function storedZipOf(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = BrowserBuffer.from(bytes);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("invalid PPTX: ZIP EOCD not found");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("invalid PPTX: central directory header");
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8").replace(/\\/g, "/");
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(start, start + compSize);
    const data = method === 0 ? raw : method === 8 ? await inflateRaw(raw) : null;
    if (!data) throw new Error(`unsupported ZIP compression method ${method} for ${name}`);
    entries.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return BrowserBuffer.from(new Uint8Array(writeZip(entries as never, 0)));
}

/** Import a user-selected .pptx into the canonical .ppjs document. */
export async function importPptxInBrowser(file: File): Promise<PpjsDoc> {
  ensureBufferPolyfill();
  const raw = BrowserBuffer.from(new Uint8Array(await file.arrayBuffer()));
  const stored = await storedZipOf(raw);
  return pptxToPpjs(stored as never).doc;
}

/** Export the current document as a PowerPoint-compatible .pptx download. */
export function exportPptxInBrowser(doc: PpjsDoc, filename = "presentation.pptx"): string {
  ensureBufferPolyfill();
  const out = ppjsToPptx(doc, undefined, 0).pptx;
  const blob = new Blob([new Uint8Array(out)], {
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
