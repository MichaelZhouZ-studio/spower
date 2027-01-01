/**
 * PresentationEngine (v0.3.0 Step 1) — layered after TLDraw-Present
 * `src/presentation/engine.ts` (MIT, github.com/Mighty-Raindeer/TLDraw-Present).
 *
 * Pure TypeScript state machine: zero React, zero DOM imports. All element
 * access goes through the narrow {@link AnimPort}; all mutations are visual
 * overlays applied by the port, so playback NEVER enters the editor's undo
 * history and never mutates document data.
 *
 * Input policy (tldraw Present semantics, PowerPoint parity):
 * - `next()` during an active run finishes it immediately (no input queue);
 *   the NEXT `next()` advances to the next click group.
 * - slide entry auto-runs the first group when its first step trigger is
 *   withPrevious/afterPrevious (no click to wait for at slide start).
 * - backward navigation / exit cancels runs without end states, then rebuilds
 *   from snapshots (restore + instant-apply).
 *
 * PPJS trigger semantics: steps are partitioned into CLICK GROUPS — each
 * `onClick` step starts a new group; `withPrevious`/`afterPrevious` steps join
 * the current group. Within a group: `withPrevious` shares the previous
 * step's start time, `afterPrevious` starts exactly when the previous step
 * ends. Step duration = max over actions of (delayMs + durationMs).
 */

import { Animator } from "./tween";
import { RunContext, applyActionInstant, runAction } from "./actionRunner";
import { getEffect } from "./effects";
import { evaluateCond, resolveTiming } from "./conditions";
import { scheduleGroup, type SchedNode } from "./schedule";
import { leafFrameAt } from "./frameAt";
import { getEasing } from "./easings";
import type { CondExpr, MotionTokens, PpjsAction } from "../model";
import type { AnimPort, AnimSlideData } from "./port";

export interface PlaybackState {
  isPresenting: boolean;
  currentSlideIndex: number;
  /** Completed click groups on the current slide == index of the next group. */
  currentGroupIndex: number;
  totalGroups: number;
  isAnimating: boolean;
  isSlideComplete: boolean;
  isPreviewing: boolean;
}

interface ClickGroup {
  /** Trigger of the anchor step (first step of the group). */
  trigger: string;
  steps: AnimSlideData["steps"];
}

export interface EngineCallbacks {
  /** next() finished the last group of a non-final slide → host advances the slide. */
  onSlideEnd?: () => void;
  /** next() finished the last group of the final slide → host ends the presentation. */
  onDeckEnd?: () => void;
  /** previous() before the first group → host goes back one slide (fully played). */
  onSlideStart?: () => void;
}

const IDLE_STATE: PlaybackState = {
  isPresenting: false,
  currentSlideIndex: -1,
  currentGroupIndex: 0,
  totalGroups: 0,
  isAnimating: false,
  isSlideComplete: false,
  isPreviewing: false,
};

export class PresentationEngine {
  private slides: AnimSlideData[] = [];
  private slideIndex = -1;
  private prevSlideIndex = -1;
  private groups: ClickGroup[] = [];
  private groupsCompleted = 0;
  private presenting = false;
  private previewing = false;
  private paused = false;

  private currentRun: RunContext | null = null;
  /** Model state of every element touched this session (first-touch snapshot). */
  private originalStates = new Map<string, { slideIndex: number; state: { x: number; y: number; w: number; h: number; rotation: number; opacity: number } }>();

  private listeners = new Set<(state: PlaybackState) => void>();

  constructor(
    private port: AnimPort,
    private animator: Animator = new Animator(),
    private cb: EngineCallbacks = {},
  ) {}

  loadDeck(slides: AnimSlideData[]): void {
    this.slides = slides;
  }

  get isPresenting(): boolean {
    return this.presenting;
  }

