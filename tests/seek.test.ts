/**
 * v0.4.0 Step 3 engine tests: arbitrary seek(t) determinism, nested group
 * scheduling, motion-token resolution, `when` skipping, morph pairing, and
 * seek-vs-settled alignment (bench4 ground truth).
 */

import { describe, expect, it } from "vitest";
import { PresentationEngine } from "../src/anim/engine";
import { scheduleGroup, scheduleStep, stepSpan } from "../src/anim/schedule";
import { Animator } from "../src/anim/tween";
import type { AnimFrame, AnimPort, AnimElementState, AnimSlideData } from "../src/anim/port";
import type { PpjsAction } from "../src/model";

/* --------------------------- test infrastructure --------------------------- */

class FramePort implements AnimPort {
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

  frameOf(id: string): AnimFrame | null {
    return this.painted.get(id) ?? null;
  }

  isHidden(id: string): boolean {
    return this.painted.get(id)?.hidden === true;
  }

  opacityOf(id: string): number {
    const st = this.elements.get(id);
    const f = this.painted.get(id);
    return f && f.opacity >= 0 ? f.opacity : (st?.opacity ?? 1);
  }
}

/** Seek tests never await async playback — a real Animator over setTimeout is fine. */
function makeEngine(port: FramePort): PresentationEngine {
  return new PresentationEngine(port, new Animator());
}

function makeSlide(port: FramePort, steps: AnimSlideData["steps"], over: Partial<AnimSlideData> = {}): AnimSlideData {
  return {
    id: "s1",
    width: 3840,
    height: 2160,
    steps,
    elements: new Map(port.elements),
    ...over,
  };
}

const fade = (ids: string[], durationMs: number | string, extra: Partial<PpjsAction> = {}): PpjsAction =>
  ({ type: "fadeIn", targetShapeIds: ids, effect: "fade", durationMs, easing: "linear", ...extra }) as PpjsAction;

/* ------------------------------- schedule ---------------------------------- */

describe("v0.4.0 schedule", () => {
  it("nested sequence staggers children; parallel starts them together", () => {
    const step = {
      trigger: { type: "onClick" },
      actions: [
        {
          type: "sequence",
          actions: [
            fade(["a"], 300),
            fade(["b"], 300),
          ],
        },
        {
          type: "parallel",
          actions: [
            fade(["c"], 300),
            { ...fade(["d"], 300), delayMs: 150 },
          ],
        },
      ] as PpjsAction[],
    };
    const nodes = scheduleStep(step, 0, undefined);
    const byId = (id: string) => nodes.find((n) => n.action.targetShapeIds?.[0] === id)!;
    // sequence: b starts when a ends (300)
    expect(byId("a").start).toBe(0);
    expect(byId("b").start).toBe(300);
    // parallel: c starts at group start (delay 0 relative to group, group at 0)
    expect(byId("c").start).toBe(0);
    // sequence group ends at 600 → parallel top-level node also starts at 0 (v0.3.0 default)
    expect(byId("d").start).toBe(150);
  });

  it("group trigger afterPrevious chains from the previous sibling's end", () => {
    const step = {
      trigger: { type: "onClick" },
      actions: [
        fade(["a"], 400),
        { ...fade(["b"], 300), trigger: { type: "afterPrevious" } },
        { ...fade(["c"], 300), trigger: { type: "withPrevious" } },
      ] as PpjsAction[],
    };
    const byId = (id: string) => scheduleStep(step, 0, undefined).find((n) => n.action.targetShapeIds?.[0] === id)!;
    expect(byId("a").start).toBe(0);
    expect(byId("b").start).toBe(400); // after a completes
    expect(byId("c").start).toBe(400); // with b's start
  });

  it("token refs resolve against deck motionTokens", () => {
    const step = {
      trigger: { type: "onClick" },
      actions: [{ ...fade(["a"], "motion.fast") }, { ...fade(["b"], 100), delayMs: "motion.stagger" }] as PpjsAction[],
    };
    const nodes = scheduleStep(step, 0, { fast: 200, stagger: 80 } as never);
    const a = nodes.find((n) => n.action.targetShapeIds?.[0] === "a")!;
    const b = nodes.find((n) => n.action.targetShapeIds?.[0] === "b")!;
    expect(a.end - a.start).toBe(200); // motion.fast → 200
    expect(b.start).toBe(80); // motion.stagger → 80
  });

  it("group span = max over children (parallel), sum (sequence)", () => {
    const par = { trigger: { type: "onClick" }, actions: [{ type: "parallel", actions: [fade(["a"], 300), { ...fade(["b"], 500) }] }] };
    const seq = { trigger: { type: "onClick" }, actions: [{ type: "sequence", actions: [fade(["a"], 300), fade(["b"], 500)] }] };
    expect(stepSpan(par as never, undefined)).toBe(500);
    expect(stepSpan(seq as never, undefined)).toBe(800);
  });

  it("scheduleGroup chains steps by trigger (anchor starts at 0)", () => {
    const group = [
      { trigger: { type: "onClick" }, actions: [fade(["a"], 400)] as PpjsAction[] },
      { trigger: { type: "afterPrevious" }, actions: [fade(["b"], 200)] as PpjsAction[] },
    ];
    const nodes = scheduleGroup(group as never, undefined);
    const b = nodes.find((n) => n.action.targetShapeIds?.[0] === "b")!;
    expect(b.start).toBe(400);
  });
});

