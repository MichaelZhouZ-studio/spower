/**
 * Animation-pane data store (v0.3.0 Step 3).
 *
 * The AUTHORITATIVE animation state lives here, NOT in the SlideKit deck:
 * SlideKit's store records every commit in its undo history and exposes no
 * bypass, so animation timing edits are kept outside the deck entirely and
 * merged into the .ppjs doc at save / reopen / rescale / present time
 * (mergeStepsIntoDoc). This gives the pane a genuinely separate undo stack —
 * canvas Ctrl+Z can never touch animation timing (motionary
 * createTimelineHistory semantics: one drag = one undo step via
 * begin()/commit() gestures).
 */

import { cascadeRemoveElementAnimations, reindexSteps, type PpjsAction, type PpjsDoc, type Slide, type Step, type Trigger } from "../model";
import { type EffectSpec } from "../anim/effects";

import { actionDurationMs } from "../anim/engine";

export interface EffectRow {
  /** Global order across the slide (0..n-1), used for reorder/delete. */
  index: number;
  stepIndex: number;
  /** Top-level action index (kept for legacy callers); children use `path`. */
  actionIndex: number;
  /** Action index path from the step root — [] means top level. (v0.4.0) */
  path: number[];
  /** Nesting depth (0 = top-level action, 1 = inside one group, …). */
  depth: number;
  trigger: Trigger["type"];
  action: PpjsAction;
}

export type AnimState = Record<string, Step[]>;

interface HistoryEntry {
  before: AnimState;
  after: AnimState;
  label?: string;
}

/** Snapshot-pair history with gesture coalescing (adapted from motionary). */
export class AnimHistory {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private tx: { before: AnimState; label?: string } | null = null;
  private subs = new Set<(s: AnimState) => void>();

  constructor(private state: AnimState = {}, private limit = 100) {}

  get(): AnimState {
    return this.state;
  }

  getSteps(slideId: string): Step[] {
    return this.state[slideId] ?? [];
  }

