/**
 * Present controller (v0.3.0 Step 4) — layers the animation engine on top of
 * SlideKit's presentation mode.
 *
 * Constraints discovered in SlideKit 0.2.0 sources (vendor src/editor.js):
 * - `present()` renders a STATIC slide per navigation (`renderPresentation`
 *   rebuilds the frame DOM every step); no step hooks;
 * - keyboard handling is a capture listener on editor root
 *   (`this.root.addEventListener('keydown', ..., { capture: true })`) → any
 *   listener deeper in the tree fires later, so interception happens at
 *   DOCUMENT capture level (fires before root's capture);
 * - slide navigation is `presentationStep(±1)`, unreachable through the
 *   facade → the controller drives navigation by invoking the official
 *   control buttons ("上一页" / "下一页") in the overlay.
 *
 * First-frame discipline (v0.2.0 legacy issue, closed here): surfaces are
 * injected SYNCHRONOUSLY right after each render of the presentation frame
 * (MutationObserver) — the first painted frame already contains extended
 * surfaces, and initial-hidden overlays are applied by the engine before the
 * first click, so playback never depends on the `change`-event fallback.
 *
 * All mutations bypass undo: the port writes visual-only inline styles.
 */

import { PresentationEngine, type PlaybackState } from "../anim/engine";
import type { AnimElementState, AnimPort, AnimSlideData } from "../anim/port";
import type { PpjsDoc, Slide } from "../model";
import { effectiveElements } from "../features";
import { syncSurfaces, type SurfaceHooks } from "./surfaces";

export type EditorLike = {
  element: HTMLElement;
  present: () => Promise<void> | void;
  exitPresent: () => void;
  [key: string]: unknown;
};

export interface PresentDeps {
  hooks: SurfaceHooks;
  /** Slide index to start from (the currently edited slide). */
  startIndex: number;
  onState?: (s: PlaybackState) => void;
  /** Slide transition per slide id (from the doc): type/durationMs. */
  transitions: Record<string, { type?: string; durationMs?: number; easing?: string } | undefined>;
  /** v0.7.0 playback: loop + default auto-advance. */
  playback?: { loop?: boolean; autoAdvanceMs?: number };
}

export class PresentController {
  private engine: PresentationEngine;
  private doc: PpjsDoc | null = null;
  private slideData: AnimSlideData[] = [];
  private slidePos = 0;
  private active = false;
  private overlay: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private cleanupFns: Array<() => void> = [];
  private hooks: SurfaceHooks = {};
  private transitions: Record<string, { type?: string; durationMs?: number; easing?: string } | undefined> = {};
  private playback: { loop?: boolean; autoAdvanceMs?: number } = {};
  private order: number[] = [];
  private autoTimer: number | undefined;

  /** Injected by the host: paints visual frames (root switches to overlay). */
  constructor(
    port: AnimPort,
    engine: PresentationEngine,
    private editor: EditorLike,
  ) {
    void port;
    this.engine = engine;
  }

  getEngine(): PresentationEngine {
    return this.engine;
  }

  isActive(): boolean {
    return this.active;
  }

