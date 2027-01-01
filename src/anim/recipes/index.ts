/**
 * Animation recipes (v0.4.0 Step 4) — the editor-kernel asset library.
 *
 * A recipe is a pure-DATA generator: given target element ids and the deck's
 * motionTokens it expands into a fully concrete, validate-legal step (kernel
 * expansion — no recipe reference is stored in the .ppjs, so C1 dual-source
 * consistency is trivially preserved and PPTX-safe vocabulary is untouched).
 * NOT a Skill document pack (v0.9.0) — this lives with the kernel on purpose.
 *
 * Token discipline: expansion READS deck tokens (motion.stagger) at apply
 * time, so "change the token once, whole deck follows" also re-prices future
 * recipe applications.
 */

import type { MotionTokens, PpjsAction, Step } from "../../model";

export interface RecipeDef {
  id: string;
  label: string;
  /** Hint shown in the pane (target count expectations). */
  hint: string;
  build: (targets: string[], tokens: MotionTokens | undefined) => Step | null;
}

function stagger(tokens: MotionTokens | undefined): number {
  const t = tokens?.stagger;
  return typeof t === "number" && t >= 0 ? t : 80;
}

function entrance(target: string, delayMs: number, effect = "fade"): PpjsAction {
  return {
    type: "fadeIn",
    kind: "entrance",
    targetShapeIds: [target],
    effect,
    durationMs: 500,
    delayMs: Math.max(0, Math.round(delayMs)),
    easing: "ease-out",
  } as PpjsAction;
}

export const RECIPES: RecipeDef[] = [
  {
    id: "stagger-in",
    label: "逐条错峰浮入",
    hint: "多个目标按 motion.stagger 逐条淡入（一个并行组）",
    build: (targets, tokens) => {
      if (targets.length === 0) return null;
      if (targets.length === 1) {
        return {
          id: `step-recipe-${targets[0]}-in`,
          order: 0,
          trigger: { type: "onClick" },
          actions: [entrance(targets[0], 0)],
        };
      }
      const st = stagger(tokens);
      return {
        id: `step-recipe-stagger-${targets.length}`,
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "parallel",
            id: `grp-stagger-${targets.length}`,
            actions: targets.map((t, i) => entrance(t, i * st)),
          } as PpjsAction,
        ],
      };
    },
  },
  {
    id: "title-then-content",
    label: "标题先行·内容跟进",
    hint: "第一个目标先淡入，其余目标在其后依序淡入（一个顺序组）",
    build: (targets, tokens) => {
      if (targets.length === 0) return null;
      const st = stagger(tokens);
      const first = entrance(targets[0], 0);
      const rest = targets.slice(1).map((t, i) => entrance(t, (i + 1) * st, "floatIn"));
      return {
        id: `step-recipe-title-${targets.length}`,
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "sequence",
            id: `grp-title-${targets.length}`,
            actions: [first, ...(rest.length ? [{ type: "parallel", id: `grp-title-rest-${targets.length}`, actions: rest } as PpjsAction] : [])],
          } as PpjsAction,
        ],
      };
    },
  },
  {
    id: "pulse-focus",
    label: "聚焦脉冲",
    hint: "对单个目标做强调脉冲（emphasis）",
    build: (targets) => {
      if (targets.length === 0) return null;
      return {
        id: `step-recipe-pulse-${targets[0]}`,
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          {
            type: "move",
            kind: "emphasis",
            targetShapeIds: [targets[0]],
            effect: "pulse",
            durationMs: 500,
            easing: "ease-in-out",
          } as PpjsAction,
        ],
      };
    },
  },
];

/** Apply a recipe by id; returns null for unknown ids or empty targets. */
export function applyRecipe(id: string, targets: string[], tokens: MotionTokens | undefined, order: number): Step | null {
  const def = RECIPES.find((r) => r.id === id);
  if (!def) return null;
  const step = def.build(targets, tokens);
  if (!step) return null;
  step.order = order;
  return step;
}