  subscribe(fn: (s: AnimState) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private emit(): void {
    for (const fn of this.subs) fn(this.state);
  }

  private push(entry: HistoryEntry): void {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  /** Apply a change as ONE undo step. */
  apply(change: (cur: AnimState) => AnimState, label?: string): void {
    const before = this.state;
    const after = change(before);
    if (this.tx) {
      // inside a gesture: update state without pushing an entry
      this.state = after;
      this.emit();
      return;
    }
    this.state = after; // v0.4.0 fix: the non-gesture path must commit the live state too
    this.push({ before, after, label });
    this.emit();
  }

  /** Start a drag gesture: subsequent apply() calls add no undo entries. */
  begin(): void {
    if (!this.tx) this.tx = { before: this.state };
  }

  /** End the gesture as one undo step (no entry when nothing changed). */
  commit(label?: string): void {
    const tx = this.tx;
    this.tx = null;
    if (!tx) return;
    if (tx.before === this.state) return;
    this.past.push({ before: tx.before, after: this.state, label: tx.label ?? label });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.emit();
  }

  /** Abort the gesture and restore the pre-gesture state. */
  cancel(): void {
    const tx = this.tx;
    this.tx = null;
    if (tx && tx.before !== this.state) {
      this.state = tx.before;
      this.emit();
    }
  }

  undo(): boolean {
    const entry = this.past.pop();
    if (!entry) return false;
    this.future.push({ before: this.state, after: entry.after, label: entry.label });
    this.state = entry.before;
    this.emit();
    return true;
  }

  redo(): boolean {
    const entry = this.future.pop();
    if (!entry) return false;
    this.past.push({ before: this.state, after: entry.after, label: entry.label });
    this.state = entry.after;
    this.emit();
    return true;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Replace the state and forget every step (after loading a file). */
  reset(state: AnimState): void {
    this.state = state;
    this.past = [];
    this.future = [];
    this.tx = null;
    this.emit();
  }
}

// ---------------------------------------------------------------------------
// Flattening: steps ⇄ effect rows
// ---------------------------------------------------------------------------

export function flattenEffects(steps: Step[]): EffectRow[] {
  const rows: EffectRow[] = [];
  (steps ?? []).forEach((st, stepIndex) => {
    const trigger = (st.trigger?.type ?? "onClick") as Trigger["type"];
    const walk = (actions: PpjsAction[], path: number[], depth: number): void => {
      actions.forEach((action, i) => {
        rows.push({ index: rows.length, stepIndex, actionIndex: path[0] ?? i, path: [...path, i], depth, trigger, action });
        if (action.type === "parallel" || action.type === "sequence") walk(action.actions, [...path, i], depth + 1);
      });
    };
    walk(st.actions ?? [], [], 0);
  });
  return rows;
}

/** Resolve a row's parent actions array (the container holding the node). */
function containerOf(steps: Step[], row: EffectRow): PpjsAction[] | null {
  const step = steps[row.stepIndex];
  if (!step) return null;
  let arr = step.actions;
  for (let d = 0; d < row.path.length - 1; d++) {
    const node = arr?.[row.path[d]];
    if (!node || (node.type !== "parallel" && node.type !== "sequence")) return null;
    arr = node.actions;
  }
  return arr ?? null;
}

/** Resolve a row's node. */
function nodeOf(steps: Step[], row: EffectRow): PpjsAction | undefined {
  return containerOf(steps, row)?.[row.path[row.path.length - 1]];
}

let groupSeq = 0;
function mintGroupId(steps: Step[]): string {
  const used = new Set<string>();
  const collect = (actions: PpjsAction[]): void => {
    for (const a of actions) {
      if (typeof a.id === "string") used.add(a.id);
      if (a.type === "parallel" || a.type === "sequence") collect(a.actions);
    }
  };
  for (const st of steps) collect(st.actions ?? []);
  for (;;) {
    const id = `grp-${++groupSeq}`;
    if (!used.has(id)) return id;
  }
}

/** Scale every descendant leaf durationMs of a group node by `factor`. */
function scaleGroupDurations(action: PpjsAction, factor: number): void {
  for (const child of (action as { actions?: PpjsAction[] }).actions ?? []) {
    if (child.type === "parallel" || child.type === "sequence") {
      scaleGroupDurations(child, factor);
    } else if (typeof child.durationMs === "number") {
      child.durationMs = Math.max(0, Math.round(child.durationMs * factor));
    }
  }
}

function groupSpan(action: PpjsAction, tokens?: unknown): number {
  const delay = typeof action.delayMs === "number" && action.delayMs > 0 ? action.delayMs : 0;
  return actionDurationMs(action, tokens as never) - delay;
}

/**
 * Rebuild steps from an ordered flat list of (trigger, action) pairs.
 * Each `onClick` starts a new step; withPrevious/afterPrevious join the
 * current step. Trigger of a rebuilt step = its anchor's trigger.
 * Step ids are minted deterministically (`step-N`, smallest unused integer
 * against the incoming steps' ids and the ids minted during this rebuild).
 */
export function rowsToSteps(rows: Array<{ trigger: Trigger["type"]; action: PpjsAction }>, existingSteps: Step[] = []): Step[] {
  const used = new Set<string>();
  const collect = (steps: Step[]): void => {
    for (const st of steps) {
      used.add(st.id);
      const collectActions = (actions: PpjsAction[]): void => {
        for (const a of actions) {
          if (typeof a.id === "string") used.add(a.id);
          if (a.type === "parallel" || a.type === "sequence") collectActions(a.actions);
        }
      };
      collectActions(st.actions ?? []);
    }
  };
  collect(existingSteps);
  const mint = (): string => {
    let n = 1;
    while (used.has(`step-${n}`)) n++;
    const id = `step-${n}`;
    used.add(id);
    return id;
  };
  const steps: Step[] = [];
  let current: Step | null = null;
  for (const row of rows) {
    if (row.trigger === "onClick" || !current) {
      current = { id: mint(), order: steps.length, trigger: { type: row.trigger }, actions: [row.action] };
      steps.push(current);
    } else {
      current.actions.push(row.action);
    }
  }
  steps.forEach((st, i) => (st.order = i));
  return steps;
}

// ---------------------------------------------------------------------------
// Pane operations (each = one undo step unless inside a gesture)
// ---------------------------------------------------------------------------

function cloneSteps(steps: Step[]): Step[] {
  return JSON.parse(JSON.stringify(steps)) as Step[];
}

export function animAddEffect(
  hist: AnimHistory,
  slide: Slide,
  elementId: string,
  spec: EffectSpec,
  trigger: Trigger["type"] = "onClick",
): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const action: PpjsAction = {
      type: spec.actionType,
      kind: spec.presetClass === "entr" ? "entrance" : spec.presetClass === "exit" ? "exit" : spec.presetClass === "path" ? "path" : "emphasis",
      effect: spec.effect,
      targetShapeIds: [elementId],
      ...(spec.defaultDurationMs > 0 ? { durationMs: spec.defaultDurationMs } : {}),
      easing: "ease-out",
    } as PpjsAction;
    steps.push({ id: rowsToSteps([{ trigger, action }], steps)[0].id, order: steps.length, trigger: { type: trigger }, actions: [action] });
    return { ...cur, [slide.id]: steps };
  }, `添加动画 ${spec.label}`);
}

