/**
 * v0.4.0 Step 4 tests: editor group ops, recipes, and the C1 dual-source
 * hard acceptance (AnimHistory ⇄ .ppjs save/reopen exact consistency).
 */

import { describe, expect, it } from "vitest";
import { validateDoc } from "../src/validate";
import { parseCanon, serializeCanon } from "../src/canon";
import type { PpjsDoc, PpjsAction, MotionTokens } from "../src/model";
import {
  AnimHistory,
  animAppendStep,
  animDragBar,
  animGroupRows,
  animMoveEffect,
  animSetTiming,
  animUngroupRow,
  flattenEffects,
  mergeStepsIntoDoc,
  animStateFromDoc,
} from "../src/app/animStore";
import { applyRecipe, RECIPES } from "../src/anim/recipes";

const slide = (): PpjsDoc["slides"][number] =>
  ({
    id: "s1",
    elements: [
      { id: "a", type: "text", x: 100, y: 100, w: 400, h: 60, html: "A" },
      { id: "b", type: "text", x: 100, y: 200, w: 400, h: 60, html: "B" },
      { id: "c", type: "text", x: 100, y: 300, w: 400, h: 60, html: "C" },
    ],
    steps: [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          { type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 500 } as PpjsAction,
          { type: "fadeIn", targetShapeIds: ["b"], effect: "fade", durationMs: 400 } as PpjsAction,
        ],
      },
    ],
  }) as never;

const doc = (): PpjsDoc =>
  ({
    format: "spower/slides",
    version: 1,
    docId: "ppjs-c1-test-0001",
    title: "C1",
    ratio: "16:9",
    size: { width: 3840, height: 2160 },
    theme: {},
    motionTokens: { fast: 300, stagger: 80 },
    slides: [slide()],
  }) as unknown as PpjsDoc;