  async start(doc: PpjsDoc, deps: PresentDeps): Promise<void> {
    if (this.active) return;
    this.hooks = deps.hooks;
    this.transitions = deps.transitions;
    this.playback = deps.playback ?? {};
    this.doc = doc;
    this.order = doc.slides.map((s, i) => (s.hidden === true ? -1 : i)).filter((i) => i >= 0);
    if (this.order.length === 0) this.order = doc.slides.map((_s, i) => i);
    const startPos = this.order.indexOf(Math.max(0, Math.min(deps.startIndex, doc.slides.length - 1)));
    this.slidePos = startPos >= 0 ? startPos : 0;

    await this.editor.present();
    const overlay = this.editor.element.querySelector<HTMLElement>(".sk-presentation");
    if (!overlay) return;
    this.overlay = overlay;
    this.active = true;

    this.slideData = doc.slides.map((slide) => this.slideToAnimData(slide));
    this.engine.loadDeck(this.slideData);
    if (deps.onState) this.unsub.push(this.engine.subscribe(deps.onState));

    this.observer = new MutationObserver(() => this.onFrameRendered());
    this.observer.observe(overlay, { childList: true, subtree: true });

    const onKey = (ev: KeyboardEvent) => this.onKey(ev);
    const onPointer = (ev: PointerEvent) => this.onPointer(ev);
    document.addEventListener("keydown", onKey, { capture: true });
    document.addEventListener("pointerdown", onPointer, { capture: true });
    this.cleanupFns.push(() => {
      document.removeEventListener("keydown", onKey, { capture: true });
      document.removeEventListener("pointerdown", onPointer, { capture: true });
    });

    this.syncFrame();
    void this.engine.startPresentation(this.order[this.slidePos] ?? 0);
    this.scheduleAutoAdvance();
  }

