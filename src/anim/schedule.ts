/**
 * Deterministic schedule computation (v0.4.0 Step 3).
 *
 * A schedule is the flat list of paintable leaf nodes with absolute start/end
 * times (ms from the anchor step's start). It is a PURE function of
 * (steps, motionTokens) — the same input always yields the same schedule,
 * which is what makes arbitrary `seek(t)` deterministic (tinyfly discipline:
 * render from time, never from accumulated playhead state).
 *
 * Timing semantics (PowerPoint parity + additive v0.4.0 rules):
 * - durationMs / delayMs accept motion-token references ("motion.fast"),
 *   resolved here against the deck tokens (expansion lives in the kernel;
 *   the stored document keeps the reference).
 * - Within a step, nodes WITHOUT an explicit group trigger start at the
 *   step start + their own delayMs (v0.3.0 parallel semantics, unchanged).
 * - A node WITH an explicit trigger: `withPrevious` starts with the previous
 *   sibling's start; `afterPrevious` starts exactly at the previous
 *   sibling's end (own delayMs added on top).
 * - `parallel` group: children all start at the group start (+ own delayMs);
 *   group end = max over children (组完成时刻由子项最大值决定).
 * - `sequence` group: children run one after another (cursor accumulates
 *   each child's end; child delayMs relative to the cursor).
 * - `wait` occupies time in sequences but paints nothing.
 */

import type { MotionTokens, PpjsAction } from "../model";
import { resolveTiming } from "./conditions";
import { getEffect } from "./effects";

export interface SchedNode {
  action: PpjsAction;
  /** The resolved leaf effect name ("" for wait/non-paintable). */
  effect: string;
  /** Absolute start, ms from the anchor step start. */
  start: number;
  /** Absolute end = start + durationMs. */
  end: number;
}

interface Span {
  start: number;
  end: number;
  nodes: SchedNode[];
}

function leafDuration(action: PpjsAction, tokens: MotionTokens | undefined): number {
  const spec = getEffect(action.effect);
  const raw = action.durationMs;
  if (typeof raw === "number" && raw >= 0) return raw;
  if (typeof raw === "string") return resolveTiming(raw, tokens, spec?.defaultDurationMs ?? 500);
  return spec?.defaultDurationMs ?? 500;
}

function scheduleNode(action: PpjsAction, startTime: number, tokens: MotionTokens | undefined): Span {
  const delay = resolveTiming(action.delayMs, tokens, 0);
  const start = startTime + delay;

  if (action.type === "wait") {
    const d = resolveTiming(action.durationMs, tokens, 0);
    return { start, end: start + d, nodes: [] };
  }
  if (action.type === "parallel") {
    const nodes: SchedNode[] = [];
    let end = start;
    for (const child of action.actions) {
      const r = scheduleNode(child, start, tokens);
      nodes.push(...r.nodes);
      end = Math.max(end, r.end);
    }
    return { start, end, nodes };
  }
  if (action.type === "sequence") {
    const nodes: SchedNode[] = [];
    let cursor = start;
    for (const child of action.actions) {
      const r = scheduleNode(child, cursor, tokens);
      nodes.push(...r.nodes);
      cursor = r.end;
    }
    return { start, end: Math.max(start, cursor), nodes };
  }

  // Leaf effect node.
  const spec = getEffect(action.effect);
  const effect = spec?.effect ?? (action.type === "fadeIn" ? "fade" : action.type === "fadeOut" ? "fadeOut" : action.type === "move" ? "rawMove" : "");
  const dur = leafDuration(action, tokens);
  return { start, end: start + dur, nodes: [{ action, effect, start, end: start + dur }] };
}

/**
 * Schedule one step's actions (flat leaves, absolute times). `stepStart` is
 * the step's absolute start within the click group. A step-level `when`
 * condition must be evaluated by the caller BEFORE scheduling.
 */
export function scheduleStep(step: { trigger: { type: string }; actions: PpjsAction[] }, stepStart: number, tokens: MotionTokens | undefined): SchedNode[] {
  const nodes: SchedNode[] = [];
  let prevStart = stepStart;
  let prevEnd = stepStart;
  for (const action of step.actions) {
    const trigger = (action as { trigger?: { type?: unknown } }).trigger;
    const eff = trigger && typeof trigger === "object" && typeof trigger.type === "string" ? trigger.type : "";
    let base: number;
    if (eff === "withPrevious") base = prevStart;
    else if (eff === "afterPrevious") base = prevEnd;
    else base = stepStart; // v0.3.0 default: parallel with own delayMs
    const r = scheduleNode(action, base, tokens);
    nodes.push(...r.nodes);
    prevStart = r.start;
    prevEnd = r.end;
  }
  return nodes;
}

/** Schedule all steps of one click group (anchor step starts at 0). */
export function scheduleGroup(group: Array<{ trigger: { type: string }; actions: PpjsAction[] }>, tokens: MotionTokens | undefined): SchedNode[] {
  const nodes: SchedNode[] = [];
  let prevStart = 0;
  let prevEnd = 0;
  for (const step of group) {
    const start = step.trigger?.type === "withPrevious" ? prevStart : prevEnd;
    const stepNodes = scheduleStep(step, start, tokens);
    nodes.push(...stepNodes);
    prevStart = start;
    prevEnd = start + stepSpan(step, tokens);
  }
  return nodes;
}

/** Total occupancy of a step (max over its scheduled nodes' end, ≥ step start). */
export function stepSpan(step: { trigger: { type: string }; actions: PpjsAction[] }, tokens: MotionTokens | undefined, stepStart = 0): number {
  const nodes = scheduleStep(step, stepStart, tokens);
  return Math.max(0, ...nodes.map((n) => n.end - stepStart), 0);
}
