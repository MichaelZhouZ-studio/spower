/**
 * Action runner (v0.3.0 Step 1) — layered after TLDraw-Present
 * `src/presentation/actionRunner.ts` (MIT).
 *
 * One RunContext represents a single run (one click group of steps). It tracks
 * every active handle; `skip()` finishes all handles immediately and makes
 * remaining actions apply their end state synchronously; `cancel()` (slide
 * exit / backward navigation) stops handles without end states — the engine
 * restores from snapshots afterwards.
 *
 * Design rules (from tldraw Present):
 * - start values are captured at RUNTIME (not edit time);
 * - every leaf action has runAction (animated) and applyActionInstant
 *   (fast-forward / back-navigation) branches producing identical end states;
 * - `onUpdate(1)` lands exactly on the final frame.
 *
 * SPower timing semantics (PowerPoint parity): within one step, actions run
 * CONCURRENTLY, each delayed by its own `delayMs` (relative to step start);
 * total occupancy of an action = delayMs + durationMs.
 */

import { Animator, type AnimationHandle } from "./tween";
import { getEasing } from "./easings";
import { getEffect } from "./effects";
import { resolveTiming } from "./conditions";
import type { MotionTokens, PpjsAction } from "../model";
import { emptyFrame, type AnimFrame, type AnimPort, type AnimSlideData, type AnimElementState } from "./port";

export class RunContext {
  skipped = false;
  cancelled = false;
  readonly handles = new Set<AnimationHandle>();

  constructor(
    readonly port: AnimPort,
    readonly animator: Animator,
    readonly slide: AnimSlideData,
    /** Deck motion tokens; timing token refs resolve against these (v0.4.0). */
    readonly tokens?: MotionTokens,
  ) {}

  get settled(): boolean {
    return this.cancelled || (this.skipped && this.handles.size === 0);
  }

  skip(): void {
    this.skipped = true;
    for (const handle of [...this.handles]) handle.finish();
  }

  cancel(): void {
    this.cancelled = true;
    for (const handle of [...this.handles]) handle.cancel();
  }

  async wait(handle: AnimationHandle): Promise<void> {
    this.handles.add(handle);
    try {
      await handle.done;
    } finally {
      this.handles.delete(handle);
    }
  }
}

function existingTargets(ctx: RunContext, ids: string[] | undefined): string[] {
  return (ids ?? []).filter((id) => ctx.slide.elements.has(id) && ctx.port.elementExists(id));
}

function modelState(ctx: RunContext, id: string): AnimElementState | undefined {
  return ctx.slide.elements.get(id);
}

function modelOpacity(ctx: RunContext, id: string): number {
  return modelState(ctx, id)?.opacity ?? 1;
}

/** Paint one tweened frame set through the port. */
function paint(ctx: RunContext, updates: Array<{ id: string; frame: AnimFrame }>): void {
  if (updates.length) ctx.port.applyFrames(updates);
}

function applyFrame(ctx: RunContext, id: string, patch: Partial<AnimFrame>): void {
  ctx.port.applyFrames([{ id, frame: { ...emptyFrame(), ...patch } }]);
}

// ---------------------------------------------------------------------------
// Leaf effect runners
// ---------------------------------------------------------------------------

function offSlideOffset(slide: AnimSlideData, st: AnimElementState, dir: string): { dx: number; dy: number } {
  switch (dir) {
    case "left": return { dx: -(st.x + st.w), dy: 0 };
    case "right": return { dx: slide.width - st.x, dy: 0 };
    case "top": return { dx: 0, dy: -(st.y + st.h) };
    case "bottom": return { dx: 0, dy: slide.height - st.y };
    default: return { dx: 0, dy: 0 };
  }
}

function pathPoints(action: PpjsAction): Array<{ x: number; y: number }> {
  const raw = (action as { path?: unknown }).path;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is { x: unknown; y: unknown } => !!p && typeof p === "object")
    .map((p) => ({ x: typeof p.x === "number" ? p.x : 0, y: typeof p.y === "number" ? p.y : 0 }))
    .slice(0, 64);
}

async function runTween(
  ctx: RunContext,
  targets: string[],
  durationMs: number,
  easingName: string | undefined,
  frameAt: (t: number, st: AnimElementState, id: string) => Partial<AnimFrame>,
): Promise<void> {
  const easing = getEasing(easingName);
  await ctx.wait(
    ctx.animator.tween({
      durationMs,
      easing,
      onUpdate: (t) => {
        const updates = targets.flatMap((id) => {
          const st = modelState(ctx, id);
          return st ? [{ id, frame: { ...emptyFrame(), ...frameAt(t, st, id) } }] : [];
        });
        paint(ctx, updates);
      },
    }),
  );
}

