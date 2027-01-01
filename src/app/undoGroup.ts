/**
 * v0.6.0 Step 0: single-step undo/redo transaction for "new slide + placeholders".
 *
 * SlideKit's public editor facade commits addSlide and addElement separately,
 * each with history group = null. Without an application-level compound
 * transaction, Ctrl+Z after Ctrl+M only removes the placeholder elements and
 * leaves an empty slide behind. This module groups those atomic commits into
 * one logical undo/redo step without touching SlideKit internals or .ppjs schema.
 */

export interface DocFingerprint {
  slides: Array<{ id: string; elements: string[] }>;
}

export interface CompoundTx {
  undoSteps: number;
  redoSteps: number;
  before: DocFingerprint;
  after: DocFingerprint;
}

export function fingerprintDeck(deck: {
  slides: Array<{ id: string; elements?: Array<{ id: string }> }>;
}): DocFingerprint {
  return {
    slides: deck.slides.map((s) => ({
      id: String(s.id),
      elements: (s.elements ?? []).map((e) => String(e.id)),
    })),
  };
}

export function sameFingerprint(a: DocFingerprint, b: DocFingerprint): boolean {
  if (a.slides.length !== b.slides.length) return false;
  for (let i = 0; i < a.slides.length; i++) {
    const x = a.slides[i];
    const y = b.slides[i];
    if (x.id !== y.id || x.elements.length !== y.elements.length) return false;
    for (let j = 0; j < x.elements.length; j++) {
      if (x.elements[j] !== y.elements[j]) return false;
    }
  }
  return true;
}

export function makeCompoundTx(
  before: DocFingerprint,
  after: DocFingerprint,
  steps: number,
): CompoundTx {
  return { undoSteps: Math.max(1, steps), redoSteps: 0, before, after };
}

/**
 * Consume one logical undo. Performs at most `tx.undoSteps` atomic undos and
 * stops as soon as the document fingerprint matches the pre-transaction state.
 * Returns the mirrored redo transaction, or null when the marker is spent.
 */
export function runCompoundUndo(
  tx: CompoundTx,
  undo: () => void,
  current: () => DocFingerprint,
): CompoundTx | null {
  if (tx.undoSteps < 1) return null;
  let performed = 0;
  let matched = false;
  for (let i = 0; i < tx.undoSteps; i++) {
    undo();
    performed++;
    if (sameFingerprint(current(), tx.before)) {
      matched = true;
      break;
    }
  }
  if (!matched) return null;
  return { undoSteps: 0, redoSteps: performed, before: tx.before, after: tx.after };
}

/**
 * Consume one logical redo, mirrored to runCompoundUndo.
 */
export function runCompoundRedo(
  tx: CompoundTx,
  redo: () => void,
  current: () => DocFingerprint,
): CompoundTx | null {
  if (tx.redoSteps < 1) return null;
  let performed = 0;
  let matched = false;
  for (let i = 0; i < tx.redoSteps; i++) {
    redo();
    performed++;
    if (sameFingerprint(current(), tx.after)) {
      matched = true;
      break;
    }
  }
  if (!matched) return null;
  return { undoSteps: performed, redoSteps: 0, before: tx.before, after: tx.after };
}