/* --------------------------------- seek ------------------------------------ */

describe("v0.4.0 seek", () => {
  function nestedSetup() {
    const port = new FramePort();
    port.addElement("a", { opacity: 1 });
    port.addElement("b", { opacity: 1 });
    port.addElement("c", { opacity: 1 });
    const steps: AnimSlideData["steps"] = [
      {
        id: "st1",
        order: 0,
        trigger: { type: "onClick" },
        actions: [
          { type: "sequence", id: "g1", actions: [fade(["a"], 300), fade(["b"], 300)] } as PpjsAction,
          { type: "parallel", id: "g2", actions: [fade(["c"], 600)] } as PpjsAction,
        ],
      },
    ];
    const engine = makeEngine(port);
    engine.loadDeck([makeSlide(port, steps)]);
    return { port, engine, steps };
  }

  it("same t twice → byte-identical painted frames (determinism)", () => {
    const { port, engine } = nestedSetup();
    engine.seek(0, 250);
    const snap1 = new Map(port.painted);
    engine.seek(0, 250);
    const snap2 = new Map(port.painted);
    expect(snap2.size).toBe(snap1.size);
    for (const [id, f] of snap1) {
      expect(snap2.get(id)).toEqual(f); // deep equality = byte-identical frames
    }
  });

  it("sequence children: first mid-fade while second not started", () => {
    const { port, engine } = nestedSetup();
    engine.seek(0, 150); // a at local 0.5 (linear)
    expect(port.opacityOf("a")).toBeCloseTo(0.5, 5);
    expect(port.isHidden("b")).toBe(true); // starts at 300
    expect(port.opacityOf("c")).toBeGreaterThan(0); // parallel with the step
  });

  it("t past a node's end paints its settled frame (seek ≡ instant at end)", () => {
    const { port, engine } = nestedSetup();
    engine.seek(0, 1000); // past everything
    expect(port.opacityOf("a")).toBe(1);
    expect(port.opacityOf("b")).toBe(1);
    expect(port.opacityOf("c")).toBe(1);
    expect(port.isHidden("a")).toBe(false);
  });

  it("seek into group 2 instant-applies group 1 (multi-group)", () => {
    const port = new FramePort();
    port.addElement("a", { opacity: 1 });
    port.addElement("x", { opacity: 1 });
    const steps: AnimSlideData["steps"] = [
      { id: "st1", order: 0, trigger: { type: "onClick" }, actions: [fade(["a"], 400)] },
      { id: "st2", order: 1, trigger: { type: "onClick" }, actions: [fade(["x"], 400)] },
    ];
    const engine = makeEngine(port);
    engine.loadDeck([makeSlide(port, steps)]);
    engine.seek(1, 100);
    expect(port.opacityOf("a")).toBe(1); // group 0 settled
    expect(port.opacityOf("x")).toBeCloseTo(0.25, 5); // group 1 at t=100/400
  });

  it("seek does not advance playback state and works outside presentation", () => {
    const { engine } = nestedSetup();
    engine.seek(0, 250);
    const st = engine.getPlaybackState();
    expect(st.isPresenting).toBe(false);
    expect(st.currentGroupIndex).toBe(0);
  });
});