/** Run one action (animated). Respects ctx.skipped/cancelled. */
export async function runAction(ctx: RunContext, action: PpjsAction): Promise<void> {
  if (ctx.cancelled) return;
  if (ctx.skipped) {
    applyActionInstant(ctx, action);
    return;
  }

  if (action.type === "sequence") {
    for (const child of action.actions) {
      if (ctx.cancelled) return;
      await runAction(ctx, child);
    }
    return;
  }
  if (action.type === "parallel") {
    await Promise.all(action.actions.map((child) => runAction(ctx, child)));
    return;
  }
  if (action.type === "wait") {
    const d = resolveTiming(action.durationMs, ctx.tokens, 0);
    if (d > 0) await ctx.wait(ctx.animator.delay(d));
    return;
  }

  const spec = getEffect(action.effect);
  const targets = existingTargets(ctx, action.targetShapeIds);
  if (!targets.length) return;

  const delayMs = resolveTiming(action.delayMs, ctx.tokens, 0);
  const durationMs = resolveTiming(action.durationMs, ctx.tokens, spec?.defaultDurationMs ?? 500);
  const dir = typeof action.direction === "string" ? action.direction : "";
  const slide = ctx.slide;

  // PowerPoint timing: delay first, then the effect body.
  if (delayMs > 0) {
    await ctx.wait(ctx.animator.delay(delayMs));
    if (ctx.cancelled) return;
    if (ctx.skipped) {
      applyActionInstant(ctx, action);
      return;
    }
  }

  // Absent effect keeps the v0.1.0 primitive semantics (validated upstream):
  // fadeIn→fade, fadeOut→fadeOut, move→raw dx/dy translate.
  const effect = spec?.effect ?? (action.type === "fadeIn" ? "fade" : action.type === "fadeOut" ? "fadeOut" : action.type === "move" ? "rawMove" : "");
  switch (effect) {
    case "appear":
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: modelOpacity(ctx, id) });
      return;
    case "disappear":
      for (const id of targets) applyFrame(ctx, id, { hidden: true });
      return;

    case "fade": {
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: 0 });
      await runTween(ctx, targets, durationMs, action.easing, (t, st) => ({ opacity: st.opacity * t }));
      return;
    }
    case "zoomIn": {
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: 0, scale: 0.001 });
      await runTween(ctx, targets, durationMs, action.easing, (t, st) => ({ opacity: st.opacity * t, scale: Math.max(0.001, t) }));
      return;
    }
    case "floatIn": {
      const rise = slide.height * 0.08;
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: 0, dy: rise });
      await runTween(ctx, targets, durationMs, action.easing, (t, st) => ({ opacity: st.opacity * t, dy: rise * (1 - t) }));
      return;
    }
    case "flyIn": {
      const starts = new Map(targets.map((id) => {
        const st = modelState(ctx, id);
        return [id, st ? offSlideOffset(slide, st, dir) : { dx: 0, dy: 0 }] as const;
      }));
      for (const [id, off] of starts) applyFrame(ctx, id, { hidden: false, dx: off.dx, dy: off.dy });
      await runTween(ctx, targets, durationMs, action.easing, (t, _st, id) => {
        const off = starts.get(id) ?? { dx: 0, dy: 0 };
        return { dx: off.dx * (1 - t), dy: off.dy * (1 - t) };
      });
      return;
    }
    case "flyOut": {
      const ends = new Map(targets.map((id) => {
        const st = modelState(ctx, id);
        return [id, st ? offSlideOffset(slide, st, dir) : { dx: 0, dy: 0 }] as const;
      }));
      await runTween(ctx, targets, durationMs, action.easing, (t, _st, id) => {
        const off = ends.get(id) ?? { dx: 0, dy: 0 };
        return { dx: off.dx * t, dy: off.dy * t, opacity: 1 - t };
      });
      if (!ctx.cancelled) for (const id of targets) applyFrame(ctx, id, { hidden: true });
      return;
    }
    case "wipe": {
      const wipeInset = (t: number): string => {
        // Reveal sweeps FROM the given edge.
        switch (dir) {
          case "top": return `inset(0% 0% ${(100 * (1 - t)).toFixed(2)}% 0%)`;
          case "bottom": return `inset(${(100 * (1 - t)).toFixed(2)}% 0% 0% 0%)`;
          case "left": return `inset(0% ${(100 * (1 - t)).toFixed(2)}% 0% 0%)`;
          case "right": return `inset(0% 0% 0% ${(100 * (1 - t)).toFixed(2)}%)`;
          default: return `inset(${(100 * (1 - t)).toFixed(2)}% 0% 0% 0%)`;
        }
      };
      for (const id of targets) applyFrame(ctx, id, { hidden: false, clip: wipeInset(0) });
      await runTween(ctx, targets, durationMs, action.easing, (t) => ({ clip: wipeInset(t) }));
      return;
    }
    case "rawMove": {
      // v0.1.0 primitive: translate by (dx, dy) in canvas units.
      const dx = typeof (action as { dx?: unknown }).dx === "number" ? (action as { dx: number }).dx : 0;
      const dy = typeof (action as { dy?: unknown }).dy === "number" ? (action as { dy: number }).dy : 0;
      await runTween(ctx, targets, durationMs, action.easing, (t) => ({ dx: dx * t, dy: dy * t }));
      return;
    }
    case "pulse": {
      await runTween(ctx, targets, durationMs, action.easing, (t) => ({ scale: t >= 1 ? 1 : 1 + 0.12 * Math.sin(Math.PI * t) }));
      return;
    }
    case "spin": {
      await runTween(ctx, targets, durationMs, action.easing, (t) => ({ rotateDelta: 360 * t }));
      return;
    }
    case "fadeOut": {
      await runTween(ctx, targets, durationMs, action.easing, (t, st) => ({ opacity: st.opacity * (1 - t) }));
      if (!ctx.cancelled) for (const id of targets) applyFrame(ctx, id, { hidden: true });
      return;
    }
    case "motionPath": {
      const pts = pathPoints(action);
      if (pts.length < 2) return; // invalid path data is rejected by validate
      // Cumulative polyline lengths; tween along the polyline by eased fraction.
      const segLen: number[] = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const segDx = (pts[i].x - pts[i - 1].x) * slide.width;
        const segDy = (pts[i].y - pts[i - 1].y) * slide.height;
        total += Math.hypot(segDx, segDy);
        segLen.push(total);
      }
      const interp = (t: number): { dx: number; dy: number } => {
        if (total <= 0) return { dx: 0, dy: 0 };
        const target = total * t;
        let acc = 0;
        for (let i = 1; i < pts.length; i++) {
          const segDx = (pts[i].x - pts[i - 1].x) * slide.width;
          const segDy = (pts[i].y - pts[i - 1].y) * slide.height;
          const seg = Math.hypot(segDx, segDy);
          if (acc + seg >= target || i === pts.length - 1) {
            const f = seg > 0 ? Math.min(1, (target - acc) / seg) : 1;
            return {
              dx: (pts[i - 1].x - pts[0].x) * slide.width + segDx * f,
              dy: (pts[i - 1].y - pts[0].y) * slide.height + segDy * f,
            };
          }
          acc += seg;
        }
        return { dx: 0, dy: 0 };
      };
      void segLen;
      await runTween(ctx, targets, durationMs, action.easing, (t) => interp(t));
      return;
    }
    default: {
      // Unknown effect must never reach here (validate rejects); safe no-op.
      return;
    }
  }
}

