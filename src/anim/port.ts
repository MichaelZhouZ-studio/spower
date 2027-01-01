/**
 * The animation engine's view of a rendering surface (v0.3.0 Step 1).
 *
 * Layered after TLDraw-Present's `editorPort.ts` (MIT): the engine is pure TS
 * and talks only through this port; adapters implement it per surface.
 *
 * SPower-specific decision (documented in docs/reports/v0.3.0.md): SlideKit
 * 0.2.0 records EVERY store mutation in its undo history (`store.commit()` in
 * vendor src/store.js) and exposes no bypass, so the slidekit adapter writes
 * VISUAL state only — inline transform/opacity/visibility/clip-path on the
 * `[data-element-id]` nodes. The document data is never mutated during
 * playback, which structurally bypasses the undo history and keeps the
 * settled-frame export/measure/print path untouched.
 */

import type { MotionTokens, PpjsAction } from "../model";

/** Model state of one element, as authored in the document (never mutated). */
export interface AnimElementState {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees, model value
  opacity: number; // 0..1, model value
}

/**
 * A visual frame the engine asks the port to paint for one element.
 * All deltas are RELATIVE to the model state; the port composes
 * `translate(dx,dy) rotate(rotation + rotateDelta) scale(scale)` etc.
 */
export interface AnimFrame {
  dx: number;
  dy: number;
  scale: number;
  rotateDelta: number;
  /** Absolute opacity to paint (already composed with model opacity by the engine). */
  opacity: number;
  hidden: boolean;
  /** clip-path value or null to clear. */
  clip: string | null;
}

export function emptyFrame(): AnimFrame {
  return { dx: 0, dy: 0, scale: 1, rotateDelta: 0, opacity: -1, hidden: false, clip: null };
}

export interface AnimPort {
  /** Element exists on the currently rendered surface. */
  elementExists(id: string): boolean;
  /** Model state from the document (runtime read, not editor-time). */
  getElementState(id: string): AnimElementState | undefined;
  /** Paint composed visual frames for the given elements. */
  applyFrames(frames: Array<{ id: string; frame: AnimFrame }>): void;
  /** Reset visual overrides for the given ids back to the model appearance. */
  restoreVisual(ids: string[]): void;
}

/** Slide as seen by the engine: ppjs steps + element states + slide size. */
export interface AnimSlideData {
  id: string;
  width: number;
  height: number;
  steps: Array<{ id: string; order: number; trigger: { type: string }; actions: PpjsAction[]; when?: unknown }>;
  elements: Map<string, AnimElementState>;
  /** Deck-level motion tokens (token refs in timing fields resolve here). */
  motionTokens?: MotionTokens;
  /** Deck-level facts consumed by `when` conditions (v0.4.0). */
  motionFacts?: Record<string, boolean | number | string>;
  /** Seed for seeded condition evaluation (default 1). */
  motionSeed?: number;
  /** Slide transition (v0.4.0 adds "morph": derived from stable element ids). */
  transition?: { type: string; durationMs?: number; [key: string]: unknown };
}
