/**
 * v0.6.0 Step 3: exportBehaviour 10-row fulfilment + <p:timing> ledger verification.
 *   npx tsx scripts/timing-ledger-verify.ts
 * Writes tests/out/ui/evidence-timing-ledger.json.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCanon } from "../src/canon";
import { ppjsToPptx } from "../src/pptx/convert";
import { readZip } from "../src/pptx/zip";
import { EXPORT_BEHAVIOR_TABLE, verifyExportBehavior } from "../src/pptx/export-behavior-map";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../tests/out/ui");

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const allLedger = [];
  const timingChecks = [];
  for (const f of ["minimal.ppjs", "table-chart.ppjs", "anim-nested.ppjs"]) {
    const doc = parseCanon(readFileSync(resolve(here, `../tests/fixtures/${f}`), "utf8"));
    const out = ppjsToPptx(doc);
    const zip = readZip(out.pptx);
    allLedger.push(...out.ledger);
    for (const [part, data] of zip) {
      if (!/^ppt\/slides\/slide\d+\.xml$/.test(part)) continue;
      const xml = data.toString("utf8");
      timingChecks.push({ fixture: f, part, hasTiming: xml.includes("<p:timing>"),
        triggerNodes: (xml.match(/nodeType="(clickEffect|withEffect|afterEffect)"/g) ?? []).length,
        morph: xml.includes("<p14:morph option=\"byObject\"/>") });
    }
  }
  const verified = verifyExportBehavior(allLedger);
  const missingEvidence = verified.rows.filter((r) =>
    r.expectedCategory !== "n/a" && r.matched === 0).map((r) => r.v040Item);
  const out = {
    TIMING_LEDGER_OK: missingEvidence.length === 0 &&
      timingChecks.some((t) => t.hasTiming) &&
      timingChecks.some((t) => t.morph),
    tableRows: EXPORT_BEHAVIOR_TABLE.length,
    rows: verified.rows,
    timingChecks,
    missingEvidence,
    ledgerCounts: {
      carried: allLedger.filter((e) => e.category === "carried").length,
      approximated: allLedger.filter((e) => e.category === "approximated").length,
      dropped: allLedger.filter((e) => e.category === "dropped").length,
    },
  };
  writeFileSync(resolve(OUT, "evidence-timing-ledger.json"), JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify({ TIMING_LEDGER_OK: out.TIMING_LEDGER_OK,
    tableRows: out.tableRows, ledgerCounts: out.ledgerCounts, missingEvidence }, null, 2));
  if (!out.TIMING_LEDGER_OK) process.exitCode = 1;
}
main();