  getPlaybackState(): PlaybackState {
    if (!this.presenting && !this.previewing) return { ...IDLE_STATE };
    return {
      isPresenting: this.presenting,
      currentSlideIndex: this.slideIndex,
      currentGroupIndex: this.groupsCompleted,
      totalGroups: this.groups.length,
      isAnimating: this.currentRun !== null,
      isSlideComplete:
        this.groupsCompleted >= this.groups.length && this.currentRun === null,
      isPreviewing: this.previewing,
    };
  }

  subscribe(listener: (state: PlaybackState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const state = this.getPlaybackState();
    for (const listener of this.listeners) listener(state);
  }

  async startPresentation(slideIndex = 0): Promise<void> {
    if (this.slides.length === 0) return;
    if (this.presenting) return;
    this.presenting = true;
    this.originalStates.clear();
    await this.enterSlide(Math.max(0, Math.min(slideIndex, this.slides.length - 1)));
  }

  /** Cancel all work, restore every touched element, leave presentation mode. */
  endPresentation(): void {
    if (!this.presenting) return;
    this.cancelActiveWork();
    this.restoreAll();
    this.originalStates.clear();
    this.presenting = false;
    this.paused = false;
    this.slideIndex = -1;
    this.prevSlideIndex = -1;
    this.groups = [];
    this.groupsCompleted = 0;
    this.notify();
  }

  async enterSlide(index: number, opts: { playAll?: boolean } = {}): Promise<void> {
    const slide = this.slides[index];
    if (!slide) return;

    this.cancelActiveWork();
    // Leaving the previous slide: put its elements back to their authored look.
    if (this.slideIndex >= 0 && this.slideIndex !== index) {
      this.restoreSlide(this.slides[this.slideIndex]);
    }

    this.prevSlideIndex = this.slideIndex >= 0 && this.slideIndex !== index ? this.slideIndex : this.prevSlideIndex;
    this.slideIndex = index;
    this.groups = buildClickGroups(this.effectiveSteps(slide));
    this.groupsCompleted = 0;

    this.snapshotTargets(slide, index);
    this.restoreSlide(slide);
    this.applyInitialHidden(slide);

    // v0.4.0 "morph" transition: pair elements between the previous slide and
    // this one by STABLE ELEMENT ID (Bento morphKey discipline — no hand-filled
    // ids). Matched elements fly from the previous geometry to their authored
    // spot; unmatched extras fade. Pure visual overlay, never touches the store.
    if (!opts.playAll && slide.transition?.type === "morph" && this.prevSlideIndex >= 0) {
      this.applyMorphEntry(this.slides[this.prevSlideIndex], slide);
    }

    if (opts.playAll) {
      // Entering from the left (backward navigation): land fully played.
      const ctx = this.createRunContext();
      for (const group of this.groups) {
        for (const step of group.steps) {
          for (const action of step.actions) applyActionInstant(ctx, action);
        }
      }
      this.groupsCompleted = this.groups.length;
    } else if (this.groups.length > 0 && this.groups[0].trigger !== "onClick") {
      // Slide-entry auto-run: withPrevious/afterPrevious anchor needs no click.
      void this.playGroup(this.groups[0], 0);
    }
    this.notify();
  }

  /** Restore the current slide to its initial state and re-arm auto groups (replay). */
  async resetSlide(): Promise<void> {
    const slide = this.slides[this.slideIndex];
    if (!slide) return;
    this.cancelActiveWork();
    this.paused = false;
    this.restoreSlide(slide);
    this.applyInitialHidden(slide);
    this.groupsCompleted = 0;
    if (this.groups.length > 0 && this.groups[0].trigger !== "onClick") {
      void this.playGroup(this.groups[0], 0);
    }
    this.notify();
  }

  /**
   * pause: cancel the active run WITHOUT applying end states and WITHOUT
   * restoring — the last painted frame stays on screen (frozen).
   * resume: fast-forward the interrupted group to its end state (instant).
   * Mid-tween resume is a registered v0.4.0 boundary (needs tween offsets).
   */
  pause(): void {
    if (this.currentRun) {
      this.currentRun.cancel();
      this.currentRun = null;
    }
    this.paused = true;
    this.notify();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    // Finish the interrupted group instantly, then continue after it.
    if (this.presenting && this.groupsCompleted < this.groups.length) {
      const ctx = this.createRunContext();
      for (const step of this.groups[this.groupsCompleted].steps) {
        for (const action of step.actions) applyActionInstant(ctx, action);
      }
      this.groupsCompleted += 1;
      // auto-advance chained auto triggers after the fast-forwarded group
      const nextGroup = this.groups[this.groupsCompleted];
      if (nextGroup && nextGroup.trigger !== "onClick") {
        void this.playGroup(nextGroup, this.groupsCompleted);
      }
    }
    this.notify();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** rewind: cancel runs and go back to the slide's initial state. */
  rewind(): void {
    const slide = this.slides[this.slideIndex];
    if (!slide) return;
    this.cancelActiveWork();
    this.paused = false;
    this.restoreSlide(slide);
    this.applyInitialHidden(slide);
    this.groupsCompleted = 0;
    this.notify();
  }

  /**
   * Advance: skip the active run if one is running; otherwise play the next
   * click group; at slide end hand navigation to the host.
   */
  async next(): Promise<void> {
    if (this.previewing) {
      this.cancelActiveWork();
      this.finishPreview();
      return;
    }
    if (!this.presenting) return;
    if (this.paused) {
      this.resume();
      return;
    }

    if (this.currentRun && !this.currentRun.settled) {
      this.currentRun.skip();
      return;
    }

    if (this.groupsCompleted < this.groups.length) {
      await this.playGroup(this.groups[this.groupsCompleted], this.groupsCompleted);
      return;
    }

    if (this.slideIndex < this.slides.length - 1) this.cb.onSlideEnd?.();
    else this.cb.onDeckEnd?.();
  }

  /** Go back one click group (rebuilt instantly), or to the previous slide. */
  previous(): void {
    if (this.previewing) {
      this.cancelActiveWork();
      this.finishPreview();
      return;
    }
    if (!this.presenting) return;
    this.cancelActiveWork();

    if (this.groupsCompleted > 0) {
      this.goToGroup(this.groupsCompleted - 1);
      this.notify();
      return;
    }
    if (this.slideIndex > 0) this.cb.onSlideStart?.();
  }

  /** Rebuild the slide's visual state as it is after `count` completed groups. */
  goToGroup(count: number): void {
    const slide = this.slides[this.slideIndex];
    if (!slide) return;
    this.cancelActiveWork();
    this.restoreSlide(slide);
    this.applyInitialHidden(slide);
    const ctx = this.createRunContext();
    for (let i = 0; i < count && i < this.groups.length; i++) {
      for (const step of this.groups[i].steps) {
        for (const action of step.actions) applyActionInstant(ctx, action);
      }
    }
    this.groupsCompleted = Math.min(count, this.groups.length);
  }

  /**
   * Single-step preview ("播放自"): restore the slide, run one click group with
   * real timing, then fully restore. Never advances playback state and never
   * touches undo. Safe outside presentation mode (port bound to the canvas).
   */
  async previewStep(groupIndex: number): Promise<void> {
    const slide = this.slides[this.slideIndex >= 0 ? this.slideIndex : 0];
    if (!slide) return;
    // Edit-mode preview builds groups from the slide's own steps.
    const groups = this.presenting ? this.groups : buildClickGroups(slide.steps);
    if (groupIndex < 0 || groupIndex >= groups.length) return;
    this.cancelActiveWork();
    this.previewing = true;
    this.notify();
    this.restoreSlide(slide);
    this.applyInitialHidden(slide);
    try {
      const ctx = this.createRunContext();
      this.currentRun = ctx;
      try {
        await this.runGroupSteps(ctx, groups[groupIndex]);
      } finally {
        if (this.currentRun === ctx) this.currentRun = null;
      }
    } finally {
      this.finishPreview();
    }
  }

  /** Cancel an in-flight preview and restore visuals (e.g. document changed). */
  cancelPreview(): void {
    if (!this.previewing) return;
    this.cancelActiveWork();
    this.finishPreview();
  }

  /**
   * Arbitrary seek (v0.4.0): rebuild the slide's visual state as it would
   * look at time `tMs` into click group `groupIndex`. PURE function of
   * (steps, tokens, groupIndex, tMs) — the same call twice paints the same
   * frames (tinyfly/motionary seek discipline: compute from time, never from
   * an accumulated playhead). At t ≥ the group's span the output equals the
   * settled (instant-applied) state, keeping bench3/bench4 consistent.
   *
   * Groups before `groupIndex` are instant-applied (fully played). Nodes
   * inside the group that start after t are NOT painted — entrance targets
   * stay in their initial-hidden state, matching applyInitialHidden. Works
   * in edit mode and during presentation; never advances playback state,
   * never touches undo, never mutates document data.
   */
  seek(groupIndex: number, tMs: number): void {
    const slide = this.slides[Math.max(0, this.slideIndex)];
    if (!slide) return;
    const groups = this.presenting ? this.groups : buildClickGroups(this.effectiveSteps(slide));
    if (groupIndex < 0 || groupIndex >= groups.length) return;
    this.cancelActiveWork();

    this.restoreSlide(slide);
    this.applyInitialHidden(slide);
    const ctx = this.createRunContext();
    this.currentRun = ctx;

    // Groups before the seek target: fully played (instant settled states).
    for (let i = 0; i < groupIndex; i++) {
      for (const step of groups[i].steps) {
        for (const action of step.actions) applyActionInstant(ctx, action);
      }
    }

    // Paint the target group's nodes at their local progress.
    const tokens = slide.motionTokens;
    const nodes = scheduleGroup(groups[groupIndex].steps, tokens);
    for (const node of nodes) {
      if (node.start > tMs) continue; // not yet started → initial state stands
      const localT = node.end > node.start ? (tMs - node.start) / (node.end - node.start) : 1;
      const eased = applyEasing(node, localT);
      const dir = typeof node.action.direction === "string" ? node.action.direction : "";
      for (const id of (node.action.targetShapeIds ?? []) as string[]) {
        if (!slide.elements.has(id) || !this.port.elementExists(id)) continue;
        const st = ctx.slide.elements.get(id);
        if (!st) continue;
        this.port.applyFrames([{ id, frame: leafFrameAt(node.effect, node.action, ctx.slide, eased, st, dir) }]);
      }
    }
    this.notify();
  }

  /**
   * v0.4.0 "morph" slide transition: pair elements by stable id between the
   * previous slide and the entering one; matched pairs tween from the
   * previous geometry (dx/dy/scale delta) to their authored spot. Elements
   * only on the previous slide fade out; only-on-current elements follow the
   * normal entrance rules (initial hidden etc.).
   */
  private applyMorphEntry(prev: AnimSlideData, slide: AnimSlideData): void {
    const durationMs = Math.max(0, typeof slide.transition?.durationMs === "number" ? slide.transition.durationMs : 400);
    if (durationMs === 0) return;
    const ctx = this.createRunContext();
    this.currentRun = ctx;
    const pairs: Array<{ id: string; dx: number; dy: number; scale: number; fadeOut: boolean }> = [];
    for (const [id, cur] of slide.elements) {
      if (!this.port.elementExists(id)) continue;
      const before = prev.elements.get(id);
      if (before && before.w > 0 && cur.w > 0) {
        pairs.push({ id, dx: before.x - cur.x, dy: before.y - cur.y, scale: before.w / cur.w, fadeOut: false });
      } else if (!before) {
        // New on this slide while morphing: brief fade-in from nothing.
        pairs.push({ id, dx: 0, dy: 0, scale: 1, fadeOut: true });
      }
    }
    if (!pairs.length) return;
    const easing = getEasing("ease-in-out");
    const handle = ctx.animator.tween({
      durationMs,
      easing,
      onUpdate: (t) => {
        const updates = pairs.map((p) => ({
          id: p.id,
          frame: p.fadeOut
            ? { ...emptyFrameLocal(), opacity: t } // fade the newcomer in
            : { ...emptyFrameLocal(), dx: p.dx * (1 - t), dy: p.dy * (1 - t), scale: 1 + (p.scale - 1) * (1 - t) },
        }));
        if (updates.length) this.port.applyFrames(updates);
      },
    });
    void ctx.wait(handle).catch(() => {});
  }

  // ------------------------------------------------------------------ private

  private finishPreview(): void {
    const slide = this.slides[Math.max(0, this.slideIndex)];
    if (slide) {
      this.restoreSlide(slide);
      // In edit mode the authored look is "everything visible": undo the
      // initial-hidden overlay too when not presenting.
      if (!this.presenting) {
        const ids = [...collectSlideTargets(slide)].filter((id) => this.port.elementExists(id));
        if (ids.length) this.port.restoreVisual(ids);
      }
    }
    this.previewing = false;
    this.notify();
  }

  private createRunContext(): RunContext {
    const slide = this.slides[this.slideIndex >= 0 ? this.slideIndex : 0];
    return new RunContext(this.port, this.animator, slide as AnimSlideData, (slide as AnimSlideData).motionTokens);
  }

  /**
   * Steps that survive their pure-data `when` condition (v0.4.0). Skipping
   * happens BEFORE click-group partitioning, so a skipped step never
   * consumes a click. Deterministic: evaluation depends only on
   * {facts, seed, node path}, never on call order.
   */
  private effectiveSteps(slide: AnimSlideData): AnimSlideData["steps"] {
    const facts = slide.motionFacts ?? {};
    const seed = slide.motionSeed ?? 1;
    const env = { facts, seed, key: "" };
    const check = (when: unknown, key: string): boolean => {
      if (when === undefined) return true;
      try {
        return evaluateCond(when as CondExpr, { ...env, key });
      } catch {
        return true; // malformed conditions are rejected by validate; play safe
      }
    };
    const out: AnimSlideData["steps"] = [];
    slide.steps.forEach((st, i) => {
      if (check(st.when, `slides[..].steps[${st.id ?? i}]`)) out.push(st);
    });
    return out;
  }

  private cancelActiveWork(): void {
    if (this.currentRun) {
      this.currentRun.cancel();
      this.currentRun = null;
    }
  }

  private snapshotTargets(slide: AnimSlideData, index: number): void {
    for (const id of collectSlideTargets(slide)) {
      if (this.originalStates.has(id)) continue;
      const state = this.port.getElementState(id);
      if (state) this.originalStates.set(id, { slideIndex: index, state });
    }
  }

  private restoreSlide(slide: AnimSlideData): void {
    const ids = [...collectSlideTargets(slide)].filter((id) => this.port.elementExists(id));
    if (ids.length) this.port.restoreVisual(ids);
  }

  private restoreAll(): void {
    const ids = [...this.originalStates.keys()].filter((id) => this.port.elementExists(id));
    if (ids.length) this.port.restoreVisual(ids);
  }

  /** Elements whose first referencing action is an entrance effect start hidden. */
  private applyInitialHidden(slide: AnimSlideData): void {
    const hidden: string[] = [];
    const seen = new Set<string>();
    const visit = (action: PpjsAction): void => {
      const ids = (action.targetShapeIds ?? []) as string[];
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (!slide.elements.has(id) || seen.has(id)) continue;
          seen.add(id);
          const spec = getEffect(action.effect);
          if (spec?.presetClass === "entr") hidden.push(id);
        }
      }
      if (action.type === "parallel" || action.type === "sequence") {
        for (const child of action.actions) visit(child);
      }
    };
    for (const step of this.effectiveSteps(slide)) for (const action of step.actions) visit(action);
    const paint = hidden
      .filter((id) => this.port.elementExists(id))
      .map((id) => ({ id, frame: { dx: 0, dy: 0, scale: 1, rotateDelta: 0, opacity: 0, hidden: true, clip: null } }));
    if (paint.length) this.port.applyFrames(paint);
  }