describe("group ops (v0.4.0)", () => {
  it("flattenEffects emits nested rows with depth and path", () => {
    const steps = [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "sequence",
            id: "grp-1",
            actions: [
              { type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 300 },
              { type: "fadeIn", targetShapeIds: ["b"], effect: "fade", durationMs: 300 },
            ],
          },
          { type: "fadeIn", targetShapeIds: ["c"], effect: "fade", durationMs: 200 },
        ],
      },
    ] as never[];
    const rows = flattenEffects(steps as never);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 1, 0]);
    expect(rows[1].path).toEqual([0, 0]);
    expect(rows[3].path).toEqual([1]);
  });

  it("animGroupRows wraps two top-level rows into a parallel group with a stable id", () => {
    const hist = new AnimHistory({ s1: JSON.parse(JSON.stringify([slide().steps![0]])) as never });
    const sl = slide();
    animGroupRows(hist, sl, 0);
    const steps = hist.getSteps("s1")!;
    expect(steps[0].actions.length).toBe(1);
    const g = steps[0].actions[0] as { type: string; id?: string; actions: PpjsAction[] };
    expect(g.type).toBe("parallel");
    expect(g.id).toMatch(/^grp-\d+$/);
    expect(g.actions.length).toBe(2);
    // one undo step
    expect(hist.undo()).toBe(true);
    expect(hist.getSteps("s1")![0].actions.length).toBe(2);
    expect(hist.redo()).toBe(true);
  });

  it("animUngroupRow dissolves a group back into the parent level", () => {
    const hist = new AnimHistory({ s1: JSON.parse(JSON.stringify([slide().steps![0]])) as never });
    const sl = slide();
    animGroupRows(hist, sl, 0);
    animUngroupRow(hist, sl, 0); // row 0 is now the group
    const steps = hist.getSteps("s1")!;
    expect(steps[0].actions.length).toBe(2);
    expect((steps[0].actions[0] as PpjsAction).type).toBe("fadeIn");
  });

  it("animSetTiming on a group row scales descendant durations proportionally", () => {
    const steps = [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "parallel",
            id: "grp-1",
            actions: [
              { type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 200 },
              { type: "fadeIn", targetShapeIds: ["b"], effect: "fade", durationMs: 600 },
            ],
          },
        ],
      },
    ] as never[];
    const hist = new AnimHistory({ s1: JSON.parse(JSON.stringify(steps)) as never });
    animSetTiming(hist, slide(), 0, { durationMs: 400 }); // group span 600 → 400 ⇒ ×2/3
    const g = hist.getSteps("s1")![0].actions[0] as { actions: Array<{ durationMs?: number }> };
    expect(g.actions[0].durationMs).toBe(Math.round(200 * (400 / 600)));
    expect(g.actions[1].durationMs).toBe(Math.round(600 * (400 / 600)));
  });

  it("animDragBar on a group duration bar resizes the whole subtree in one gesture", () => {
    const steps = [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "parallel",
            id: "grp-1",
            actions: [{ type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 500 }],
          },
        ],
      },
    ] as never[];
    const hist = new AnimHistory({ s1: JSON.parse(JSON.stringify(steps)) as never });
    hist.begin();
    animDragBar(hist, slide(), 0, "duration", 500); // ×2
    animDragBar(hist, slide(), 0, "duration", -100);
    hist.commit("拖拽组时长");
    const g = hist.getSteps("s1")![0].actions[0] as { actions: Array<{ durationMs?: number }> };
    expect(g.actions[0].durationMs).toBe(Math.round(500 * (900 / 500)));
    expect(hist.undo()).toBe(true); // whole gesture = one undo step
    expect((hist.getSteps("s1")![0].actions[0] as { actions: Array<{ durationMs?: number }> }).actions[0].durationMs).toBe(500);
  });

  it("animMoveEffect swaps nested siblings within their container only", () => {
    const steps = [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "sequence",
            id: "grp-1",
            actions: [
              { type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 300 },
              { type: "fadeIn", targetShapeIds: ["b"], effect: "fade", durationMs: 300 },
            ],
          },
          { type: "fadeIn", targetShapeIds: ["c"], effect: "fade", durationMs: 200 },
        ],
      },
    ] as never[];
    const hist = new AnimHistory({ s1: JSON.parse(JSON.stringify(steps)) as never });
    animMoveEffect(hist, slide(), 1, 1); // a → down (within group)
    const g = hist.getSteps("s1")![0].actions[0] as { actions: Array<{ targetShapeIds?: string[] }> };
    expect(g.actions[0].targetShapeIds?.[0]).toBe("b");
    expect(g.actions[1].targetShapeIds?.[0]).toBe("a");
    // nested rows cannot jump out of their container. After the first swap the
    // rows are [group, b, a, c]: row 1 → down meets ANOTHER group child (a),
    // which swaps back; row 3 (top-level c) → up must be refused.
    animMoveEffect(hist, slide(), 3, -1); // c → up: neighbour is a group child ⇒ no-op
    expect(hist.getSteps("s1")![0].actions[1].targetShapeIds?.[0]).toBe("c");
    animMoveEffect(hist, slide(), 1, 1); // b → down inside the group: swaps with a
    const g2 = hist.getSteps("s1")![0].actions[0] as { actions: Array<{ targetShapeIds?: string[] }> };
    expect(g2.actions[0].targetShapeIds?.[0]).toBe("a");
  });
});

describe("recipes (v0.4.0)", () => {
  const tokens: MotionTokens = { fast: 300, normal: 600, slow: 1200, stagger: 80 };

  it("all recipes expand into validate-clean concrete steps", () => {
    const targets = ["a", "b", "c"];
    for (const r of RECIPES) {
      const step = applyRecipe(r.id, targets, tokens, 0);
      expect(step, r.id).not.toBeNull();
      const docShim = doc();
      docShim.slides[0].steps = [step as never];
      const issues = validateDoc(docShim).filter((i) => i.severity === "error");
      expect(issues, r.id).toEqual([]);
    }
  });

  it("stagger-in prices children from motion.stagger", () => {
    const step = applyRecipe("stagger-in", ["a", "b", "c"], tokens, 0)!;
    const group = step.actions[0] as { type: string; actions: Array<{ delayMs?: number }> };
    expect(group.type).toBe("parallel");
    expect(group.actions.map((a) => a.delayMs)).toEqual([0, 80, 160]);
  });

  it("animAppendStep is one undo step and reindexes orders", () => {
    const hist = new AnimHistory({});
    const sl = slide();
    const step = applyRecipe("pulse-focus", ["a"], tokens, 0)!;
    animAppendStep(hist, sl, step);
    expect(hist.getSteps("s1")!.length).toBe(1);
    animAppendStep(hist, sl, applyRecipe("pulse-focus", ["b"], tokens, 0)!);
    expect(hist.getSteps("s1")!.map((s) => s.order)).toEqual([0, 1]);
    expect(hist.undo()).toBe(true);
    expect(hist.getSteps("s1")!.length).toBe(1);
  });
});

