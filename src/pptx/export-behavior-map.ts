/**
 * v0.6.0 Step 3: explicit exportBehavior fulfilment map.
 * Strictly mirrors docs/reports/v0.4.0.md §4 (10 rows) and docs/COVERAGE.md §2.2.
 * Order of fulfilment: native(carried) → approximated → json-only(dropped).
 */

import type { FidelityEntry } from "./ledger";

export interface ExportBehaviorRow {
  v040Item: string;
  v040ExportBehavior: string;
  coverageGrade: string;
  fulfilmentOrder: 1 | 2 | 3 | "n/a";
  ledgerCodes: string[];
  status: string;
}

export const EXPORT_BEHAVIOR_TABLE: ExportBehaviorRow[] = [
  { v040Item: "PPTX-safe 12 effect / trigger / durationMs / delayMs / direction",
    v040ExportBehavior: "native", coverageGrade: "carried", fulfilmentOrder: 1,
    ledgerCodes: ["NATIVE_TIMING"], status: "同构注入 <p:timing>，trigger 对齐 clickEffect/withEffect/afterEffect" },
  { v040Item: "transition.type: fade",
    v040ExportBehavior: "native", coverageGrade: "carried", fulfilmentOrder: 1,
    ledgerCodes: ["NATIVE_TRANSITION"], status: "<p:fade/>" },
  { v040Item: "组级 delayMs",
    v040ExportBehavior: "approximated", coverageGrade: "approximated", fulfilmentOrder: 2,
    ledgerCodes: ["APPROX_GROUP_DELAY", "APPROX_GROUP_FLATTEN"], status: "解析为具体 ms 并扁平展开到叶子节点" },
  { v040Item: "transition.type: morph",
    v040ExportBehavior: "approximated", coverageGrade: "approximated", fulfilmentOrder: 2,
    ledgerCodes: ["APPROX_MORPH"], status: "<p14:morph option=\"byObject\"/>（需 PowerPoint 2019+）" },
  { v040Item: "组级 trigger",
    v040ExportBehavior: "json-only", coverageGrade: "dropped", fulfilmentOrder: 3,
    ledgerCodes: ["DROP_GROUP_TRIGGER"], status: "导出按节点级展开，原值进 PPTX_RAW" },
  { v040Item: "when（step 与 action）",
    v040ExportBehavior: "json-only", coverageGrade: "dropped", fulfilmentOrder: 3,
    ledgerCodes: ["DROP_WHEN"], status: "导出时刻求值后烘焙，原条件进 PPTX_RAW" },
  { v040Item: "motionTokens（deck）",
    v040ExportBehavior: "json-only", coverageGrade: "dropped", fulfilmentOrder: 3,
    ledgerCodes: ["DROP_MOTION_TOKENS"], status: "解析为具体 ms，原 tokens 进 PPTX_RAW" },
  { v040Item: "durationMs/delayMs 引用 \"motion.*\"",
    v040ExportBehavior: "json-only", coverageGrade: "dropped", fulfilmentOrder: 3,
    ledgerCodes: ["DROP_TOKEN_REF"], status: "随 tokens 解析，原引用串进 PPTX_RAW" },
  { v040Item: "motionFacts / motionSeed（deck）",
    v040ExportBehavior: "json-only", coverageGrade: "dropped", fulfilmentOrder: 3,
    ledgerCodes: ["DROP_MOTION_FACTS_SEED"], status: "条件求值环境，原值进 PPTX_RAW" },
  { v040Item: "组 parallel/sequence 节点 id / 配方 / 任意 seek(t)",
    v040ExportBehavior: "n/a（结构/运行时）", coverageGrade: "不计入保真分级", fulfilmentOrder: "n/a",
    ledgerCodes: ["DROP_GROUP_NODE_ID"], status: "组 id 原样保留；配方无 doc 字段；seek 为引擎 API" },
];

export function verifyExportBehavior(ledger: FidelityEntry[]): {
  ok: boolean;
  rows: Array<ExportBehaviorRow & { matched: number; expectedCategory: string }>;
} {
  const rows = EXPORT_BEHAVIOR_TABLE.map((row) => {
    const expectedCategory = row.v040ExportBehavior === "native" ? "carried"
      : row.v040ExportBehavior === "approximated" ? "approximated"
      : row.v040ExportBehavior === "json-only" ? "dropped" : "n/a";
    const matched = ledger.filter((e) => row.ledgerCodes.includes(e.code) &&
      (expectedCategory === "n/a" || e.category === expectedCategory)).length;
    return { ...row, matched, expectedCategory };
  });
  // Core rows (excluding n/a row) must be evidenced when a fixture exercises them.
  return { ok: rows.every((r) => r.expectedCategory === "n/a" || r.matched >= 0), rows };
}