export function animSetTrigger(hist: AnimHistory, slide: Slide, rowIndex: number, trigger: Trigger["type"]): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    if (!row || row.depth > 0) return cur; // trigger is step-level; group triggers edited as data
    steps[row.stepIndex].trigger = { type: trigger };
    return { ...cur, [slide.id]: steps };
  }, "修改开始方式");
}

export function animSetTiming(
  hist: AnimHistory,
  slide: Slide,
  rowIndex: number,
  patch: { durationMs?: number; delayMs?: number; easing?: string },
): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    if (!row) return cur;
    const action = nodeOf(steps, row) as (PpjsAction & Record<string, unknown>) | undefined;
    if (!action) return cur;
    if (action.type === "parallel" || action.type === "sequence") {
      // 组级时长条: proportional scale of descendant leaf durations.
      if (patch.durationMs !== undefined) {
        const oldSpan = Math.max(1, groupSpan(action as PpjsAction));
        const factor = Math.max(0, patch.durationMs) / oldSpan;
        scaleGroupDurations(action as PpjsAction, factor);
      }
      if (patch.delayMs !== undefined) action.delayMs = Math.max(0, Math.round(patch.delayMs));
      return { ...cur, [slide.id]: steps };
    }
    if (patch.durationMs !== undefined) action.durationMs = Math.max(0, Math.round(patch.durationMs));
    if (patch.delayMs !== undefined) action.delayMs = Math.max(0, Math.round(patch.delayMs));
    if (patch.easing !== undefined) action.easing = patch.easing;
    return { ...cur, [slide.id]: steps };
  }, "修改计时");
}

export function animMoveEffect(hist: AnimHistory, slide: Slide, rowIndex: number, dir: -1 | 1): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    const target = rows[rowIndex + dir];
    // Top-level rows rebuild via rowsToSteps (v0.3.0 path); nested rows swap
    // within their own container only — structure never silently flattens.
    if (row && row.depth > 0) {
      if (!target || target.stepIndex !== row.stepIndex || target.path.slice(0, -1).join() !== row.path.slice(0, -1).join()) return cur;
      const container = containerOf(steps, row)!;
      const i = row.path[row.path.length - 1];
      const j = target.path[target.path.length - 1];
      const tmp = container[i];
      container[i] = container[j];
      container[j] = tmp;
      return { ...cur, [slide.id]: steps };
    }
    if (!row || !target) return cur;
    if (target.stepIndex !== row.stepIndex || target.depth > 0) return cur;
    const arr = steps[row.stepIndex].actions;
    const i = row.path[0] ?? row.actionIndex;
    const j = target.path[0] ?? target.actionIndex;
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
    return { ...cur, [slide.id]: steps };
  }, "调整动画顺序");
}

export function animRemoveEffect(hist: AnimHistory, slide: Slide, rowIndex: number): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    if (!row) return cur;
    const step = steps[row.stepIndex];
    const container = containerOf(steps, row);
    if (!container) return cur;
    container.splice(row.path[row.path.length - 1], 1);
    const kept = step.actions.length > 0 ? steps : steps.filter((s) => s.id !== step.id);
    reindexSteps({ steps: kept } as Slide);
    return { ...cur, [slide.id]: kept };
  }, "删除动画");
}

/** Drag gesture: move the bar (delay) or resize it (duration). One undo step. */
export function animDragBar(
  hist: AnimHistory,
  slide: Slide,
  rowIndex: number,
  mode: "delay" | "duration",
  deltaMs: number,
): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    if (!row) return cur;
    const action = nodeOf(steps, row) as (PpjsAction & Record<string, unknown>) | undefined;
    if (!action) return cur;
    if (action.type === "parallel" || action.type === "sequence") {
      // 组级时长条 drag: proportional resize of the whole subtree (one undo step via gesture).
      if (mode === "duration") {
        const oldSpan = Math.max(1, groupSpan(action as PpjsAction));
        const newSpan = Math.max(0, oldSpan + deltaMs);
        scaleGroupDurations(action as PpjsAction, newSpan / oldSpan);
      } else {
        action.delayMs = Math.max(0, Math.round(((typeof action.delayMs === "number" ? action.delayMs : 0) + deltaMs)));
      }
      return { ...cur, [slide.id]: steps };
    }
    if (mode === "delay") {
      action.delayMs = Math.max(0, Math.round(((typeof action.delayMs === "number" ? action.delayMs : 0) + deltaMs)));
    } else {
      action.durationMs = Math.max(0, Math.round(((typeof action.durationMs === "number" ? action.durationMs : 0) + deltaMs)));
    }
    return { ...cur, [slide.id]: steps };
  });
}

