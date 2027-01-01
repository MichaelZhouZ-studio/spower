/**
 * v0.6.0 Step 2/3: PPTX round-trip + <p:timing> + fidelity ledger verification.
 *   npx tsx scripts/pptx-verify.ts
 * Writes tests/out/ui/evidence-pptx.json and tests/out/*.pptx.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCanon, serializeCanon } from "../src/canon";
import { validateDoc } from "../src/validate";
import { diffDocs } from "../src/diff";
import { ppjsToPptx, pptxToPpjs } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";
import { RAW_CUSTOM_PROPERTY } from "../src/pptx/ledger";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../tests/out/ui");
const FIXTURES = ["minimal.ppjs", "table-chart.ppjs", "anim-nested.ppjs"];

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const results: Record<string, unknown>[] = [];
  let ok = true;
  for (const f of FIXTURES) {
    const path = resolve(here, `../tests/fixtures/${f}`);
    const src = parseCanon(readFileSync(path, "utf8"));
    const exported = ppjsToPptx(src);
    const pptxPath = resolve(here, `../tests/out/${f}.pptx`);
    writeFileSync(pptxPath, exported.pptx);
    const zip = readZip(exported.pptx);
    const imported = pptxToPpjs(exported.pptx);
    const canon2 = serializeCanon(imported.doc);
    const valid = validateDoc(imported.doc).filter((i) => i.severity === "error");
    const timingSlides = [...zip.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .map((k) => ({ part: k, hasTiming: (zip.get(k)?.toString("utf8") ?? "").includes("<p:timing>") }));
    const rawPart = zip.get("docProps/custom.xml")?.toString("utf8") ?? "";
    const counts = exported.ledger.reduce((acc: Record<string, number>, e) => {
      acc[e.category] = (acc[e.category] ?? 0) + 1; return acc;
    }, {});
    const diffs = diffDocs(src, imported.doc).filter((o) => !["docId", "pptxRaw"].includes(o.path));
    const res = {
      fixture: f,
      pptxBytes: exported.pptx.length,
      parts: zip.size,
      hasCustomRaw: rawPart.includes(RAW_CUSTOM_PROPERTY),
      timingSlides,
      ledgerCounts: counts,
      droppedEntries: exported.ledger.filter((e) => e.category === "dropped")
        .map((e) => ({ code: e.code, source: e.source, explanation: e.explanation })),
      approximatedEntries: exported.ledger.filter((e) => e.category === "approximated")
        .map((e) => ({ code: e.code, source: e.source, explanation: e.explanation })),
      importedSlides: imported.doc.slides.length,
      importedElements: imported.doc.slides.map((s) => s.elements.length),
      importedSteps: imported.doc.slides.map((s) => s.steps.length),
      importedCanonLen: canon2.length,
      importedValidateErrors: valid,
      roundTripDiffPaths: diffs.map((d) => d.path),
      warnings: [...exported.warnings, ...imported.warnings],
    };
    results.push(res);
    if (valid.length > 0 || !res.hasCustomRaw) ok = false;
    console.log(JSON.stringify({ fixture: f, pptxBytes: res.pptxBytes, parts: res.parts,
      ledgerCounts: counts, importedElements: res.importedElements, importedSteps: res.importedSteps,
      validateErrors: valid.length, diffPaths: res.roundTripDiffPaths.length }, null, 2));
  }
  const out = { PPTX_VERIFY_OK: ok, results };
  writeFileSync(resolve(OUT, "evidence-pptx.json"), JSON.stringify(out, null, 2), "utf8");
  console.log("PPTX_VERIFY_OK=" + ok);
  if (!ok) process.exitCode = 1;
}
main();
