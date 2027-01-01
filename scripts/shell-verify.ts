// v0.5.0 Step 2 reproducible file-lifecycle verification (Node side).
// Rust-side atomic replace, base64, sfnt name parsing and argv parsing are
// verified by `cargo test` in src-tauri.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStarterDeck, type PpjsDoc } from "../src/model";
import { validateDoc } from "../src/validate";
import { serializeCanon, parseCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { toSlideKit } from "../src/adapter/slidekitAdapter";
import { savePpjsFile, loadPpjsFile } from "../src/io/saveFile";
import { AnimHistory, animStateFromDoc, mergeStepsIntoDoc } from "../src/app/animStore";

const outDir = resolve("tests/out/shell-verify");
mkdirSync(outDir, { recursive: true });
const p1 = resolve(outDir, "lifecycle.ppjs");
const p2 = resolve(outDir, "lifecycle-v2.ppjs");

// 1. New blank deck
const doc: PpjsDoc = createStarterDeck("壳验收", { ratio: "16:9" });
const firstEl = doc.slides[0].elements[0] as { id: string; fontSize?: number };
firstEl.fontSize = 42; // 2. Edit one field

// 2b. Independent AnimHistory (C1 dual-source) with one step
const hist = new AnimHistory(animStateFromDoc(doc), 100);
const sid = doc.slides[0].id;
const step = {
  id: "st-shell", order: 0, trigger: { type: "onClick" },
  actions: [{ type: "fadeIn", targetShapeIds: [firstEl.id], durationMs: 600 }],
} as never;
hist.apply((cur) => ({ ...cur, [sid]: [step] }), "shell verify step");
mergeStepsIntoDoc(doc, hist);

// 3. Three-stage save chain: validate → render/compile check → atomic write + read-back
const issues = validateDoc(doc).filter((i) => i.severity === "error");
if (issues.length > 0) throw new Error(`validate stage failed: ${issues[0].path} ${issues[0].message}`);
const canonical = serializeCanon(doc);
toSlideKit(parseCanon(canonical)); // render/compile check
savePpjsFile(p1, doc);
const bytesOnDisk = readFileSync(p1, "utf8");
const canonicalByteIdentical = bytesOnDisk === canonical;

// 4. Reopen (same path as .ppjs file-association double-click entry)
const reopened = loadPpjsFile(p1);
const hist2 = new AnimHistory(animStateFromDoc(reopened.doc), 100);
const mergedReopen = mergeStepsIntoDoc(reopened.doc, hist2);
const c1ByteIdentical = serializeCanon(mergedReopen) === canonical;
// canon explicitizes default fields (delayMs/easing/kind), so compare on canonical form.
const normStore = (steps: unknown) =>
  JSON.parse(serializeCanon({ format: "spower/slides", version: 1,
    size: { width: 3840, height: 2160 }, slides: [{ id: sid, elements: [], steps }] } as never))
    .slides[0].steps;
const storeDiff = diffDocs(normStore(hist.get()[sid]), normStore(hist2.get()[sid]));
const storeMatchesDoc = storeDiff.length === 0;
if (!storeMatchesDoc) console.error("STORE_DIFF", JSON.stringify(storeDiff));

// 5. A1: one field changed → spctl diff has exactly one line
const v2: PpjsDoc = parseCanon(canonical);
const actions = (v2.slides[0].steps?.[0] as { actions: Array<{ durationMs?: number }> }).actions;
actions[0].durationMs = 300;
savePpjsFile(p2, v2);
const diffs = diffDocs(parseCanon(readFileSync(p1, "utf8")), parseCanon(readFileSync(p2, "utf8")));
const a1SingleDiff = diffs.length === 1 && diffs[0].path.includes("durationMs");

// 6. Theme never leaks into .ppjs
const themeFree = !/data-sp-|spower\.theme\.v1|"glass"|"darkMode"/.test(bytesOnDisk);

// 7. File association + startup argv contract (Rust unit-tested)
const cfg = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const fileAssoc = cfg.bundle.fileAssociations?.some((a: { ext: string[] }) => a.ext.includes("ppjs"));

const result = {
  newBlankOk: doc.slides.length > 0,
  editOk: firstEl.fontSize === 42,
  validateErrors: issues.length,
  renderCompileOk: true,
  atomicWriteReadBackOk: true,
  canonicalByteIdentical,
  c1ByteIdentical,
  storeMatchesDoc,
  a1SingleDiff,
  a1Diff: diffs[0] ?? null,
  themeFree,
  fileAssociationRegistered: Boolean(fileAssoc),
  startupArgvContract: "tauri::first_ppjs_arg + take_startup_file (cargo test)",
};
mkdirSync("tests/out/ui", { recursive: true });
writeFileSync("tests/out/ui/evidence-shell.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
const failed = Object.entries(result).filter(([, v]) => v === false || v === null);
if (failed.length > 0) throw new Error(`SHELL_VERIFY_FAIL: ${failed.map(([k]) => k).join(", ")}`);
console.log("SHELL_VERIFY_OK");