  private async playGroup(group: ClickGroup, index: number): Promise<void> {
    const ctx = this.createRunContext();
    this.currentRun = ctx;
    try {
      await this.runGroupSteps(ctx, group);
    } finally {
      if (this.currentRun === ctx) this.currentRun = null;
    }
    if (!ctx.cancelled) {
      this.groupsCompleted = Math.max(this.groupsCompleted, index + 1);
      this.notify();
    }
    this.notify();
  }

  /** Run all steps of one click group with withPrevious/afterPrevious timing. */
  private async runGroupSteps(ctx: RunContext, group: ClickGroup): Promise<void> {
    const runs: Array<Promise<void>> = [];
    let prevStart = 0;
    let prevEnd = 0;
    for (const step of group.steps) {
      const start = step.trigger.type === "withPrevious" ? prevStart : prevEnd;
      const dur = stepDurationMs(step);
      prevStart = start;
      prevEnd = start + dur;
      runs.push(
        (async () => {
          if (start > 0) {
            await ctx.wait(ctx.animator.delay(start));
            if (ctx.cancelled) return;
          }
          if (ctx.skipped) {
            for (const action of step.actions) applyActionInstant(ctx, action);
            return;
          }
          await Promise.all(step.actions.map((action) => runAction(ctx, action)));
        })(),
      );
    }
    await Promise.all(runs);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Local empty-frame helper (keeps the engine free of extra imports). */
function emptyFrameLocal(): import("./port").AnimFrame {
  return { dx: 0, dy: 0, scale: 1, rotateDelta: 0, opacity: -1, hidden: false, clip: null };
}

/** Clamp + apply the node's easing for seek (mirrors runTween). */
function applyEasing(node: SchedNode, localT: number): number {
  const easing = getEasing(typeof node.action.easing === "string" ? node.action.easing : undefined);
  const t = Math.max(0, Math.min(1, localT));
  return easing(t);
}

/** Partition steps into click groups (see module doc). */
export function buildClickGroups(steps: AnimSlideData["steps"]): ClickGroup[] {
  const sorted = [...(steps ?? [])].sort((a, b) => a.order - b.order);
  const groups: ClickGroup[] = [];
  for (const step of sorted) {
    const trigger = step.trigger?.type ?? "onClick";
    if (groups.length === 0 || trigger === "onClick") {
      groups.push({ trigger, steps: [step] });
    } else {
      groups[groups.length - 1].steps.push(step);
      // The group's anchor trigger stays the first step's trigger.
    }
  }
  return groups;
}

/** Effective duration of a step: max over actions of (delayMs + durationMs). */
export function stepDurationMs(step: AnimSlideData["steps"][number], tokens?: MotionTokens): number {
  return Math.max(0, ...step.actions.map((a) => actionDurationMs(a, tokens)), 0);
}

export function actionDurationMs(action: PpjsAction, tokens?: MotionTokens): number {
  const delay = resolveTiming(action.delayMs, tokens, 0);
  if (action.type === "wait") return delay + resolveTiming(action.durationMs, tokens, 0);
  if (action.type === "parallel") return delay + Math.max(0, ...action.actions.map((a) => actionDurationMs(a, tokens)), 0);
  if (action.type === "sequence") return delay + action.actions.reduce((s, a) => s + actionDurationMs(a, tokens), 0);
  // Leaf effects: durationMs (token refs resolved) or the effect's default.
  const spec = getEffect(action.effect);
  const dur = resolveTiming(action.durationMs, tokens, spec?.defaultDurationMs ?? 500);
  return delay + dur;
}

function collectSlideTargets(slide: AnimSlideData): string[] {
  const ids = new Set<string>();
  const visit = (action: PpjsAction): void => {
    if (Array.isArray(action.targetShapeIds)) {
      for (const id of action.targetShapeIds) {
        if (typeof id === "string" && slide.elements.has(id)) ids.add(id);
      }
    }
    if (action.type === "parallel" || action.type === "sequence") {
      for (const child of action.actions) visit(child);
    }
  };
  for (const step of slide.steps) for (const action of step.actions) visit(action);
  return [...ids];
}

