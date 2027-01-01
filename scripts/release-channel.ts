/**
 * v0.6.0 Step 4: `.ppjs.html` signed release channel + refusal rehearsals.
 *
 *   npx tsx scripts/release-channel.ts keygen
 *   npx tsx scripts/release-channel.ts sign --shell dist-single/shell.ppjs.html --version 0.6.1 --url ./spower-0.6.1.ppjs.html --out <dir>
 *   npx tsx scripts/release-channel.ts rehearse
 *
 * Private key never enters the repo or CI (~/.spower/release-key.json).
 * Rehearsal generates and deletes a THROWAWAY key in a temp dir (Bento
 * scripts/test-release-channel.mjs discipline). Five refusal categories are
 * exercised against the exact code shipped in src/ppjshtml/signing.ts.
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSingleShell, packDocument, unpackDocument, OPEN_TAG, CLOSE_TAG } from "../src/ppjshtml/pack";
import { DISTRIBUTION_APP_ID, buildUpdatedHtml, checkForUpdates, compareVersions,
  generateReleaseKeyPair, sha256Hex, signEnvelope, verifyEnvelope,
  type ReleaseInfo } from "../src/ppjshtml/signing";
import { parseCanon, serializeCanon } from "../src/canon";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..");
const defaultKeyPath = () => join(homedir(), ".spower", "release-key.json");
const APP_VERSION = "0.6.0";

type JwkPair = { public: JsonWebKey; private: JsonWebKey };

function opt(args: string[], name: string, fallback?: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

async function signRelease(shellBytes: Uint8Array, version: string, url: string,
  key: JwkPair, notes?: string): Promise<{ raw: string; release: ReleaseInfo }> {
  const sha256 = await sha256Hex(shellBytes);
  const release: ReleaseInfo = { app: DISTRIBUTION_APP_ID, version, sha256, url, ...(notes ? { notes } : {}) };
  const env = await signEnvelope(JSON.stringify(release), key.private);
  return { raw: JSON.stringify(env, null, 2) + "\n", release };
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "keygen") {
    const keyPath = opt(args, "out", defaultKeyPath())!;
    if (existsSync(keyPath)) throw new Error(`refusing to overwrite existing key ${keyPath}`);
    const pair = await generateReleaseKeyPair();
    mkdirSync(dirname(keyPath), { recursive: true });
    writeFileSync(keyPath, JSON.stringify({ kind: "spower-ppjshtml-release-key", ...pair }, null, 2) + "\n", { mode: 0o600 });
    console.log(`KEYGEN_OK ${keyPath} (private key offline; never commit)`);
    return;
  }
  if (cmd === "sign") {
    const keyPath = opt(args, "key", defaultKeyPath())!;
    const shellPath = opt(args, "shell", "dist-single/shell.ppjs.html")!;
    const version = opt(args, "version")!;
    const url = opt(args, "url")!;
    const out = opt(args, "out")!;
    if (!version || !url || !out) throw new Error("usage: sign --shell <path> --version <v> --url <rel-url> --out <dir> [--key <path>]");
    const file = JSON.parse(readFileSync(keyPath, "utf8")) as JwkPair;
    const { raw, release } = await signRelease(readFileSync(shellPath), version, url, file, opt(args, "notes"));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "manifest.json"), raw, "utf8");
    console.log(`SIGN_OK v${release.version} sha256=${release.sha256} → ${join(out, "manifest.json")}`);
    return;
  }
  if (cmd === "rehearse") {
    const shellPath = opt(args, "shell", "dist-single/shell.ppjs.html")!;
    const work = mkdtempSync(join(process.env.TEMP ?? "/tmp", "spower-relchan-"));
    const failures: string[] = [];
    const checks: string[] = [];
    const ok = (cond: boolean, label: string, got = "") => {
      checks.push(`${cond ? "PASS" : "FAIL"} ${label}${got ? ` (${got})` : ""}`);
      if (!cond) failures.push(label);
    };
    try {
      const key: JwkPair = await generateReleaseKeyPair();
      const other: JwkPair = await generateReleaseKeyPair();
      const shellBytes = readFileSync(shellPath);
      const shell = shellBytes.toString("utf8");
      const doc = serializeCanon(parseCanon(readFileSync(join(ROOT, "tests/fixtures/minimal.ppjs"), "utf8")));
      const { raw: manifestRaw, release } = await signRelease(shellBytes, "0.6.1", "./spower-0.6.1.ppjs.html", key);
      writeFileSync(join(work, "manifest.json"), manifestRaw, "utf8");

      // POSITIVE: valid signature, newer version, sha256 pin, splice preserves doc
      const check = await checkForUpdates(manifestRaw, key.public, APP_VERSION, DISTRIBUTION_APP_ID);
      ok(check.status === "update", "valid signed newer manifest accepted", check.status);
      ok(compareVersions("0.6.1", APP_VERSION) > 0, "version monotonicity");
      const updated = await buildUpdatedHtml(shellBytes, doc, release);
      ok(unpackDocument(updated) === doc, "splice preserves current document canon");
      ok(updated.indexOf(CLOSE_TAG, updated.indexOf(OPEN_TAG) + OPEN_TAG.length) > 0, "spliced shell has closed data block");

      // REFUSAL 1: tampered payload (signature stays, bytes change)
      const tampered = manifestRaw.replace('0.6.1', '0.9.9');
      let rejected = false;
      try { await verifyEnvelope(tampered, key.public, "release manifest"); } catch { rejected = true; }
      ok(rejected, "REFUSAL tampered payload");

      // REFUSAL 2: cross-app valid signature (signed by another key / other app)
      const crossApp = await signRelease(shellBytes, "0.6.1", "./x.ppjs.html", other);
      const crossResult = await checkForUpdates(crossApp.raw, key.public, APP_VERSION, DISTRIBUTION_APP_ID);
      ok(crossResult.status === "error", "REFUSAL cross-app signature", crossResult.status);

      // REFUSAL 3: downgrade replay (valid signature, version <= APP_VERSION)
      const older = await signRelease(shellBytes, "0.5.0", "./old.ppjs.html", key);
      const downResult = await checkForUpdates(older.raw, key.public, APP_VERSION, DISTRIBUTION_APP_ID);
      ok(downResult.status === "current", "REFUSAL downgrade replay", downResult.status);

      // REFUSAL 4: one bit flipped in downloaded shell (sha256 mismatch)
      const flipped = Buffer.from(shellBytes);
      flipped[flipped.length - 2] = (flipped[flipped.length - 2] ^ 1) as number;
      let hashRejected = false;
      try { await buildUpdatedHtml(new Uint8Array(flipped), doc, release); } catch { hashRejected = true; }
      ok(hashRejected, "REFUSAL one-bit-flipped shell sha256");

      // REFUSAL 5: document block self-closing script
      const selfClosing = shell.replace(/<script id="spower-doc" type="application\/json">[\s\S]*?<\/script>/, () => OPEN_TAG + "\n" + "</" + "script><script>alert(1)</" + "script>\n" + CLOSE_TAG);
      let closeRejected = false;
      try {
        const info: ReleaseInfo = { ...release, sha256: await sha256Hex(Buffer.from(selfClosing, "utf8")) };
        await buildUpdatedHtml(new Uint8Array(Buffer.from(selfClosing, "utf8")), doc, info);
      } catch { closeRejected = true; }
      ok(closeRejected, "REFUSAL document block self-closing script");

      // OFFLINE hard block
      const off = await checkForUpdates(manifestRaw, key.public, APP_VERSION, DISTRIBUTION_APP_ID, true);
      ok(off.status === "offline", "OFFLINE hard block", off.status);

      const out = { REHEARSAL_OK: failures.length === 0, checks, failures, throwawayKey: true };
      writeFileSync(join(ROOT, "tests/out/ui/evidence-release-channel.json"), JSON.stringify(out, null, 2), "utf8");
      console.log(JSON.stringify(out, null, 2));
      if (failures.length) process.exitCode = 1;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    return;
  }
  throw new Error(`unknown command: ${cmd ?? ""}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
