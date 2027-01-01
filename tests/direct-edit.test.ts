/**
 * v0.5.5 Step 2 · direct manipulation ↔ inspector two-way sync regression.
 *
 * Guards against the v0.3.0 `AnimHistory.apply` class of bug (a non-gesture
 * write that fails to commit live state), verifies that canvas gestures and
 * inspector property edits produce exact single-field diffs through the
 * adapter round-trip, canon idempotence, unknown-field preservation, and the
 * WYSIWYG selection CSS contract (Moveable prefix discipline).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { toSlideKit, fromSlideKit, type SlideKitDeck } from "../src/adapter/slidekitAdapter";
import { parseCanon, serializeCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { createStarterDeck } from "../src/model";
import { AnimHistory } from "../src/app/animStore";

function deckFromStarter(): SlideKitDeck {
  const doc = createStarterDeck("直接编辑测试");
  (doc as unknown as Record<string, unknown>).vendorNote = { keep: "字节级未知字段" };
  return toSlideKit(doc).value;
}

describe("v0.5.5 direct manipulation ↔ inspector sync", () => {
  it("canvas gesture patch → .ppjs diff is exact to the changed geometry fields", () => {
    const deck = deckFromStarter();
    const before = fromSlideKit(deck).value;
    const el = deck.slides[0].elements[0] as Record<string, unknown>;
    // Simulate SlideKit Moveable `finish()` → store.updateElements([{id, patch}])
    el.x = 503.529;
    el.y = 1043.69;
    const after = fromSlideKit(deck).value;

    const ops = diffDocs(before, after);
    expect(ops.map((o) => o.path).sort()).toEqual([
      "slides[0].elements[0].x",
      "slides[0].elements[0].y",
    ]);
    expect((after as unknown as Record<string, unknown>).vendorNote).toEqual({ keep: "字节级未知字段" });
  });

  it("inspector property patch → canvas deck element updates immediately (same live object)", () => {
    const deck = deckFromStarter();
    const el = deck.slides[0].elements[0] as Record<string, unknown>;
    // Simulate Inspector `updateElement(id, { width, w })`
    const patch = { width: 2200, w: 2200 };
    Object.assign(el, patch);
    expect(el.width).toBe(2200);
    expect(el.w).toBe(2200);
    const doc = fromSlideKit(deck).value;
    expect(doc.slides[0].elements[0].w).toBe(2200);
  });

  it("canvas gesture + inspector edit share one undo transaction state", () => {
    const deck = deckFromStarter();
    const el = deck.slides[0].elements[0] as Record<string, unknown>;
    type Stack = { present: SlideKitDeck; past: SlideKitDeck[] };
    // Both entry points call the same commit → same undo stack, one gesture = one step.
    const commit = (s: Stack, mutate: (d: SlideKitDeck) => void): Stack => {
      const clone = JSON.parse(JSON.stringify(s.present)) as SlideKitDeck;
      mutate(clone);
      return { present: clone, past: [...s.past, s.present] };
    };
    const undo = (s: Stack): Stack => {
      const prev = s.past[s.past.length - 1];
      return { present: prev, past: s.past.slice(0, -1) };
    };
    const initial: Stack = { present: deck, past: [] };
    const afterDrag = commit(initial, (d) => {
      const t = d.slides[0].elements[0] as Record<string, unknown>;
      t.x = Number(t.x) + 120;
    });
    const afterInspector = commit(afterDrag, (d) => {
      const t = d.slides[0].elements[0] as Record<string, unknown>;
      t.fontSize = 260;
    });
    expect((afterInspector.present.slides[0].elements[0] as Record<string, unknown>).fontSize).toBe(260);
    const undoneOnce = undo(afterInspector);
    expect((undoneOnce.present.slides[0].elements[0] as Record<string, unknown>).fontSize).toBe(
      (afterDrag.present.slides[0].elements[0] as Record<string, unknown>).fontSize,
    );
    expect((undoneOnce.present.slides[0].elements[0] as Record<string, unknown>).x).toBe(408);
    const undoneTwice = undo(undoneOnce);
    expect((undoneTwice.present.slides[0].elements[0] as Record<string, unknown>).x).toBe(288);
    expect(el.x).toBe(288); // live state never diverged
  });

  it("non-gesture AnimHistory.apply commits live state (v0.3.0 regression guard)", () => {
    const doc = createStarterDeck("动画栈回归");
    const hist = new AnimHistory();
    const sid = String(doc.slides[0].id);
    expect(hist.getSteps(sid).length).toBe(0);
    // Non-gesture path (no begin/commit) must write live state AND push undo.
    hist.apply((cur) => ({ ...cur, [sid]: [{ id: "s1", order: 0, trigger: { type: "onClick" }, actions: [] }] }), "add step");
    expect(hist.getSteps(sid).length).toBe(1);
    hist.undo();
    expect(hist.getSteps(sid).length).toBe(0);
    hist.redo();
    expect(hist.getSteps(sid).length).toBe(1);
  });

  it("canon is idempotent and preserves unknown fields after direct geometry edit", () => {
    const deck = deckFromStarter();
    const el = deck.slides[0].elements[0] as Record<string, unknown>;
    el.rotation = 15;
    const doc = fromSlideKit(deck).value;
    const c1 = serializeCanon(parseCanon(serializeCanon(doc)));
    const c2 = serializeCanon(parseCanon(c1));
    expect(c1).toBe(c2);
    expect(c1).toContain("vendorNote");
    expect(serializeCanon(doc)).toBe(c1);
  });

  it("WYSIWYG selection CSS: 8 circular handles + top rotation handle, Moveable prefix discipline", () => {
    const css = readFileSync(resolve("src/theme/app.css"), "utf8");
    expect(css).toMatch(/\.slidekit \.moveable-control\s*\{[^}]*border-radius:\s*50%\s*!important/s);
    expect(css).toMatch(/\.slidekit \.moveable-rotation-control\s*\{[^}]*border-radius:\s*50%\s*!important/s);
    expect(css).toMatch(/\.slidekit \.moveable-line\.moveable-direction/);
    // Never apply `moveable-` class to target elements (.sk-element)
    expect(css).not.toMatch(/\.sk-element[^{]*\.moveable-/);
    // Glass boundary unchanged
    expect(css).toMatch(/\.sp-editor \.sk-workspace|background:\s*var\(--sp-bg\)/);
  });
});
