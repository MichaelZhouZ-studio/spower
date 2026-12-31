/**
 * v0.3.0 animation tests: engine state machine, snapshot restoration,
 * trigger semantics, effect vocabulary no-downgrade, cascade cleanup,
 * rescale of animation displacement, paragraph validation.
 *
 * Engine tests use a MemoryPort + ManualDriver clock (tldraw Present's
 * MockPort/ManualDriver approach — deterministic, no rAF, no browser).
 */

import { describe, expect, it } from "vitest";
import { PresentationEngine, buildClickGroups, actionDurationMs } from "../src/anim/engine";
import type { AnimPort, AnimFrame, AnimElementState, AnimSlideData } from "../src/anim/port";
import type { AnimatorDriver } from "../src/anim/tween";
import { Animator } from "../src/anim/tween";
import { validateDoc } from "../src/validate";
import { parseCanon, serializeCanon } from "../src/canon";
import { cascadeRemoveElementAnimations, applyAnimationPreset, type PpjsDoc, type Slide } from "../src/model";
import { rescalePpjs } from "../src/adapter/slidekitAdapter";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Memory port + manual clock
// ---------------------------------------------------------------------------

class MemoryPort implements AnimPort {
  /** id → painted frame (null = no override = authored appearance). */
  readonly painted = new Map<string, AnimFrame | null>();
  readonly elements = new Map<string, AnimElementState>();

  addElement(id: string, state: Partial<AnimElementState>): void {
    this.elements.set(id, { x: 0, y: 0, w: 100, h: 100, rotation: 0, opacity: 1, ...state });
  }

  elementExists(id: string): boolean {
    return this.elements.has(id);
  }

  getElementState(id: string): AnimElementState | undefined {
    return this.elements.get(id);
  }

  applyFrames(frames: Array<{ id: string; frame: AnimFrame }>): void {
    for (const { id, frame } of frames) this.painted.set(id, { ...frame });
  }

  restoreVisual(ids: string[]): void {
    for (const id of ids) this.painted.set(id, null);
  }

  /** element is visually hidden iff painted hidden OR (no override AND not applicable). */
  isHidden(id: string): boolean {
    const f = this.painted.get(id);
    return f?.hidden === true;
  }

  opacityOf(id: string): number {
    const st = this.elements.get(id);
    const f = this.painted.get(id);
    return f && f.opacity >= 0 ? f.opacity : (st?.opacity ?? 1);
  }
}

/** Deterministic clock: tests drive time manually. */
class ManualDriver implements AnimatorDriver {
  private currentTime = 0;
  private frames: Array<(now: number) => void> = [];
  private timers = new Map<number, { at: number; cb: () => void }>();
  private nextTimer = 1;

  now(): number {
    return this.currentTime;
  }

  requestFrame(cb: (now: number) => void): number {
    this.frames.push(cb);
    return this.frames.length;
  }

  cancelFrame(handle: number): void {
    this.frames.splice(handle - 1, 1);
  }

  setTimeout(cb: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = this.nextTimer++;
    this.timers.set(id, { at: this.currentTime + ms, cb });
    return id as unknown as ReturnType<typeof setTimeout>;
  }

  clearTimeout(handle: ReturnType<typeof setTimeout>): void {
    this.timers.delete(handle as unknown as number);
  }

  /** Advance wall time; flush due timers and all pending frame callbacks.
   * Async so promise continuations (e.g. afterPrevious chains) can register
   * new timers/frames between steps. */
  async advance(ms: number): Promise<void> {
    const target = this.currentTime + ms;
    for (;;) {
      this.currentTime = Math.min(target, this.currentTime + 1);
      const due = [...this.timers.entries()].filter(([, t]) => t.at <= this.currentTime);
      for (const [id, t] of due) {
        this.timers.delete(id);
        t.cb();
      }
      // yield a microtask turn so resolved handles continue and can register
      // new timers/frames before the frame flush
      await Promise.resolve();
      const pending = [...this.frames];
      this.frames = [];
      for (const cb of pending) cb(this.currentTime);
      await Promise.resolve();
      if (this.currentTime >= target) break;
    }
  }
}

function makeSlideData(elements: MemoryPort, steps: AnimSlideData["steps"]): AnimSlideData {
  return {
    id: "s1",
    width: 3840,
    height: 2160,
    steps,
    elements: new Map(elements.elements),
  };
}

// ---------------------------------------------------------------------------
// Engine state machine
// ---------------------------------------------------------------------------