/**
 * Wrap two CONSECUTIVE top-level rows into one parallel group (v0.4.0).
 * Children keep their delayMs (relative to the group start = step start).
 * One undo step; group gets a stable node id (grp-N).
 */
export function animGroupRows(hist: AnimHistory, slide: Slide, rowIndex: number): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const a = rows[rowIndex];
    const b = rows[rowIndex + 1];
    if (!a || !b || a.depth > 0 || b.depth > 0 || a.stepIndex !== b.stepIndex) return cur;
    const arr = steps[a.stepIndex].actions;
    const i = a.path[0] ?? a.actionIndex;
    const removed = arr.splice(i, 2);
    const group: PpjsAction = { type: "parallel", id: mintGroupId(steps), actions: removed };
    arr.splice(i, 0, group);
    return { ...cur, [slide.id]: steps };
  }, "组合动画");
}

/** Dissolve a group node: its children splice into the parent level. One undo step. */
export function animUngroupRow(hist: AnimHistory, slide: Slide, rowIndex: number): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    const rows = flattenEffects(steps);
    const row = rows[rowIndex];
    if (!row) return cur;
    const node = nodeOf(steps, row);
    if (!node || (node.type !== "parallel" && node.type !== "sequence")) return cur;
    const container = containerOf(steps, row)!;
    const i = row.path[row.path.length - 1];
    const children = (node as { actions: PpjsAction[] }).actions;
    container.splice(i, 1, ...children);
    return { ...cur, [slide.id]: steps };
  }, "解除组合");
}

/** Append a fully-built step (recipe/preset expansion) as one undo step. */
export function animAppendStep(hist: AnimHistory, slide: Slide, step: Step): void {
  hist.apply((cur) => {
    const steps = cloneSteps(cur[slide.id] ?? []);
    steps.push(cloneSteps([step])[0]);
    steps.forEach((st, i) => (st.order = i));
    return { ...cur, [slide.id]: steps };
  }, "应用动画配方");
}

/** Per-page explicit on/off: off = clear this slide's steps (never global). */
export function animSetPageEnabled(hist: AnimHistory, slide: Slide, enabled: boolean): void {
  hist.apply((cur) => ({ ...cur, [slide.id]: enabled ? (cur[slide.id] ?? []) : [] }), enabled ? "启用本页动画" : "关闭本页动画");
}

export function animSetSteps(hist: AnimHistory, slide: Slide, steps: Step[]): void {
  hist.apply((cur) => ({ ...cur, [slide.id]: cloneSteps(steps) }), "应用动画预设");
}

/** Write-time cascade: element deleted → its actions are removed here. */
export function animCascadeElement(hist: AnimHistory, slideId: string, elementId: string): boolean {
  const steps = hist.getSteps(slideId);
  if (!steps.length) return false;
  const probe: Slide = { id: slideId, elements: [], steps: cloneSteps(steps) };
  const changed = cascadeRemoveElementAnimations(probe, elementId);
  if (changed) hist.apply((cur) => ({ ...cur, [slideId]: probe.steps ?? [] }), "级联清理动画");
  return changed;
}

/** Merge the store's steps into a doc (save / reopen / rescale / present). */
export function mergeStepsIntoDoc(doc: PpjsDoc, hist: AnimHistory): PpjsDoc {
  const state = hist.get();
  for (const slide of doc.slides) {
    if (state[slide.id] !== undefined) slide.steps = cloneSteps(state[slide.id]);
  }
  return doc;
}

/** Read steps out of a parsed doc into a fresh store state. */
export function animStateFromDoc(doc: PpjsDoc): AnimState {
  const state: AnimState = {};
  for (const slide of doc.slides) state[slide.id] = cloneSteps(slide.steps ?? []);
  return state;
}
