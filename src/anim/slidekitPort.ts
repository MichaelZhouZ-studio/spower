/**
 * SlideKit surface port (v0.3.0 Step 1).
 *
 * Adapts {@link AnimPort} to rendered SlideKit surfaces: every `[data-element-id]`
 * node under `root` (editor canvas, presentation overlay — chosen by the host).
 *
 * Writes are VISUAL ONLY: inline `transform` / `opacity` / `visibility` /
 * `clip-path` overrides, snapshotted per node on first touch and fully restored
 * by `restoreVisual`. Document data is never mutated during playback, so:
 * - playback bypasses the undo history structurally (SlideKit 0.2.0 records
 *   every store commit — no bypass API exists);
 * - the settled-frame export/measure/print path is untouched by construction.
 *
 * The composed transform always includes the MODEL rotation
 * (translate → rotate(model + delta) → scale), mirroring Bento's
 * per-element transform registry.
 */

import type { AnimElementState, AnimFrame, AnimPort } from "./port";

interface NodeSnapshot {
  transform: string | null;
  opacity: string | null;
  visibility: string | null;
  clipPath: string | null;
}

const snapshots = new WeakMap<HTMLElement, NodeSnapshot>();

function captureNode(node: HTMLElement): void {
  if (snapshots.has(node)) return;
  const cs = node.style;
  snapshots.set(node, {
    transform: cs.transform || null,
    opacity: cs.opacity || null,
    visibility: cs.visibility || null,
    clipPath: cs.clipPath || null,
  });
}

function restoreNode(node: HTMLElement): void {
  const snap = snapshots.get(node);
  if (!snap) return;
  node.style.transform = snap.transform ?? "";
  node.style.opacity = snap.opacity ?? "";
  node.style.visibility = snap.visibility ?? "";
  node.style.clipPath = snap.clipPath ?? "";
  if (!snap.transform) node.style.removeProperty("transform");
  if (!snap.opacity) node.style.removeProperty("opacity");
  if (!snap.visibility) node.style.removeProperty("visibility");
  if (!snap.clipPath) node.style.removeProperty("clip-path");
  snapshots.delete(node);
}

function cssEscapeId(id: string): string {
  if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(id);
  return id.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}

export class SlidekitPort implements AnimPort {
  /**
   * @param getRoot  container whose subtree holds `[data-element-id]` nodes
   * @param getStates model states for the CURRENT slide (id → state)
   * @param translateId optional ppjs-id → DOM-id translation (deck ids may
   *                    differ from .ppjs ids only for collision-renamed
   *                    elements; identity in the normal case)
   */
  constructor(
    private getRoot: () => HTMLElement | null,
    private getStates: () => Map<string, AnimElementState>,
    private translateId: (id: string) => string = (id) => id,
  ) {}

  elementExists(id: string): boolean {
    const root = this.getRoot();
    return !!root && root.querySelector(`[data-element-id="${cssEscapeId(this.translateId(id))}"]`) !== null;
  }

  getElementState(id: string): AnimElementState | undefined {
    return this.getStates().get(id);
  }

  applyFrames(frames: Array<{ id: string; frame: AnimFrame }>): void {
    const root = this.getRoot();
    if (!root) return;
    const states = this.getStates();
    for (const { id, frame } of frames) {
      const st = states.get(id);
      if (!st) continue;
      const domId = this.translateId(id);
      for (const node of Array.from(root.querySelectorAll<HTMLElement>(`[data-element-id="${cssEscapeId(domId)}"]`))) {
        captureNode(node);
        const rot = st.rotation + frame.rotateDelta;
        node.style.transform = `translate(${frame.dx}px, ${frame.dy}px) rotate(${rot}deg) scale(${frame.scale})`;
        node.style.opacity = String(frame.opacity >= 0 ? frame.opacity : st.opacity);
        node.style.visibility = frame.hidden ? "hidden" : "visible";
        if (frame.clip) node.style.clipPath = frame.clip;
        else {
          const snap = snapshots.get(node);
          node.style.clipPath = snap?.clipPath ?? "";
          if (!snap?.clipPath) node.style.removeProperty("clip-path");
        }
      }
    }
  }

  restoreVisual(ids: string[]): void {
    const root = this.getRoot();
    if (!root) return;
    for (const id of ids) {
      const domId = this.translateId(id);
      for (const node of Array.from(root.querySelectorAll<HTMLElement>(`[data-element-id="${cssEscapeId(domId)}"]`))) {
        restoreNode(node);
      }
    }
  }
}