describe("v0.3.0 animation engine", () => {
  function setup() {
    const port = new MemoryPort();
    port.addElement("a", { opacity: 1 });
    port.addElement("b", { opacity: 1 });
    port.addElement("c", { opacity: 1 });
    const driver = new ManualDriver();
    const animator = new Animator(driver);
    const events: string[] = [];
    const engine = new PresentationEngine(port, animator, {
      onSlideEnd: () => events.push("slideEnd"),
      onDeckEnd: () => events.push("deckEnd"),
      onSlideStart: () => events.push("slideStart"),
    });
    const steps: AnimSlideData["steps"] = [
      { id: "st1", order: 0, trigger: { type: "onClick" }, actions: [{ type: "fadeIn", targetShapeIds: ["a"], effect: "fade", durationMs: 500 }] },
      { id: "st2", order: 1, trigger: { type: "withPrevious" }, actions: [{ type: "fadeIn", targetShapeIds: ["b"], effect: "fade", durationMs: 400 }] },
      { id: "st3", order: 2, trigger: { type: "afterPrevious" }, actions: [{ type: "fadeIn", targetShapeIds: ["c"], effect: "fade", durationMs: 300 }] },
    ];
    const slide = makeSlideData(port, steps);
    engine.loadDeck([slide]);
    // Manual clock: never await a run promise BEFORE driving time — drive the
    // clock synchronously, then await (microtasks flush at the await).
    return { port, driver, engine, events, slide, steps };
  }

  it("onClick waits for click; withPrevious starts together; afterPrevious starts after anchor completes", async () => {
    const { port, driver, engine } = setup();
    await engine.startPresentation(0);

    // a is entrance-animated → initially hidden
    expect(port.isHidden("a")).toBe(true);
    expect(port.isHidden("b")).toBe(true);
    expect(port.isHidden("c")).toBe(true);

    const run = engine.next(); // click → anchor group (st1 + st2 withPrevious)
    await driver.advance(60);
    expect(port.opacityOf("a")).toBeGreaterThan(0);
    expect(port.opacityOf("b")).toBeGreaterThan(0); // withPrevious runs together
    expect(port.isHidden("c")).toBe(true); // afterPrevious not yet

    await driver.advance(440); // anchor (500ms) done
    expect(port.opacityOf("a")).toBe(1); // onUpdate(1) exact end state
    expect(port.opacityOf("b")).toBe(1);
    await driver.advance(300); // afterPrevious (300ms) runs
    expect(port.opacityOf("c")).toBe(1);
    await run;

    // end of slide: next click hands off to host (onSlideEnd)
    await engine.next();
  });

  it("next() during a run finishes it immediately (no input queue)", async () => {
    const { port, engine, driver } = setup();
    await engine.startPresentation(0);
    const run = engine.next();
    await driver.advance(100);
    await engine.next(); // skip → instant end states
    await run; // group settles (afterPrevious instant-applied via skip)
    expect(port.opacityOf("a")).toBe(1);
    expect(port.opacityOf("b")).toBe(1);
    expect(port.opacityOf("c")).toBe(1); // remaining afterPrevious applied instantly
  });

  it("rewind/replay restore the initial state; exit restores everything", async () => {
    const { port, driver, engine } = setup();
    await engine.startPresentation(0);
    const run = engine.next();
    await driver.advance(800);
    expect(port.opacityOf("a")).toBe(1);
    await run;
    engine.rewind();
    // initial state: entrance-animated elements start hidden again (a, b, c all entrance)
    expect(port.isHidden("a")).toBe(true);
    expect(port.isHidden("b")).toBe(true);
    expect(port.isHidden("c")).toBe(true);
    // replay: re-enter slide keeps the initial-hidden overlay
    await engine.resetSlide();
    expect(port.isHidden("a")).toBe(true);
    engine.endPresentation();
    for (const id of ["a", "b", "c"]) expect(port.painted.get(id)).toBeNull();
  });

  it("pause freezes the frame; resume fast-forwards the interrupted group", async () => {
    const { port, driver, engine } = setup();
    await engine.startPresentation(0);
    const run = engine.next();
    await driver.advance(250);
    engine.pause();
    const frozen = port.opacityOf("a");
    expect(frozen).toBeGreaterThan(0);
    expect(frozen).toBeLessThan(1);
    await driver.advance(1000);
    expect(port.opacityOf("a")).toBe(frozen); // frozen mid-flight
    engine.resume();
    expect(port.opacityOf("a")).toBe(1); // fast-forwarded
    expect(port.opacityOf("b")).toBe(1);
    expect(port.opacityOf("c")).toBe(1);
    await run;
  });

  it("seek (goToGroup) rebuilds state instantly", async () => {
    const { port, engine, driver } = setup();
    await engine.startPresentation(0);
    const run = engine.next();
    await driver.advance(2000);
    await run;
    // one click group holds all three steps → group 1 = fully played
    engine.goToGroup(1);
    expect(port.opacityOf("a")).toBe(1);
    expect(port.opacityOf("b")).toBe(1);
    expect(port.opacityOf("c")).toBe(1);
    engine.goToGroup(0); // back to the initial state (all entrance-animated → hidden)
    expect(port.isHidden("a")).toBe(true);
    expect(port.isHidden("b")).toBe(true);
    expect(port.isHidden("c")).toBe(true);
  });

  it("previewStep fully restores state afterwards", async () => {
    const { port, driver, engine } = setup();
    const p = engine.previewStep(0);
    await driver.advance(2000);
    await p;
    // preview runs to completion, then everything is restored
    expect(port.painted.get("a")).toBeNull();
    expect(port.painted.get("b")).toBeNull();
    expect(port.painted.get("c")).toBeNull();
    expect(engine.getPlaybackState().isPreviewing).toBe(false);
  });
  it("buildClickGroups partitions steps by trigger", () => {
    const { steps } = setup();
    const groups = buildClickGroups(steps);
    expect(groups.length).toBe(1); // st1 onClick anchor + st2/st3 auto
    expect(groups[0].steps.length).toBe(3);
    expect(actionDurationMs(steps[0].actions[0])).toBe(500);
  });

  it("playAll entry (backward nav) lands fully played instantly", async () => {
    const { port, engine } = setup();
    await engine.startPresentation(0);
    await engine.enterSlide(0, { playAll: true });
    expect(port.opacityOf("a")).toBe(1);
    expect(port.opacityOf("b")).toBe(1);
    expect(port.opacityOf("c")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Vocabulary no-downgrade + validation
// ---------------------------------------------------------------------------

function fixture(name: string): PpjsDoc {
  return parseCanon(fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8")) as PpjsDoc;
}

describe("v0.3.0 effect vocabulary no-downgrade", () => {
  it("anim-basic validates with 0 problems", () => {
    expect(validateDoc(fixture("anim-basic.ppjs"))).toEqual([]);
  });

  it("anim-no-anim (explicit empty steps) validates with 0 problems", () => {
    expect(validateDoc(fixture("anim-no-anim.ppjs"))).toEqual([]);
  });

  it("unknown effect is rejected with a precise path (never approximated)", () => {
    const doc = fixture("anim-basic.ppjs");
    ((doc.slides[0].steps![0]!.actions[0]!) as Record<string, unknown>).effect = "bounceIn";
    const issues = validateDoc(doc);
    expect(issues.some((i) => i.severity === "error" && i.path === "slides[0].steps[0].actions[0].effect")).toBe(true);
  });

  it("effect ↔ type family mismatch is rejected", () => {
    const doc = fixture("anim-basic.ppjs");
    const act = (doc.slides[0].steps![1]!.actions[0]!) as Record<string, unknown>;
    act.type = "fadeOut"; // flyIn (entrance) must be fadeIn
    const issues = validateDoc(doc);
    expect(issues.some((i) => i.severity === "error" && i.path === "slides[0].steps[1].actions[0].type")).toBe(true);
  });

  it("bad direction is rejected; missing direction on directional effect rejected", () => {
    const doc = fixture("anim-basic.ppjs");
    const act = (doc.slides[0].steps![1]!.actions[0]!) as Record<string, unknown>;
    act.direction = "diagonal";
    expect(validateDoc(doc).some((i) => i.path === "slides[0].steps[1].actions[0].direction")).toBe(true);
    delete act.direction;
    expect(validateDoc(doc).some((i) => i.path === "slides[0].steps[1].actions[0].direction")).toBe(true);
  });

  it("unknown easing is rejected; cubic-bezier is legal", () => {
    const doc = fixture("anim-basic.ppjs");
    const act = (doc.slides[0].steps![0]!.actions[0]!) as Record<string, unknown>;
    act.easing = "spring";
    expect(validateDoc(doc).some((i) => i.path === "slides[0].steps[0].actions[0].easing")).toBe(true);
    act.easing = "cubic-bezier(0.2, 0.8, 0.2, 1)";
    expect(validateDoc(doc)).toEqual([]);
  });

  it("negative duration is rejected (bad-negative-duration fixture)", () => {
    const issues = validateDoc(fixture("bad-negative-duration.ppjs"));
    expect(issues.some((i) => i.severity === "error" && i.path === "slides[0].steps[0].actions[0].durationMs")).toBe(true);
  });

  it("negative paragraph index is rejected; valid integer passes", () => {
    const doc = fixture("anim-basic.ppjs");
    const act = (doc.slides[0].steps![0]!.actions[0]!) as Record<string, unknown>;
    act.paragraph = -1;
    expect(validateDoc(doc).some((i) => i.path === "slides[0].steps[0].actions[0].paragraph")).toBe(true);
    act.paragraph = 2;
    expect(validateDoc(doc)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Cascade cleanup + presets
// ---------------------------------------------------------------------------

describe("v0.3.0 cascade cleanup and presets", () => {
  it("deleting an element cascades its actions away at write time", () => {
    const doc = fixture("anim-basic.ppjs");
    const slide: Slide = doc.slides[0];
    expect(slide.steps?.length).toBe(3);
    expect(cascadeRemoveElementAnimations(slide, "subtitle")).toBe(true);
    // step-2 held only the subtitle action → dropped; orders reindexed
    expect(slide.steps?.length).toBe(2);
    expect(slide.steps?.map((s) => s.order)).toEqual([0, 1]);
    expect(JSON.stringify(slide.steps)).not.toContain('"subtitle"');
    expect(cascadeRemoveElementAnimations(slide, "nonexistent")).toBe(false);
  });

  it("multi-target actions lose one target and keep the rest", () => {
    const slide: Slide = {
      id: "s", elements: [],
      steps: [{ id: "st", order: 0, trigger: { type: "onClick" }, actions: [
        { type: "fadeIn", effect: "fade", targetShapeIds: ["keep", "gone"], durationMs: 300 },
      ] }],
    };
    cascadeRemoveElementAnimations(slide, "gone");
    expect(slide.steps?.[0]!.actions[0]!.targetShapeIds).toEqual(["keep"]);
  });

  it("presets expand into legal step sequences; 'none' clears", () => {
    const doc = fixture("anim-no-anim.ppjs");
    const slide = doc.slides[0];
    applyAnimationPreset(doc, slide, "sequential-fade");
    expect(slide.steps?.length).toBe(slide.elements.length);
    expect(validateDoc(doc)).toEqual([]);
    applyAnimationPreset(doc, slide, "title-then-content");
    expect(slide.steps?.[0].trigger.type).toBe("onClick");
    expect(slide.steps?.[1]?.trigger.type).toBe("afterPrevious");
    expect(validateDoc(doc)).toEqual([]);
    applyAnimationPreset(doc, slide, "none");
    expect(slide.steps).toEqual([]);
    expect(validateDoc(doc)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Rescale + canon round trip with animation data
// ---------------------------------------------------------------------------

describe("v0.3.0 rescale and round trip", () => {
  it("dx/dy scale linearly; durationMs/easing do not scale; path points stay relative", () => {
    const doc = fixture("anim-basic.ppjs");
    const scaled = rescalePpjs(doc, { width: 1920, height: 1080 }); // factor 0.5
    const step3 = scaled.slides[0].steps!.find((s) => s.id === "step-3")!;
    const pulse = step3.actions[1] as Record<string, unknown>;
    expect(pulse.durationMs).toBe(500); // durations never scale
    const path = scaled.slides[1]!.steps![0]!.actions[0] as Record<string, unknown>;
    expect((path.path as Array<{ x: number; y: number }>)[0]).toEqual({ x: 0.1, y: 0.37 }); // dimensionless
    // raw move dx/dy scale
    const raw: PpjsDoc = { ...doc, slides: [{ ...doc.slides[0], steps: [{ id: "st", order: 0, trigger: { type: "onClick" }, actions: [{ type: "move", targetShapeIds: ["box1"], dx: 200, dy: -100, durationMs: 600 }] }] }] };
    const scaledRaw = rescalePpjs(raw, { width: 1920, height: 1080 });
    const mv = scaledRaw.slides[0]!.steps![0]!.actions[0] as Record<string, unknown>;
    expect(mv.dx).toBe(100);
    expect(mv.dy).toBe(-50);
    expect(mv.durationMs).toBe(600);
  });

  it("anim-basic canon round trip is byte-identical and idempotent", () => {
    const doc = fixture("anim-basic.ppjs");
    const once = serializeCanon(doc);
    const twice = serializeCanon(parseCanon(once));
    expect(twice).toBe(once);
  });

  it("v0.2.0 table-chart fixture still round trips (Path B no regression)", () => {
    const doc = fixture("table-chart.ppjs");
    expect(validateDoc(doc)).toEqual([]);
    const once = serializeCanon(doc);
    expect(serializeCanon(parseCanon(once))).toBe(once);
  });
});