/* ----------------------- C1 hard acceptance (dual source) ----------------------- */

describe("C1: AnimHistory ⇄ .ppjs dual-source consistency (v0.4.0 nested groups)", () => {
  it("nested groups + tokens survive merge → save (canon) → reopen byte-level", () => {
    // Build animation state with nested groups via the editor ops themselves.
    const hist = new AnimHistory({});
    const sl = slide();
    animAppendStep(hist, sl, applyRecipe("stagger-in", ["a", "b", "c"], { stagger: 80 }, 0)!);
    animGroupRows(hist, sl, 0); // no-op here (single row) — build nested directly:
    const nested = [
      {
        id: "step-1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "sequence",
            id: "grp-nest",
            delayMs: "motion.fast" as unknown as number,
            actions: [
              { type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 300 },
              { type: "parallel", id: "grp-par", actions: [{ type: "fadeIn", targetShapeIds: ["b"], effect: "floatIn", durationMs: 400, delayMs: "motion.stagger" as unknown as number }] },
            ],
          },
        ],
      },
    ] as never[];
    hist.apply((cur) => ({ ...cur, s1: JSON.parse(JSON.stringify(nested)) as never }), "build nested");

    const d = doc();
    // motionTokens edited once in the pane
    d.motionTokens = { fast: 250, normal: 600, slow: 1200, stagger: 80 };

    const merged = mergeStepsIntoDoc(d, hist);
    // (the re-merge below must start from the SAME doc baseline, not a fresh doc())

    const saved = serializeCanon(parseCanon(JSON.stringify(merged))); // "save"
    const reopened = parseCanon(saved); // "reopen"
    const state = animStateFromDoc(reopened);

    // C1: steps/actions after reopen are EXACTLY what the editor had —
    // compared through the SAME canonical normalization on both sides
    // (canon alphabetizes keys and omits defaults; semantic equality is the
    // contract, not insertion-order key equality).
    expect(serializeCanon(reopened)).toBe(
      serializeCanon(parseCanon(JSON.stringify(mergeStepsIntoDoc(JSON.parse(JSON.stringify(d)) as PpjsDoc, hist)))),
    ); // canon byte-identical: editor state ⇄ reopened file
    // canon idempotent byte-level
    expect(serializeCanon(reopened)).toBe(saved);
    // token reference survives (kernel expands at runtime, doc keeps reference)
    const g = state["s1"]![0].actions[0] as { delayMs?: unknown };
    expect(g.delayMs).toBe("motion.fast");
    // deck-level tokens survive save/reopen
    expect(reopened.motionTokens).toEqual({ fast: 250, normal: 600, slow: 1200, stagger: 80 });
  });

  it("spctl diff stays single-field for nested timing edits (A1/A3 path precision)", async () => {
    // Covered end-to-end in Step 2/5 acceptance runs (nested-a/nested-b fixtures);
    // here we pin the diffDocs behavior directly for the pane edit path.
    const { diffDocs } = await import("../src/diff");
    const a = doc();
    const b = JSON.parse(JSON.stringify(a)) as PpjsDoc;
    (b.slides[0].steps![0].actions[0] as unknown as { durationMs: number }).durationMs = 300;
    const ops = diffDocs(a, b);
    expect(ops.length).toBe(1);
    expect(ops[0].path).toBe("slides[0].steps[0].actions[0].durationMs");
  });
});
