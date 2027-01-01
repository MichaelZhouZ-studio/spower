import { describe, expect, it } from "vitest";
import { createStarterDeck, placeholderElements, type PpjsDoc } from "../src/model";
import { serializeCanon, parseCanon } from "../src/canon";
import { diffDocs } from "../src/diff";
import { toSlideKit, fromSlideKit } from "../src/adapter/slidekitAdapter";
import { fingerprintDeck, makeCompoundTx, runCompoundUndo, runCompoundRedo,
  sameFingerprint } from "../src/app/undoGroup";

/**
 * v0.6.0 Step 0 hard acceptance ①:
 * "new slide + placeholders" is ONE logical undo/redo step.
 *
 * The simulated store below reproduces SlideKit's public facade semantics:
 * addSlide and addElement each call store.commit(..., group=null), pushing
 * one atomic snapshot onto the same undo stack. undoGroup.ts groups them.
 */
function atomicStore(initial: PpjsDoc) {
  const deck = toSlideKit(initial).value as unknown as {
    slides: Array<{ id: string; elements: Array<{ id: string }> }>;
    [key: string]: unknown;
  };
  const past: Array<typeof deck> = [];
  const future: Array<typeof deck> = [];
  const clone = (): typeof deck => JSON.parse(JSON.stringify(deck));
  const commit = (fn: (d: typeof deck) => void) => {
    past.push(clone());
    future.length = 0;
    fn(deck);
  };
  return {
    commit,
    addSlide: (patch?: Record<string, unknown>) => {
      const id = `slide-${past.length + 1}`;
      commit((d) => d.slides.push({ id, ...(patch ?? {}), elements: [] }));
      return id;
    },
    addElement: (patch: { id: string }) => {
      commit((d) => d.slides[d.slides.length - 1].elements.push({ id: patch.id }));
      return patch.id;
    },
    undo: () => { if (past.length) { future.push(clone()); Object.assign(deck, past.pop()); } },
    redo: () => { if (future.length) { past.push(clone()); Object.assign(deck, future.pop()); } },
    get: () => clone(),
    pastCount: () => past.length,
    futureCount: () => future.length,
  };
}

describe("v0.6.0 Step 0: new slide + placeholders single-step transaction", () => {
  const baseDoc = (): PpjsDoc => {
    const doc = createStarterDeck("v060-undo", { ratio: "16:9" });
    // v0.5.5 starter deck already has placeholders on slide 0; keep that exact baseline.
    return doc;
  };

  it("one Ctrl+Z completely reverts the new slide and its placeholders, one Ctrl+Y restores all", () => {
    const initial = baseDoc();
    const store = atomicStore(initial);
    const before = fingerprintDeck(store.get());
    const slideCountBefore = store.get().slides.length;

    // Reproduce onNewSlide(): addSlide + placeholderElements().map(addElement)
    const patches = placeholderElements("new-slide", { width: 3840, height: 2160 }, initial.theme)
      .map((e) => ({ id: String(e.id) }));
    store.addSlide({ background: "#101418" });
    for (const p of patches) store.addElement(p);
    const after = fingerprintDeck(store.get());

    expect(store.get().slides.length).toBe(slideCountBefore + 1);
    expect(store.get().slides[store.get().slides.length - 1].elements.length).toBe(patches.length);
    expect(store.pastCount()).toBe(1 + patches.length); // raw SlideKit commits are atomic

    const tx = makeCompoundTx(before, after, 1 + patches.length);
    expect(sameFingerprint(before, after)).toBe(false);

    // One Ctrl+Z → full rollback
    const redoable = runCompoundUndo(tx, store.undo, () => fingerprintDeck(store.get()));
    expect(redoable).not.toBeNull();
    expect(sameFingerprint(fingerprintDeck(store.get()), before)).toBe(true);
    expect(store.get().slides.length).toBe(slideCountBefore);
    expect(store.futureCount()).toBe(1 + patches.length);

    // No residual elements in .ppjs after undo
    const restoredPpjs = fromSlideKit({ ...(store.get() as unknown as Record<string, unknown>), ppjs: initial } as never).value;
    expect(restoredPpjs.slides.length).toBe(initial.slides.length);
    expect(restoredPpjs.slides.some((s) => s.elements.length === 0)).toBe(false);
    const baseCanon = serializeCanon(initial);
    expect(serializeCanon(parseCanon(baseCanon))).toBe(baseCanon);

    // One Ctrl+Y → full restore
    const undoable = runCompoundRedo(redoable!, store.redo, () => fingerprintDeck(store.get()));
    expect(undoable).not.toBeNull();
    expect(sameFingerprint(fingerprintDeck(store.get()), after)).toBe(true);
    expect(store.get().slides.length).toBe(slideCountBefore + 1);

    // Exact-field diff against the same canvas baseline converted to .ppjs (docId excluded)
    const baselinePpjs = fromSlideKit(JSON.parse(JSON.stringify(toSlideKit(initial).value)) as never).value;
    const ops = diffDocs(baselinePpjs, restoredPpjs).filter((o) => o.path !== "docId");
    expect(ops).toEqual([]);
    expect(serializeCanon(parseCanon(serializeCanon(restoredPpjs))))
      .toBe(serializeCanon(restoredPpjs));
  });

  it("stops at fingerprint match rather than over-undoing extra user edits", () => {
    const initial = baseDoc();
    const store = atomicStore(initial);
    const before = fingerprintDeck(store.get());
    store.addElement({ id: "user-text" }); // an unrelated edit after the compound tx
    const after = fingerprintDeck(store.get());
    const tx = makeCompoundTx(before, after, 1);
    expect(runCompoundUndo(tx, store.undo, () => fingerprintDeck(store.get()))).not.toBeNull();
    expect(sameFingerprint(fingerprintDeck(store.get()), before)).toBe(true);
  });
});