/** Apply an action's end state synchronously (skip / fast-forward / back-nav). */
export function applyActionInstant(ctx: RunContext, action: PpjsAction): void {
  if (action.type === "sequence" || action.type === "parallel") {
    for (const child of action.actions) applyActionInstant(ctx, child);
    return;
  }
  if (action.type === "wait") return;

  const spec = getEffect(action.effect);
  const targets = existingTargets(ctx, action.targetShapeIds);
  const dir = typeof action.direction === "string" ? action.direction : "";
  const slide = ctx.slide;
  const resolved =
    spec?.effect ??
    (action.type === "fadeIn" ? "fade" : action.type === "fadeOut" ? "fadeOut" : action.type === "move" ? "rawMove" : "");

  switch (resolved) {
    case "rawMove": {
      const dx = typeof (action as { dx?: unknown }).dx === "number" ? (action as { dx: number }).dx : 0;
      const dy = typeof (action as { dy?: unknown }).dy === "number" ? (action as { dy: number }).dy : 0;
      for (const id of targets) applyFrame(ctx, id, { dx, dy });
      return;
    }
    case "appear":
    case "fade":
    case "zoomIn":
    case "floatIn":
    case "wipe":
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: modelOpacity(ctx, id), clip: null });
      return;
    case "flyIn":
      for (const id of targets) applyFrame(ctx, id, { hidden: false, opacity: modelOpacity(ctx, id), dx: 0, dy: 0 });
      return;
    case "disappear":
      for (const id of targets) applyFrame(ctx, id, { hidden: true });
      return;
    case "fadeOut":
      for (const id of targets) applyFrame(ctx, id, { hidden: true, opacity: 0 });
      return;
    case "flyOut":
      for (const id of targets) {
        const st = modelState(ctx, id);
        if (!st) continue;
        const off = offSlideOffset(slide, st, dir);
        applyFrame(ctx, id, { hidden: true, dx: off.dx, dy: off.dy, opacity: 0 });
      }
      return;
    case "pulse":
      for (const id of targets) applyFrame(ctx, id, { scale: 1 });
      return;
    case "spin":
      for (const id of targets) applyFrame(ctx, id, { rotateDelta: 360 });
      return;
    case "motionPath": {
      const pts = pathPoints(action);
      const last = pts[pts.length - 1] ?? { x: 0, y: 0 };
      const first = pts[0] ?? { x: 0, y: 0 };
      for (const id of targets) {
        applyFrame(ctx, id, {
          dx: (last.x - first.x) * slide.width,
          dy: (last.y - first.y) * slide.height,
        });
      }
      return;
    }
    default:
      return;
  }
}