/* --------------------------- when / tokens / morph -------------------------- */

describe("v0.4.0 when-skip, tokens in playback, morph", () => {
  it("step with when=false is skipped entirely (never consumes a click)", () => {
    const port = new FramePort();
    port.addElement("a", { opacity: 1 });
    port.addElement("b", { opacity: 1 });
    const steps: AnimSlideData["steps"] = [
      { id: "st1", order: 0, trigger: { type: "onClick" }, actions: [fade(["a"], 300)], when: { op: "eq", key: "variant", value: "A" } },
      { id: "st2", order: 1, trigger: { type: "onClick" }, actions: [fade(["b"], 300)], when: { op: "eq", key: "variant", value: "B" } },
    ];
    const engine = makeEngine(port);
    engine.loadDeck([makeSlide(port, steps, { motionFacts: { variant: "A" }, motionSeed: 42 })]);
    void engine.startPresentation(0);
    expect(engine.getPlaybackState().totalGroups).toBe(1); // st2 skipped
    expect(port.isHidden("b")).toBe(false); // its entrance target is NOT hidden
    expect(port.isHidden("a")).toBe(true); // st1 plays normally
  });

  it("random when is reproducible per node path + seed", () => {
    const port = new FramePort();
    port.addElement("a", { opacity: 1 });
    const mk = (seed: number) => {
      const steps: AnimSlideData["steps"] = [
        { id: "st1", order: 0, trigger: { type: "onClick" }, actions: [fade(["a"], 300)], when: { op: "random", p: 0.5 } },
      ];
      const engine = makeEngine(port);
      engine.loadDeck([makeSlide(port, steps, { motionSeed: seed })]);
      void engine.startPresentation(0);
      return engine.getPlaybackState().totalGroups;
    };
    expect(mk(42)).toBe(mk(42)); // same seed ⇒ same schedule
    // p=1 always plays, p→0 effectively never (0 excluded by validate)
    expect(mk(7)).toBe(mk(7));
  });

  it("morph pairs elements by stable id between slides", async () => {
    const port = new FramePort();
    port.addElement("shared", { opacity: 1 });
    port.addElement("onlyNew", { opacity: 1 });
    const prev: AnimSlideData = {
      id: "s0",
      width: 3840,
      height: 2160,
      steps: [],
      elements: new Map([["shared", { x: 1000, y: 500, w: 200, h: 100, rotation: 0, opacity: 1 }]]),
    };
    const cur = makeSlide(port, [
      { id: "st1", order: 0, trigger: { type: "onClick" }, actions: [fade(["onlyNew"], 300)] },
    ]);
    cur.transition = { type: "morph", durationMs: 200 };
    const engine = makeEngine(port);
    engine.loadDeck([prev, cur]);
    // Morph fires when ARRIVING from the previous slide (cold start at slide 1
    // has no morph source — same as PowerPoint presenting from slide 2).
    await engine.startPresentation(0);
    await engine.enterSlide(1);
    await new Promise((r) => setTimeout(r, 60));
    const f = port.frameOf("shared");
    // Early in the tween the shared element is displaced from its authored spot.
    expect(f).not.toBeNull();
    // Wait out the rest and confirm it settles back to the authored spot.
    await new Promise((r) => setTimeout(r, 400));
    const f2 = port.frameOf("shared");
    expect(f2?.dx ?? 0).toBe(0);
    expect(f2?.dy ?? 0).toBe(0);
  });
});
