/**
 * Browser build shim for `node:zlib` (aliased in vite.config*.ts).
 *
 * The browser PPTX bridge (src/app/pptxBrowser.ts) converts incoming ZIPs to
 * stored entries via Web Streams before calling pptxToPpjs, and requests
 * zipMethod=0 from ppjsToPptx, so raw deflate is never invoked here.
 */
function unavailable(): never {
  throw new Error("node:zlib is unavailable in browser; use src/app/pptxBrowser.ts stored-ZIP bridge");
}

export function deflateRawSync(): Uint8Array {
  return unavailable();
}

export function inflateRawSync(): Uint8Array {
  return unavailable();
}
