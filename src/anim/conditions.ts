/**
 * Pure-data condition evaluation and motion-token resolution (v0.4.0).
 *
 * Conditions (`when`) are JSON-only discriminated unions — no functions, no
 * executable code. Evaluation is deterministic: the seeded `random` branch
 * uses mulberry32 keyed by FNV-1a hash of the node's canonical path + doc
 * seed, adapted from Motionary's `createSeededRandom` / `resolveRandom`
 * (HarrisonCN/Motionary, MIT, src/components/timeline/editor/format.ts) so
 * that the same document + seed yields the same schedule regardless of
 * evaluation order.
 *
 * Token references ("motion.fast") are resolved by `resolveTiming` against
 * the deck-level motionTokens map; the stored form keeps the reference (one
 * place to change the whole deck), the kernel expands it at schedule time.
 */

import type { CondExpr, MotionTokens } from "../model";

/** mulberry32 PRNG — adapted from Motionary (MIT), uint32 state, [0,1) output. */
export function createSeededRandom(seed = 1): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash of a string, mixed with the seed. */
function hash(s: string, seed: number): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

export interface CondEnv {
  /** Deck-level motionFacts map (never undefined; {} by default). */
  facts: Record<string, boolean | number | string>;
  /** Doc motionSeed (default 1). */
  seed: number;
  /** Canonical node path — the random-op key, so results are order-independent. */
  key: string;
}

function compare(a: boolean | number | string | undefined, op: string, b: boolean | number | string): boolean {
  if (a === undefined) return op === "ne";
  if (typeof a === "boolean" || typeof b === "boolean") {
    const x = a === true || a === "true" || a === 1;
    const y = b === true || b === "true" || b === 1;
    return op === "eq" ? x === y : op === "ne" ? x !== y : false;
  }
  const x = typeof a === "number" ? a : Number(a);
  const y = typeof b === "number" ? b : Number(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return op === "ne" ? String(a) !== String(b) : op === "eq" ? String(a) === String(b) : false;
  switch (op) {
    case "eq":
      return x === y;
    case "ne":
      return x !== y;
    case "gt":
      return x > y;
    case "gte":
      return x >= y;
    case "lt":
      return x < y;
    case "lte":
      return x <= y;
    default:
      return false;
  }
}

/** Evaluate a condition expression. Pure: same env ⇒ same result. */
export function evaluateCond(c: CondExpr, env: CondEnv): boolean {
  switch (c.op) {
    case "eq":
    case "ne":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
      return compare(env.facts[c.key], c.op, c.value);
    case "exists":
      return env.facts[c.key] !== undefined;
    case "random": {
      const rnd = createSeededRandom(hash(env.key, env.seed));
      return rnd() < c.p;
    }
    case "all":
      return c.of.every((sub) => evaluateCond(sub, env));
    case "any":
      return c.of.some((sub) => evaluateCond(sub, env));
    case "not":
      return !evaluateCond(c.of, env);
    default:
      return false;
  }
}

const TOKEN_REF = /^motion\.[A-Za-z0-9_-]+$/;

export function isTokenRef(v: unknown): v is string {
  return typeof v === "string" && TOKEN_REF.test(v);
}

/**
 * Resolve a durationMs/delayMs value: numbers pass through; "motion.x"
 * references resolve against the deck tokens; a missing token yields the
 * fallback (callers pass DEFAULTS and report a lint problem separately).
 */
export function resolveTiming(
  v: number | string | undefined,
  tokens: MotionTokens | undefined,
  fallback: number,
): number {
  if (v === undefined) return fallback;
  if (typeof v === "number") return v;
  if (!isTokenRef(v)) return fallback;
  const key = v.slice("motion.".length);
  const t = tokens?.[key];
  return typeof t === "number" && t >= 0 ? t : fallback;
}

/** True when a token reference points at a key the deck does not define. */
export function tokenMissing(v: unknown, tokens: MotionTokens | undefined): boolean {
  if (!isTokenRef(v)) return false;
  const t = tokens?.[v.slice("motion.".length)];
  return !(typeof t === "number" && t >= 0);
}
