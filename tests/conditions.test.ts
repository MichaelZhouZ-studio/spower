/**
 * v0.4.0 motion-layer unit tests: pure-data conditions (deterministic,
 * order-independent seeded random), token resolution, validation paths.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateDoc } from "../src/validate";
import { parseCanon, serializeCanon } from "../src/canon";
import { createSeededRandom, evaluateCond, resolveTiming, isTokenRef, tokenMissing } from "../src/anim/conditions";
import type { CondExpr } from "../src/model";

describe("conditions (v0.4.0)", () => {
  const env = (over: Partial<Parameters<typeof evaluateCond>[1]> = {}) => ({
    facts: { variant: "A", visited: true, n: 3 },
    seed: 42,
    key: "slides[0].steps[1].actions[0]",
    ...over,
  });

  it("comparison ops are pure", () => {
    expect(evaluateCond({ op: "eq", key: "variant", value: "A" } as CondExpr, env())).toBe(true);
    expect(evaluateCond({ op: "ne", key: "variant", value: "B" } as CondExpr, env())).toBe(true);
    expect(evaluateCond({ op: "gt", key: "n", value: 2 } as CondExpr, env())).toBe(true);
    expect(evaluateCond({ op: "lte", key: "n", value: 3 } as CondExpr, env())).toBe(true);
    expect(evaluateCond({ op: "eq", key: "missing", value: 1 } as CondExpr, env())).toBe(false);
    expect(evaluateCond({ op: "exists", key: "visited" } as CondExpr, env())).toBe(true);
    expect(evaluateCond({ op: "exists", key: "nope" } as CondExpr, env())).toBe(false);
  });

  it("all/any/not compose", () => {
    const c: CondExpr = { op: "all", of: [{ op: "exists", key: "visited" }, { op: "not", of: { op: "eq", key: "variant", value: "C" } }] };
    expect(evaluateCond(c, env())).toBe(true);
    expect(evaluateCond({ op: "any", of: [{ op: "eq", key: "variant", value: "Z" }, { op: "eq", key: "n", value: 3 }] } as CondExpr, env())).toBe(true);
  });

  it("random op: same key + seed ⇒ same result regardless of call order", () => {
    const c = { op: "random", p: 0.5 } as CondExpr;
    const a1 = evaluateCond(c, env({ key: "node-a" }));
    const b1 = evaluateCond(c, env({ key: "node-b" }));
    // evaluate other nodes in between — results must not shift
    evaluateCond(c, env({ key: "noise-1" }));
    evaluateCond(c, env({ key: "noise-2" }));
    expect(evaluateCond(c, env({ key: "node-a" }))).toBe(a1);
    expect(evaluateCond(c, env({ key: "node-b" }))).toBe(b1);
    // different seeds can (statistically) differ; same seed always identical
    const a2 = evaluateCond(c, env({ key: "node-a", seed: 7 }));
    expect(evaluateCond(c, env({ key: "node-a", seed: 7 }))).toBe(a2);
  });

  it("mulberry32 is deterministic and in [0,1)", () => {
    const r = createSeededRandom(42);
    const seq = [r(), r(), r()];
    const r2 = createSeededRandom(42);
    expect([r2(), r2(), r2()]).toEqual(seq);
    for (const v of seq) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(1);
  });
});

describe("motion tokens (v0.4.0)", () => {
  const tokens = { fast: 300, normal: 600, stagger: 80 };

  it("numbers pass through; token refs resolve; missing fall back", () => {
    expect(resolveTiming(500, tokens, 600)).toBe(500);
    expect(resolveTiming(undefined, tokens, 600)).toBe(600);
    expect(resolveTiming("motion.fast", tokens, 600)).toBe(300);
    expect(resolveTiming("motion.stagger", tokens, 0)).toBe(80);
    expect(resolveTiming("motion.nope" as string, tokens, 600)).toBe(600);
    expect(resolveTiming("not-a-ref" as string, tokens, 600)).toBe(600);
  });

  it("token ref shape checks", () => {
    expect(isTokenRef("motion.fast")).toBe(true);
    expect(isTokenRef("motion.fast_2")).toBe(true);
    expect(isTokenRef("fast")).toBe(false);
    expect(isTokenRef("motion.")).toBe(false);
    expect(tokenMissing("motion.nope", tokens)).toBe(true);
    expect(tokenMissing("motion.fast", tokens)).toBe(false);
    expect(tokenMissing(500, tokens)).toBe(false);
  });
});

describe("v0.4.0 fixtures", () => {
  const load = (name: string) => JSON.parse(readFileSync(resolve(process.cwd(), "tests/fixtures", name), "utf8"));

  it("anim-nested validates clean (nested groups + tokens + when + morph)", () => {
    const issues = validateDoc(load("anim-nested.ppjs"));
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(issues.filter((i) => i.severity === "warning")).toEqual([]);
  });

  it("bad-deep-group reports the depth error with a full path", () => {
    const errs = validateDoc(load("bad-deep-group.ppjs")).filter((i) => i.severity === "error");
    expect(errs.length).toBe(1);
    expect((errs[0].path.match(/actions\[/g) || []).length).toBeGreaterThanOrEqual(9);
    expect(errs[0].message).toContain("deeper than 8");
  });

  it("bad-unknown-token reports the missing token reference", () => {
    const errs = validateDoc(load("bad-unknown-token.ppjs")).filter((i) => i.severity === "error");
    expect(errs.length).toBe(1);
    expect(errs[0].path).toBe("slides[0].steps[0].actions[0].durationMs");
  });

  it("bad-cond-op rejects executable-looking ops with a path", () => {
    const errs = validateDoc(load("bad-cond-op.ppjs")).filter((i) => i.severity === "error");
    expect(errs.length).toBe(1);
    expect(errs[0].path).toBe("slides[0].steps[0].when.op");
    expect(errs[0].message).toContain("exec");
  });

  it("bad-dup-group-id reports duplicate group node ids", () => {
    const errs = validateDoc(load("bad-dup-group-id.ppjs")).filter((i) => i.severity === "error");
    expect(errs.some((e) => e.message.includes('duplicate group node id "grp-x"'))).toBe(true);
  });

  it("anim-nested canon round trip: unknown fields and token refs survive byte-level", () => {
    const raw = load("anim-nested.ppjs");
    const c1 = serializeCanon(parseCanon(JSON.stringify(raw)));
    const c2 = serializeCanon(parseCanon(c1));
    expect(c2).toBe(c1); // canon idempotent (byte-level)
    const once = JSON.parse(c1);
    expect(once.slides[0].steps[0].vendorNote).toEqual({ preserved: true });
    expect(once.slides[0].steps[1].actions[0].delayMs).toBe("motion.fast");
    expect(once.slides[0].steps[1].actions[0].trigger).toEqual({ type: "afterPrevious" });
    expect(once.slides[0].transition).toEqual({ type: "morph", durationMs: 400 });
    expect(once.motionSeed).toBe(42);
    expect(once.motionTokens.stagger).toBe(80);
  });
});
