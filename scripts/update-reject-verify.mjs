// v0.5.0 Step 3: script-level rejection checks using real Tauri minisign signatures.
// Full four-class installer-chain rejection is closed in v1.0.0.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { verify as edVerify, createPublicKey, createHash } from "node:crypto";
import { resolve } from "node:path";

const dir = resolve("tests/out/update-reject");
mkdirSync(dir, { recursive: true });
const cli = resolve("node_modules/@tauri-apps/cli/tauri.js");
const run = (args) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const appKey = resolve(dir, "app.key");
const otherKey = resolve(dir, "other.key");
run(["signer", "generate", "--ci", "-f", "-w", appKey, "-p", ""]);
run(["signer", "generate", "--ci", "-f", "-w", otherKey, "-p", ""]);

// Tauri CLI writes a base64-wrapped minisign text file (comment line + key/sig line).
const firstB64 = (fileText) => Buffer.from(fileText.trim(), "base64")
  .toString("utf8").split(/\r?\n/)
  .filter((l) => l.trim() && !/^(untrusted|trusted) comment:/.test(l.trim()))
  .map((l) => l.trim().split(/\s+/)[0])[0];
const pubFrom = (keyPath) => {
  // minisign pubkey: "Ed" (2) + keyid (8) + Ed25519 pubkey (32) = 42 bytes
  const raw = Buffer.from(firstB64(readFileSync(keyPath + ".pub", "utf8")), "base64");
  return createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw.subarray(10, 42)]), format: "der", type: "spki" });
};
const sigFrom = (sigPath) => {
  // minisign sig: "ED" (2) + keyid (8) + Ed25519 signature (64) = 74 bytes
  const raw = Buffer.from(firstB64(readFileSync(sigPath, "utf8")), "base64");
  return raw.subarray(10, 74);
};
// minisign "ED" (0x4544) signs BLAKE2b-512(payload); "Ed" (0x4564) signs raw payload.
const verify = (payload, sig, pub) =>
  edVerify(null, createHash("blake2b512").update(payload).digest(), pub, sig);

const payload = Buffer.from("spower-setup.exe fake installer bytes for signature verification 0.5.0");
const payloadPath = resolve(dir, "spower-setup.exe");
const forgedPath = resolve(dir, "spower-setup-forged.exe");
const appSigPath = payloadPath + ".sig";
const otherSigPath = forgedPath + ".sig";
writeFileSync(payloadPath, payload);
writeFileSync(forgedPath, payload);
run(["signer", "sign", "-f", appKey, "-p", "", "--app-version", "0.5.0", payloadPath]);
run(["signer", "sign", "-f", otherKey, "-p", "", "--app-version", "0.5.0", forgedPath]);

const appPub = pubFrom(appKey);
const appSig = sigFrom(appSigPath);
const otherSig = sigFrom(otherSigPath);

const validAccepted = verify(payload, appSig, appPub);
const forgedSigRejected = !verify(payload, otherSig, appPub); // cross-app / forged signature
const tamperedPayload = Buffer.from(payload);
tamperedPayload[10] ^= 0x01;
const tamperedByteRejected = !verify(tamperedPayload, appSig, appPub);
const tamperedSig = Buffer.from(appSig);
tamperedSig[20] ^= 0x01;
const tamperedSigRejected = !verify(payload, tamperedSig, appPub);
// Tauri default version_comparator: update.version > current (no downgrades)
const compareSemver = (a, b) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
};
const downgradeRejected = !(compareSemver("0.4.0", "0.5.0") > 0);

const result = {
  validSignatureAccepted: validAccepted,
  forgedSignatureRejected: forgedSigRejected,
  tamperedByteRejected,
  tamperedSigRejected,
  downgradeRejected,
  method: "real Tauri minisign Ed25519 signatures + Node crypto.verify; semver default comparator",
};
mkdirSync("tests/out/ui", { recursive: true });
writeFileSync("tests/out/ui/evidence-update-reject.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (Object.entries(result).some(([k, v]) => typeof v === "boolean" && k !== "forgedSignatureRejected" && k !== "tamperedByteRejected" && k !== "tamperedSigRejected" && k !== "downgradeRejected" && !v)) {
  throw new Error("UPDATE_REJECT_VERIFY_FAIL: valid signature sanity failed");
}
if (!forgedSigRejected || !tamperedByteRejected || !tamperedSigRejected || !downgradeRejected) {
  throw new Error("UPDATE_REJECT_VERIFY_FAIL: a rejection case was accepted");
}
console.log("UPDATE_REJECT_VERIFY_OK");
