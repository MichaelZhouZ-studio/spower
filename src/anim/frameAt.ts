/**
 * Pure frame evaluation for leaf effects (v0.4.0 Step 3) — the seek path.
 *
 * `leafFrameAt` answers "what does this element look like at local time t of
 * this action" without running any tween: the same (effect, action, slide, t,
 * model state) always yields the same frame, byte-for-byte. It shares the
 * effect semantics of actionRunner's animated branch (start frame at t=0, end
 * frame at t=1 identical to applyActionInstant's settled state), so seek(t =
 * end) lands exactly on the settled frame and playback stays the single
 * source of truth for how an effect looks.
 *
 * Extracted from the per-effect closures of runAction (v0.3.0); the runner
 * could delegate here too, but the runner keeps its run/cancel semantics and
 * this module stays pure — the duplication is guarded by the seek-vs-instant
 * alignment tests.
 */

import type { PpjsAction } from "../model";
import { emptyFrame, type AnimFrame, type AnimSlideData, type AnimElementState } from "./port";

export function offSlideOffsetPure(slide: AnimSlideData, st: AnimElementState, dir: string): { dx: number; dy: number } {
  switch (dir) {
    case "left": return { dx: -(st.x + st.w), dy: 0 };
    case "right": return { dx: slide.width - st.x, dy: 0 };
    case "top": return { dx: 0, dy: -(st.y + st.h) };
    case "bottom": return { dx: 0, dy: slide.height - st.y };
    default: return { dx: 0, dy: 0 };
  }
}

function pathPointsPure(action: PpjsAction): Array<{ x: number; y: number }> {
  const raw = (action as { path?: unknown }).path;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is { x: unknown; y: unknown } => !!p && typeof p === "object")
    .map((p) => ({ x: typeof p.x === "number" ? p.x : 0, y: typeof p.y === "number" ? p.y : 0 }))
    .slice(0, 64);
}

function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

function wipeInset(dir: string, t: number): string {
  const k = (100 * (1 - t)).toFixed(2);
  switch (dir) {
    case "top": return `inset(0% 0% ${k}% 0%)`;
    case "bottom": return `inset(${k}% 0% 0% 0%)`;
    case "left": return `inset(0% ${k}% 0% 0%)`;
    case "right": return `inset(0% 0% 0% ${k}%)`;
    default: return `inset(${k}% 0% 0% 0%)`;
  }
}

/**
 * Frame for one element at local progress t (already eased by the caller —
 * seek applies the action's easing BEFORE calling this, mirroring runTween).
 */
export function leafFrameAt(effect: string, action: PpjsAction, slide: AnimSlideData, tRaw: number, st: AnimElementState, dir: string): AnimFrame {
  const t = clamp01(tRaw);
  const frame: AnimFrame = emptyFrame();
  switch (effect) {
    case "appear":
      frame.hidden = false;
      frame.opacity = st.opacity;
      return frame;
    case "disappear":
      frame.hidden = true;
      frame.opacity = 0;
      return frame;
    case "fade":
      frame.hidden = false;
      frame.opacity = st.opacity * t;
      return frame;
    case "zoomIn":
      frame.hidden = false;
      frame.opacity = st.opacity * t;
      frame.scale = Math.max(0.001, t);
      return frame;
    case "floatIn": {
      const rise = slide.height * 0.08;
      frame.hidden = false;
      frame.opacity = st.opacity * t;
      frame.dy = rise * (1 - t);
      return frame;
    }
    case "flyIn": {
      const off = offSlideOffsetPure(slide, st, dir);
      frame.hidden = false;
      frame.dx = off.dx * (1 - t);
      frame.dy = off.dy * (1 - t);
      if (t <= 0) frame.opacity = 0;
      else frame.opacity = -1; // keep model opacity once visible
      return frame;
    }
    case "flyOut": {
      const off = offSlideOffsetPure(slide, st, dir);
      frame.dx = off.dx * t;
      frame.dy = off.dy * t;
      frame.opacity = st.opacity * (1 - t);
      if (t >= 1) {
        frame.hidden = true;
        frame.opacity = 0;
      }
      return frame;
    }
    case "wipe":
      frame.hidden = false;
      frame.clip = wipeInset(dir, t);
      return frame;
    case "rawMove": {
      const dx = typeof (action as { dx?: unknown }).dx === "number" ? (action as { dx: number }).dx : 0;
      const dy = typeof (action as { dy?: unknown }).dy === "number" ? (action as { dy: number }).dy : 0;
      frame.dx = dx * t;
      frame.dy = dy * t;
      return frame;
    }
    case "pulse":
      frame.scale = t >= 1 ? 1 : 1 + 0.12 * Math.sin(Math.PI * t);
      return frame;
    case "spin":
      frame.rotateDelta = 360 * t;
      return frame;
    case "fadeOut":
      frame.opacity = st.opacity * (1 - t);
      if (t >= 1) {
        frame.hidden = true;
        frame.opacity = 0;
      }
      return frame;
    case "motionPath": {
      const pts = pathPointsPure(action);
      if (pts.length < 2) return frame;
      const slideW = slide.width;
      const slideH = slide.height;
      let total = 0;
      const lens: number[] = [];
      for (let i = 1; i < pts.length; i++) {
        total += Math.hypot((pts[i].x - pts[i - 1].x) * slideW, (pts[i].y - pts[i - 1].y) * slideH);
        lens.push(total);
      }
      if (total <= 0) return frame;
      const target = total * t;
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const segDx = (pts[i].x - pts[i - 1].x) * slideW;
        const segDy = (pts[i].y - pts[i - 1].y) * slideH;
        const seg = Math.hypot(segDx, segDy);
        if (acc + seg >= target || i === pts.length - 1) {
          const f = seg > 0 ? Math.min(1, (target - acc) / seg) : 1;
          frame.dx = (pts[i - 1].x - pts[0].x) * slideW + segDx * f;
          frame.dy = (pts[i - 1].y - pts[0].y) * slideH + segDy * f;
          return frame;
        }
        acc += seg;
      }
      return frame;
    }
    default:
      return frame;
  }
}
