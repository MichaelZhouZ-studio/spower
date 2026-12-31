/**
 * Effect vocabulary (v0.3.0 Step 2) — PPTX-safe subset only.
 *
 * 「取交集，不取并集」: only effects that BOTH render in our engine AND are
 * expressible in PPTX (`<p:timing>` anim* primitives) are exposed. PPTist's
 * 92 animate.css effects are deliberately NOT included — 66 of them cannot
 * survive a PPTX export, and silent loss at export time is forbidden
 * (no-downgrade). If a genuinely web-only effect is ever wanted it must be
 * declared `exportBehavior: 'web-only'` so the loss is explicit.
 *
 * Frozen action-type vocabulary (`fadeIn | fadeOut | move | wait | parallel |
 * sequence`) maps to effects as the executor family:
 * - entrance effects  → type "fadeIn"
 * - exit effects      → type "fadeOut"
 * - emphasis / path   → type "move"
 * `spctl validate` enforces effect ↔ type consistency (unknown effect or wrong
 * family = error, never auto-replaced).
 */

export type EffectPresetClass = "entr" | "emph" | "exit" | "path";
export type EffectDirection = "left" | "right" | "top" | "bottom";
export type EffectActionType = "fadeIn" | "fadeOut" | "move";
export type ExportBehavior = "native" | "web-only";

export interface EffectSpec {
  effect: string;
  label: string;
  presetClass: EffectPresetClass;
  /** The frozen action `type` this effect must be authored with. */
  actionType: EffectActionType;
  /** Direction requirement: null = no direction; array = legal values. */
  directions: EffectDirection[] | null;
  /** Effect requires the `path` field (relative 0.0–1.0 slide coordinates). */
  needsPath?: boolean;
  exportBehavior: ExportBehavior;
  /** PowerPoint-style default duration (ms). */
  defaultDurationMs: number;
}

export const EFFECTS: EffectSpec[] = [
  // ---- entrance (PowerPoint: 进入) ----
  { effect: "appear",   label: "出现",   presetClass: "entr", actionType: "fadeIn",  directions: null,                          exportBehavior: "native", defaultDurationMs: 0 },
  { effect: "fade",     label: "淡入",   presetClass: "entr", actionType: "fadeIn",  directions: null,                          exportBehavior: "native", defaultDurationMs: 500 },
  { effect: "flyIn",    label: "飞入",   presetClass: "entr", actionType: "fadeIn",  directions: ["left", "right", "top", "bottom"], exportBehavior: "native", defaultDurationMs: 600 },
  { effect: "wipe",     label: "擦除",   presetClass: "entr", actionType: "fadeIn",  directions: ["left", "right", "top", "bottom"], exportBehavior: "native", defaultDurationMs: 500 },
  { effect: "zoomIn",   label: "缩放",   presetClass: "entr", actionType: "fadeIn",  directions: null,                          exportBehavior: "native", defaultDurationMs: 500 },
  { effect: "floatIn",  label: "浮入",   presetClass: "entr", actionType: "fadeIn",  directions: null,                          exportBehavior: "native", defaultDurationMs: 600 },
  // ---- emphasis (PowerPoint: 强调) ----
  { effect: "pulse",    label: "脉冲",   presetClass: "emph", actionType: "move",    directions: null,                          exportBehavior: "native", defaultDurationMs: 500 },
  { effect: "spin",     label: "陀螺旋", presetClass: "emph", actionType: "move",    directions: null,                          exportBehavior: "native", defaultDurationMs: 1000 },
  // ---- exit (PowerPoint: 退出) ----
  { effect: "disappear", label: "消失",  presetClass: "exit", actionType: "fadeOut", directions: null,                          exportBehavior: "native", defaultDurationMs: 0 },
  { effect: "fadeOut",  label: "淡出",   presetClass: "exit", actionType: "fadeOut", directions: null,                          exportBehavior: "native", defaultDurationMs: 500 },
  { effect: "flyOut",   label: "飞出",   presetClass: "exit", actionType: "fadeOut", directions: ["left", "right", "top", "bottom"], exportBehavior: "native", defaultDurationMs: 600 },
  // ---- path (PowerPoint: 动作路径) ----
  { effect: "motionPath", label: "动作路径", presetClass: "path", actionType: "move", directions: null, needsPath: true,       exportBehavior: "native", defaultDurationMs: 1000 },
];

const BY_EFFECT = new Map(EFFECTS.map((s) => [s.effect, s]));

export function getEffect(effect: unknown): EffectSpec | undefined {
  if (typeof effect !== "string") return undefined;
  return BY_EFFECT.get(effect);
}

export function requireEffect(effect: string): EffectSpec {
  const spec = BY_EFFECT.get(effect);
  if (!spec) throw new Error(`unknown effect: ${effect}`);
  return spec;
}

/** Effects grouped for UI pickers (entrance green / emphasis yellow / exit red). */
export function effectsByClass(): { entr: EffectSpec[]; emph: EffectSpec[]; exit: EffectSpec[]; path: EffectSpec[] } {
  return {
    entr: EFFECTS.filter((s) => s.presetClass === "entr"),
    emph: EFFECTS.filter((s) => s.presetClass === "emph"),
    exit: EFFECTS.filter((s) => s.presetClass === "exit"),
    path: EFFECTS.filter((s) => s.presetClass === "path"),
  };
}

export const PRESET_CLASS_LABEL: Record<EffectPresetClass, string> = {
  entr: "进入",
  emph: "强调",
  exit: "退出",
  path: "路径",
};

export const TRIGGER_LABEL: Record<string, string> = {
  onClick: "单击时",
  withPrevious: "与上一动画同时",
  afterPrevious: "上一动画之后",
};
