/**
 * Canonical serialization (`spctl canon`).
 *
 * Contract (docs/format.md):
 * - fixed key order (alphabetical, recursive rebuild);
 * - steps sorted by `order` (stable; elements/actions keep array order —
 *   element order IS z-order and action order IS timeline order);
 * - fields equal to their defaults are omitted; `normalize` restores them
 *   on parse, so round trips are lossless;
 * - every `<` in the output text is escaped to `\u003c` (embedding-safe).
 *
 * canon(canon(x)) is byte-identical (idempotent) and
 * parse(canon(parse(x))) deep-equals parse(x).
 *
 * Note: v1 has no keyframe arrays yet (animation runtime is out of scope);
 * when introduced, keyframes will sort by `time` here as well.
 */

import {
  DEFAULTS,
  ELEMENT_TYPES,
  normalize,
  type PpjsDoc,
} from "./model";

/** Strip default-valued fields from a normalized doc, recursively. */
function stripDefaults(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => stripDefaults(v));
  if (value === null || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isDefaultValue(k, v, obj)) continue;
    out[k] = stripDefaults(v);
  }
  return out;
}

function isDefaultValue(key: string, v: unknown, owner: Record<string, unknown>): boolean {
  const t = owner.type;
  const isElement = typeof t === "string" && ELEMENT_TYPES.includes(t);
  const isAction = typeof t === "string" && ["fadeIn", "fadeOut", "move", "wait", "parallel", "sequence"].includes(t);
  if (isElement) {
    if (key === "rotation" && v === DEFAULTS.rotation) return true;
    if (key === "opacity" && v === DEFAULTS.opacity) return true;
    if (key === "radius" && v === DEFAULTS.radius) return true;
    if ((t === "image" || t === "media") && key === "fit" && v === DEFAULTS.fit) return true;
    if (t === "text") {
      if (key === "fontWeight" && v === DEFAULTS.fontWeight) return true;
      if (key === "align" && v === DEFAULTS.align) return true;
      if (key === "valign" && v === DEFAULTS.valign) return true;
      if (key === "lineHeight" && v === DEFAULTS.lineHeight) return true;
    }
    if (t === "table" && key === "header" && v === DEFAULTS.tableHeader) return true;
    if (t === "media") {
      if (key === "controls" && v === DEFAULTS.mediaControls) return true;
      if (key === "autoplay" && v === DEFAULTS.mediaAutoplay) return true;
      if (key === "loop" && v === DEFAULTS.mediaLoop) return true;
      if (key === "muted" && v === DEFAULTS.mediaMuted) return true;
    }
  }
  if (isAction) {
    if (key === "delayMs" && v === DEFAULTS.delayMs) return true;
    if (key === "easing" && v === DEFAULTS.easing) return true;
    if (t === "fadeIn" && key === "kind" && v === DEFAULTS.fadeInKind) return true;
  }
  // Nested presentation defaults (owner.type is undefined on style/cell objects):
  // "zebra" only exists on table style, "bold" only on table cells.
  // v0.4.0 motion layer: an empty facts map is the default (absent = {}).
  if (key === "motionFacts" && typeof v === "object" && v !== null && Object.keys(v).length === 0) return true;
  if (key === "zebra" && v === DEFAULTS.tableZebra) return true;
  if (key === "bold" && v === false) return true;
  return false;
}

/** Sort steps by `order` inside each slide (stable, in place on a copy). */
function sortSteps(doc: PpjsDoc): PpjsDoc {
  const copy: PpjsDoc = {
    ...doc,
    slides: doc.slides.map((s) => ({
      ...s,
      steps: s.steps ? [...s.steps].sort((a, b) => a.order - b.order) : s.steps,
    })),
  };
  return copy;
}

/** Rebuild with alphabetically sorted keys (recursive, deterministic). */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value === null || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) out[k] = sortedKeys(obj[k]);
  return out;
}

/**
 * Canonical text form of a document: defaults stripped, steps sorted,
 * keys alphabetized, `<` escaped to `\u003c`, 2-space indent.
 * `<` only ever appears inside JSON string literals, so a whole-text
 * replacement is safe and preserves the parsed value exactly.
 */
export function serializeCanon(doc: PpjsDoc): string {
  const normalized = normalize(doc);
  const stripped = stripDefaults(sortSteps(normalized));
  const sorted = sortedKeys(stripped);
  return JSON.stringify(sorted, null, 2).replace(/</g, "\\u003c");
}

/** Parse canonical (or any) .ppjs text into a normalized document. */
export function parseCanon(text: string): PpjsDoc {
  return normalize(JSON.parse(text));
}
