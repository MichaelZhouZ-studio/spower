/**
 * v0.6.0 Step 4: signed update channel for `.ppjs.html` distribution shells only.
 *
 * Bento docs/RELEASING.md + kernel/src/update.ts discipline:
 * - ECDSA P-256 / SHA-256 over the exact payload UTF-8 bytes (WebCrypto
 *   IEEE P1363 raw r||s), verified against a public JWK embedded in the shell;
 * - bare GET static manifest, no identifiers, no document/user telemetry;
 * - only strictly newer version accepted (downgrade-replay protection);
 * - sha256 pin over downloaded shell bytes before any splice;
 * - splice current document into the new shell; on-disk old file untouched
 *   (its own rollback copy);
 * - update channel = signed code, sync channel = inert data, never mixed;
 * - Offline mode is a hard block, not a soft failure.
 */

import { serializeDocInto, assertSafeDocumentBlock } from "./contract";

export const DISTRIBUTION_APP_ID = "spower/ppjs.html";
export const DISTRIBUTION_MANIFEST_URL = "./manifest.json";
export const AUTO_CHECK_KEY = "spower.dist-update.auto";

export interface ReleaseInfo {
  app: string;
  version: string;
  sha256: string;
  url: string;
  notes?: string;
}

export type UpdateCheck =
  | { status: "current"; version: string }
  | { status: "update"; version: string; release: ReleaseInfo }
  | { status: "error"; message: string }
  | { status: "offline"; message: string };

export class OfflineError extends Error {
  constructor(message = "离线模式：更新检查已硬阻断") { super(message); this.name = "OfflineError"; }
}

export class UpdateRejectedError extends Error {
  constructor(message: string) { super(message); this.name = "UpdateRejectedError"; }
}

/** Dotted-numeric compare: positive when a > b (Bento compareVersions). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function bytesToB64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function b64ToBytes(s: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(s, "base64"));
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function generateReleaseKeyPair(): Promise<{ public: JsonWebKey; private: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  );
  return {
    public: await crypto.subtle.exportKey("jwk", pair.publicKey),
    private: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

/** Sign the exact payload STRING bytes; returns { payload, sig } envelope. */
export async function signEnvelope(payload: string, privateJwk: JsonWebKey): Promise<{ payload: string; sig: string }> {
  const key = await crypto.subtle.importKey(
    "jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(payload),
  );
  return { payload, sig: bytesToB64(new Uint8Array(sig)) };
}

/** Verify an envelope against the embedded public key; throws on any mismatch. */
export async function verifyEnvelope(raw: string, publicJwk: JsonWebKey, what = "signed file"): Promise<unknown> {
  let payload: string, sig: string;
  try { ({ payload, sig } = JSON.parse(raw)) as { payload: string; sig: string }; }
  catch { throw new UpdateRejectedError(`the ${what} is not valid JSON`); }
  if (typeof payload !== "string" || typeof sig !== "string") {
    throw new UpdateRejectedError(`the ${what} is malformed`);
  }
  const key = await crypto.subtle.importKey(
    "jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
  );
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, key, b64ToBytes(sig) as BufferSource,
    new TextEncoder().encode(payload),
  );
  if (!ok) throw new UpdateRejectedError(`the ${what} signature is INVALID — refusing it`);
  try { return JSON.parse(payload); }
  catch { throw new UpdateRejectedError(`the ${what} payload is not valid JSON`); }
}

export function isOffline(force?: boolean): boolean {
  if (force === true) return true;
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Default is on-demand only: zero network at boot unless user opts in. */
export function autoCheckEnabled(): boolean {
  try { return localStorage.getItem(AUTO_CHECK_KEY) === "on"; }
  catch { return false; }
}
export function setAutoCheck(on: boolean): void {
  try { if (on) localStorage.setItem(AUTO_CHECK_KEY, "on"); else localStorage.removeItem(AUTO_CHECK_KEY); }
  catch { /* storage unavailable */ }
}

/** bare GET verification: only manifest bytes, no identifiers or document info. */
export async function checkForUpdates(
  rawManifest: string,
  publicJwk: JsonWebKey,
  currentVersion: string,
  appId = DISTRIBUTION_APP_ID,
  offline?: boolean,
): Promise<UpdateCheck> {
  if (isOffline(offline)) return { status: "offline", message: "离线模式：更新检查已硬阻断" };
  try {
    const info = await verifyEnvelope(rawManifest, publicJwk, "release manifest") as Partial<ReleaseInfo>;
    if (info?.app !== appId || typeof info.version !== "string" ||
      !/^[0-9a-f]{64}$/i.test(info.sha256 ?? "") || typeof info.url !== "string") {
      throw new UpdateRejectedError("the release manifest payload is malformed");
    }
    if (compareVersions(info.version, currentVersion) <= 0) {
      return { status: "current", version: currentVersion };
    }
    return { status: "update", version: info.version, release: info as ReleaseInfo };
  } catch (e) {
    return { status: "error", message: (e as Error).message ?? String(e) };
  }
}

/**
 * Verify downloaded shell bytes against the signed sha256 pin, assert the shell
 * contract, then splice the current document block into the new shell.
 * Never modifies the file on disk — caller downloads a NEW file so the old one
 * remains as rollback.
 */
export async function buildUpdatedHtml(
  shellBytes: Uint8Array,
  currentDocJson: string,
  release: ReleaseInfo,
  offline?: boolean,
): Promise<string> {
  if (isOffline(offline)) throw new OfflineError();
  const digest = await sha256Hex(shellBytes);
  if (digest !== release.sha256.toLowerCase()) {
    throw new UpdateRejectedError("the downloaded update failed its integrity check — refusing it");
  }
  const newShell = new TextDecoder().decode(shellBytes);
  // Structural gate: refuses a self-closing / injected-script #spower-doc block
  // before any splice (the earlier read-until-first-close check missed payloads
  // smuggled after the first `</script>`).
  try {
    assertSafeDocumentBlock(newShell);
  } catch (e) {
    throw new UpdateRejectedError(`the downloaded shell is refused: ${(e as Error).message}`);
  }
  return serializeDocInto(newShell, currentDocJson);
}
