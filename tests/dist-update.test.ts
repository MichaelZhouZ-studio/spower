import { describe, expect, it } from "vitest";
import { serializeCanon, parseCanon } from "../src/canon";
import { readFileSync } from "node:fs";
import { OPEN_TAG, CLOSE_TAG, assertSafeDocumentBlock, readEmbeddedJson } from "../src/ppjshtml/contract";
import { DISTRIBUTION_APP_ID, buildUpdatedHtml, checkForUpdates, compareVersions,
  generateReleaseKeyPair, sha256Hex, signEnvelope, verifyEnvelope,
  type ReleaseInfo } from "../src/ppjshtml/signing";

const shell = (): string =>
  `<!doctype html><html lang="zh-CN"><head><title>SPower</title></head><body>` +
  `${OPEN_TAG}\n{}\n${CLOSE_TAG}\n<div id="root"></div></body></html>`;

const doc = (): string => serializeCanon(parseCanon(readFileSync("tests/fixtures/minimal.ppjs", "utf8")));

async function signedRelease(bytes: Uint8Array, version: string,
  key: Awaited<ReturnType<typeof generateReleaseKeyPair>>): Promise<{ raw: string; release: ReleaseInfo }> {
  const release: ReleaseInfo = {
    app: DISTRIBUTION_APP_ID,
    version,
    sha256: await sha256Hex(bytes),
    url: "./spower-" + version + ".ppjs.html",
  };
  const env = await signEnvelope(JSON.stringify(release), key.private);
  return { raw: JSON.stringify(env, null, 2) + "\n", release };
}

describe("v0.6.0 Step 4: signed distribution self-update channel", () => {
  it("verifies ECDSA P-256/SHA-256 envelope and enforces strict version monotonicity", async () => {
    const key = await generateReleaseKeyPair();
    const bytes = new TextEncoder().encode(shell());
    const { raw, release } = await signedRelease(bytes, "0.6.1", key);
    expect(await verifyEnvelope(raw, key.public, "release manifest")).toEqual(release);
    expect(compareVersions("0.6.1", "0.6.0")).toBeGreaterThan(0);
    expect(compareVersions("0.6.0", "0.6.0")).toBe(0);
    expect(compareVersions("0.5.9", "0.6.0")).toBeLessThan(0);
    const check = await checkForUpdates(raw, key.public, "0.6.0");
    expect(check.status).toBe("update");
    const down = await signedRelease(bytes, "0.5.0", key);
    expect((await checkForUpdates(down.raw, key.public, "0.6.0")).status).toBe("current");
  });

  it("refuses tampered payload and signatures from another key/app", async () => {
    const key = await generateReleaseKeyPair();
    const other = await generateReleaseKeyPair();
    const bytes = new TextEncoder().encode(shell());
    const { raw } = await signedRelease(bytes, "0.6.1", key);
    await expect(verifyEnvelope(raw.replace("0.6.1", "0.9.9"), key.public, "release manifest"))
      .rejects.toThrow(/INVALID/);
    const forged = await signedRelease(bytes, "0.6.1", other);
    expect((await checkForUpdates(forged.raw, key.public, "0.6.0")).status).toBe("error");
  });

  it("pins sha256 before splice, preserves current document, and leaves old shell untouched", async () => {
    const key = await generateReleaseKeyPair();
    const bytes = new TextEncoder().encode(shell());
    const { release } = await signedRelease(bytes, "0.6.1", key);
    const current = doc();
    const updated = await buildUpdatedHtml(bytes, current, release);
    expect(readEmbeddedJson(updated)).toBe(current.replace(/</g, "\\u003c"));
    expect(updated).not.toBe(shell());
    expect(new TextDecoder().decode(bytes)).toBe(shell());
    await expect(buildUpdatedHtml(new Uint8Array([...bytes.slice(0, -2), bytes[bytes.length - 2] ^ 1, bytes[bytes.length - 1]]),
      current, release)).rejects.toThrow(/integrity check/);
  });

  it("hard-blocks a self-closing / script-injecting #spower-doc block", async () => {
    const key = await generateReleaseKeyPair();
    const evil = shell().replace(
      /<script id="spower-doc" type="application\/json">[\s\S]*?<\/script>/,
      () => OPEN_TAG + "\n" + "</" + "script><script>alert(1)</" + "script>\n" + CLOSE_TAG,
    );
    const evilBytes = new TextEncoder().encode(evil);
    expect(() => assertSafeDocumentBlock(evil)).toThrow(/closes its own script|extra script/);
    expect(() => readEmbeddedJson(evil)).toThrow();
    const { release } = await signedRelease(evilBytes, "0.6.1", key);
    await expect(buildUpdatedHtml(evilBytes, doc(), release)).rejects.toThrow(/refused/);
  });

  it("hard-blocks updates in offline mode and rejects raw '<' in the data block body", async () => {
    const key = await generateReleaseKeyPair();
    const bytes = new TextEncoder().encode(shell());
    const { raw } = await signedRelease(bytes, "0.6.1", key);
    expect(await checkForUpdates(raw, key.public, "0.6.0", DISTRIBUTION_APP_ID, true))
      .toMatchObject({ status: "offline" });
    expect(() => assertSafeDocumentBlock(OPEN_TAG + "\n<img src=x>\n" + CLOSE_TAG)).toThrow(/raw '<'/);
    expect(() => assertSafeDocumentBlock(OPEN_TAG + "\n</" + "script>\n" + CLOSE_TAG)).toThrow(/closes its own script/);
  });
});