  /** Exit presentation (Esc / end of deck) and restore everything. */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.clearAutoAdvance();
    this.engine.endPresentation();
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
    this.observer?.disconnect();
    this.observer = null;
    for (const fn of this.unsub) fn();
    this.unsub = [];
    this.overlay = null;
    this.editor.exitPresent();
  }

  /** Engine reached the end of the current slide → next visible page (or loop). */
  async advanceSlide(): Promise<void> {
    if (!this.active) return;
    this.clearAutoAdvance();
    if (this.slidePos >= this.order.length - 1) {
      if (this.playback.loop === true && this.order.length > 0) {
        const back = (this.order[this.slidePos] ?? 0) - (this.order[0] ?? 0);
        for (let i = 0; i < back; i++) this.clickControl(0);
        this.slidePos = 0;
        this.onFrameRendered();
        await this.engine.enterSlide(this.order[0] ?? 0);
        this.scheduleAutoAdvance();
        return;
      }
      this.stop();
      return;
    }
    const gap = (this.order[this.slidePos + 1] ?? 0) - (this.order[this.slidePos] ?? 0);
    this.slidePos += 1;
    for (let i = 0; i < gap; i++) this.clickControl(1); // "下一页" button
    this.onFrameRendered();
    await this.engine.enterSlide(this.order[this.slidePos] ?? 0);
    this.scheduleAutoAdvance();
  }

  /** Engine stepped back before the first group → previous visible page, fully played. */
  async backSlide(): Promise<void> {
    if (!this.active) return;
    if (this.slidePos <= 0) return;
    this.clearAutoAdvance();
    const gap = (this.order[this.slidePos] ?? 0) - (this.order[this.slidePos - 1] ?? 0);
    this.slidePos -= 1;
    for (let i = 0; i < gap; i++) this.clickControl(0); // "上一页" button
    this.onFrameRendered();
    await this.engine.enterSlide(this.order[this.slidePos] ?? 0, { playAll: true });
    this.scheduleAutoAdvance();
  }

  /** F50: per-slide advance.afterMs or deck-level playback.autoAdvanceMs. */
  private scheduleAutoAdvance(): void {
    this.clearAutoAdvance();
    if (!this.active || !this.doc) return;
    const idx = this.order[this.slidePos] ?? 0;
    const slide = this.doc.slides[idx];
    const ms = Number((slide?.advance as { afterMs?: number } | undefined)?.afterMs ?? this.playback.autoAdvanceMs ?? 0);
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.autoTimer = window.setTimeout(() => {
      this.autoTimer = undefined;
      if (this.active) void this.engine.next();
    }, ms);
  }

  private clearAutoAdvance(): void {
    if (this.autoTimer !== undefined) {
      window.clearTimeout(this.autoTimer);
      this.autoTimer = undefined;
    }
  }

  // ------------------------------------------------------------------ private

  private unsub: Array<() => void> = [];

  /** Called by the MutationObserver after SlideKit (re)renders the frame. */
  private onFrameRendered(): void {
    if (!this.active || !this.overlay) return;
    this.syncFrame();
    this.applyTransition();
  }

  /** First-frame synchronous surface injection + port root pointer. */
  private syncFrame(): void {
    if (!this.overlay || !this.doc) return;
    const deck = {
      slides: this.doc.slides as unknown as Array<Record<string, unknown>>,
      assets: this.doc.assets,
    };
    syncSurfaces(this.overlay, deck as never, this.hooks);
  }

  /** Page transition: none → cut; fade → opacity tween on the fresh frame. */
  private applyTransition(): void {
    const frame = this.frameElement();
    if (!frame) return;
    const t = this.transitions[this.slideData[this.order[this.slidePos] ?? 0]?.id ?? ""];
    const type = typeof t?.type === "string" ? t.type : "none";
    const dur = typeof t?.durationMs === "number" && t.durationMs > 0 ? t.durationMs : 500;
    if (type === "none" || dur <= 0) return;
    // fade (and any unmodelled type falls back to a plain fade — the slide is
    // already rendered; we animate the frame opacity visually).
    frame.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: "ease-out" });
  }

  private frameElement(): HTMLElement | null {
    return this.overlay?.querySelector<HTMLElement>(".sk-presentation-frame") ?? null;
  }

  /** Click one of the official overlay control buttons (0=prev, 1=next). */
  private clickControl(index: number): void {
    const controls = this.overlay?.querySelectorAll<HTMLElement>(".sk-presentation-controls button");
    if (controls && controls[index]) controls[index].click();
  }

  private insideOverlay(target: EventTarget | null): boolean {
    return !!(this.overlay && target instanceof Node && this.overlay.contains(target));
  }

  private isInputTarget(target: EventTarget | null): boolean {
    return !!(
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
    );
  }

  private onKey(ev: KeyboardEvent): void {
    if (!this.active) return;
    if (this.isInputTarget(ev.target)) return; // 输入框内不误触按键
    ev.preventDefault();
    ev.stopPropagation();
    switch (ev.key) {
      case "ArrowRight":
      case "ArrowDown":
      case "PageDown":
      case " ":
      case "Enter":
        void this.engine.next();
        break;
      case "ArrowLeft":
      case "ArrowUp":
      case "PageUp":
        this.engine.previous();
        break;
      case "Escape":
        this.stop();
        break;
    }
  }

  private onPointer(ev: PointerEvent): void {
    if (!this.active) return;
    if (!this.insideOverlay(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
    void this.engine.next();
  }

  private slideToAnimData(slide: Slide): AnimSlideData {
    const size = this.doc?.size;
    const width = size?.width ?? 3840;
    const height = size?.height ?? 2160;
    const elements = new Map<string, AnimElementState>();
    for (const el of this.doc ? effectiveElements(this.doc, slide) : slide.elements) {
      elements.set(String(el.id), {
        x: typeof el.x === "number" ? el.x : 0,
        y: typeof el.y === "number" ? el.y : 0,
        w: typeof el.w === "number" ? el.w : 100,
        h: typeof el.h === "number" ? el.h : 100,
        rotation: typeof el.rotation === "number" ? el.rotation : 0,
        opacity: typeof el.opacity === "number" ? el.opacity : 1,
      });
    }
    return {
      id: slide.id,
      width,
      height,
      motionTokens: this.doc?.motionTokens,
      motionFacts: this.doc?.motionFacts,
      motionSeed: this.doc?.motionSeed,
      transition: slide.transition,
      steps: (slide.steps ?? []).map((st) => ({
        id: st.id,
        order: st.order,
        trigger: { type: (st.trigger?.type ?? "onClick") as string },
        actions: st.actions ?? [],
      })),
      elements,
    };
  }
}
