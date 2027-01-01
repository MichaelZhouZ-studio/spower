import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseCanon } from "../src/canon";
import { ppjsToPptx } from "../src/pptx/convert";
import { EXPORT_BEHAVIOR_TABLE, verifyExportBehavior } from "../src/pptx/export-behavior-map";

describe("v0.6.0 Step 3: exportBehaviour 10-row fulfilment and no silent drops", () => {
  it("maps every v0.4.0 §4 row in native → approximated → json-only order", () => {
    expect(EXPORT_BEHAVIOR_TABLE).toHaveLength(10);
    const orders = EXPORT_BEHAVIOR_TABLE.map((r) => r.fulfilmentOrder);
    expect(orders.filter((o) => o === 1).length).toBeGreaterThan(0);
    expect(orders.filter((o) => o === 2).length).toBeGreaterThan(0);
    expect(orders.filter((o) => o === 3).length).toBeGreaterThan(0);
    const ledger = [
      ...ppjsToPptx(parseCanon(readFileSync("tests/fixtures/minimal.ppjs", "utf8"))).ledger,
      ...ppjsToPptx(parseCanon(readFileSync("tests/fixtures/table-chart.ppjs", "utf8"))).ledger,
      ...ppjsToPptx(parseCanon(readFileSync("tests/fixtures/anim-nested.ppjs", "utf8"))).ledger,
    ];
    const v = verifyExportBehavior(ledger);
    expect(v.ok).toBe(true);
    expect(v.rows.filter((r) => r.expectedCategory !== "n/a" && r.matched === 0)).toEqual([]);
    for (const e of ledger) {
      if (e.category !== "carried") {
        expect(e.source.length).toBeGreaterThan(0);
        expect(e.explanation.length).toBeGreaterThan(0);
      }
    }
  });
});
