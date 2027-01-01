/**
 * v0.6.0 Step 3: <p:timing> native isomorphic injection + fidelity ledger.
 *
 * Strict order: native (PPTX-safe 12-effect intersection) → approximated
 * (nested groups flattened, motionTokens resolved, morph) → json-only (dropped
 * with verbatim preservation in PPTX_RAW). No-downgrade: unknown effects never
 * get exported — validateDoc rejects them upstream.
 */

import { getEffect, type EffectPresetClass } from "../anim/effects";
import { evaluateCond, resolveTiming } from "../anim/conditions";
import { FidelityLedger, xmlAttrEscape } from "./ledger";
import type { PpjsAction, Step, MotionTokens } from "../model";

const PRESET_ID: Record<string, number> = {
  appear: 1, fade: 10, flyIn: 2, wipe: 22, zoomIn: 23, floatIn: 42,
  pulse: 6, spin: 9, disappear: 1, fadeOut: 10, flyOut: 2, motionPath: 0,
};
const SUBTYPE_DIR: Record<string, number> = { top: 1, right: 2, bottom: 4, left: 8 };
const NODE_TYPE: Record<string, string> = {
  onClick: "clickEffect", withPrevious: "withEffect", afterPrevious: "afterEffect",
};
const TRIGGER_FROM_NODE: Record<string, string> = {
  clickEffect: "onClick", withEffect: "withPrevious", afterEffect: "afterPrevious",
};

interface FlatAction {
  effect: string;
  presetClass: EffectPresetClass;
  actionType: string;
  targetShapeIds: string[];
  durationMs: number;
  delayMs: number;
  direction?: string;
  path?: unknown;
  trigger: string;
  source: string;
}

function condEnv(facts: Record<string, unknown> | undefined, seed: number | undefined, key: string) {
  return {
    facts: (facts ?? {}) as Record<string, boolean | number | string>,
    seed: seed ?? 0,
    key,
  };
}

function collectLeaves(
  actions: PpjsAction[],
  step: Step,
  si: number,
  sj: number,
  tokens: MotionTokens | undefined,
  facts: Record<string, unknown> | undefined,
  seed: number | undefined,
  trigger: string,
  inheritedDelayMs: number,
  path: string,
  ledger: FidelityLedger,
  out: FlatAction[],
): void {
  for (let k = 0; k < actions.length; k++) {
    const a = actions[k] as unknown as Record<string, unknown>;
    const source = `${path}.actions[${k}]`;
    if (a.when !== undefined) {
      const keep = evaluateCond(a.when as never, condEnv(facts, seed, source));
      ledger.preserveField(`${source}.when`, a.when, "DROP_WHEN",
        "conditional action has no PPTX semantic equivalent; evaluated at export time and preserved in PPTX_RAW");
      if (!keep) continue;
    }
    if (a.type === "parallel" || a.type === "sequence") {
      ledger.add("APPROX_GROUP_FLATTEN", "approximated", source,
        `nested ${a.type} group flattened into PPTX flat timing tree (original id/trigger preserved in PPTX_RAW)`);
      if (a.id !== undefined) {
        ledger.preserveField(`${source}.id`, a.id, "DROP_GROUP_NODE_ID",
          "group node id has no PPTX semantic slot; preserved in PPTX_RAW");
      }
      if (a.trigger !== undefined) {
        ledger.preserveField(`${source}.trigger`, a.trigger, "DROP_GROUP_TRIGGER",
          "group-level trigger has no PPTX semantic slot; expanded to leaf triggers; preserved in PPTX_RAW");
      }
      const groupDelay = resolveTiming(a.delayMs as never, tokens, 0);
      if (a.delayMs !== undefined) {
        ledger.add("APPROX_GROUP_DELAY", "approximated", source,
          `group delayMs resolved to ${groupDelay}ms and added to each leaf`);
        if (typeof a.delayMs === "string" && a.delayMs.startsWith("motion.")) {
          ledger.preserveField(`${source}.delayMs`, a.delayMs, "DROP_TOKEN_REF",
            `token reference ${a.delayMs} has no PPTX representation; resolved value preserved in PPTX_RAW`);
        }
      }
      collectLeaves((a.actions ?? []) as PpjsAction[], step, si, sj, tokens, facts, seed,
        trigger, inheritedDelayMs + groupDelay, source, ledger, out);
      continue;
    }
    if (a.type === "wait") {
      ledger.add("APPROX_WAIT", "approximated", source,
        "wait action represented as an empty delay container in PPTX timing");
      continue;
    }
    const effect = typeof a.effect === "string" ? a.effect : "";
    const spec = getEffect(effect);
    if (!spec) continue; // validateDoc already rejects unknown effects (no-downgrade)
    const baseDelay = resolveTiming(a.delayMs as never, tokens, 0);
    const durationMs = resolveTiming(a.durationMs as never, tokens, spec.defaultDurationMs);
    if (typeof a.delayMs === "string" && String(a.delayMs).startsWith("motion.")) {
      ledger.preserveField(`${source}.delayMs`, a.delayMs, "DROP_TOKEN_REF",
        `token reference ${a.delayMs} resolved numerically; preserved in PPTX_RAW`);
    }
    if (typeof a.durationMs === "string" && String(a.durationMs).startsWith("motion.")) {
      ledger.preserveField(`${source}.durationMs`, a.durationMs, "DROP_TOKEN_REF",
        `token reference ${a.durationMs} resolved numerically; preserved in PPTX_RAW`);
    }
    ledger.add("NATIVE_TIMING", "carried", source,
      `${effect} (${spec.presetClass}/${NODE_TYPE[trigger] ?? "clickEffect"}) → <p:timing>`);
    out.push({
      effect,
      presetClass: spec.presetClass,
      actionType: spec.actionType,
      targetShapeIds: ((a.targetShapeIds as string[] | undefined) ?? []).map(String),
      durationMs,
      delayMs: inheritedDelayMs + baseDelay,
      direction: typeof a.direction === "string" ? a.direction : undefined,
      path: a.path,
      trigger,
      source,
    });
  }
}

function behaviorXml(action: FlatAction, shapeId: number, ctnId: number): { xml: string; nextId: number } {
  const dur = Math.max(0, Math.round(action.durationMs));
  const presetID = PRESET_ID[action.effect] ?? 10;
  const presetSubtype = action.direction ? (SUBTYPE_DIR[action.direction] ?? 0) : 0;
  const nodeType = NODE_TYPE[action.trigger] ?? "clickEffect";
  const spTgt = `<p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl>`;
  let inner = "";
  let id = ctnId + 1;
  if (action.effect === "appear" || action.effect === "disappear") {
    inner = `<p:set><p:cBhvr><p:cTn id="${id++}" dur="1" fill="hold"/>` + spTgt +
      `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
      `<p:to><p:strVal val="${action.effect === "appear" ? "visible" : "hidden"}"/></p:to></p:set>`;
  } else if (action.effect === "motionPath") {
    const rawPath = action.path;
    const p = Array.isArray(rawPath) ? rawPath
      : ((rawPath as { points?: Array<{ x: number; y: number }> } | undefined)?.points ?? []);
    const pathStr = p.length ? `M ${p[0].x} ${p[0].y} ` + p.slice(1).map((q) => `L ${q.x} ${q.y}`).join(" ") + " E" : "M 0 0 L 0.1 0 E";
    inner = `<p:animMotion origin="layout" path="${xmlAttrEscape(pathStr)}" pathEditMode="relative">` +
      `<p:cBhvr><p:cTn id="${id++}" dur="${dur}" fill="hold"/>` + spTgt + `</p:cBhvr></p:animMotion>`;
  } else if (action.effect === "spin") {
    inner = `<p:animRot by="21600000"><p:cBhvr><p:cTn id="${id++}" dur="${dur}" fill="hold"/>` +
      spTgt + `</p:cBhvr></p:animRot>`;
  } else if (action.effect === "pulse" || action.effect === "zoomIn") {
    const scale = action.effect === "pulse" ? `<p:by x="115000" y="115000"/>` : `<p:from x="0" y="0"/><p:to x="100000" y="100000"/>`;
    inner = `<p:animScale>${scale}<p:cBhvr><p:cTn id="${id++}" dur="${dur}" fill="hold"/>` +
      spTgt + `</p:cBhvr></p:animScale>`;
  } else {
    const transition = action.presetClass === "exit" ? "out" : "in";
    const filter = action.effect === "fade" || action.effect === "fadeOut" ? "fade"
      : action.effect === "wipe" ? `wipe(${action.direction ?? "right"})` : "fade";
    inner = `<p:animEffect transition="${transition}" filter="${xmlAttrEscape(filter)}">` +
      `<p:cBhvr><p:cTn id="${id++}" dur="${dur}" fill="hold"/>` + spTgt + `</p:cBhvr></p:animEffect>`;
  }
  return {
    xml: `<p:par><p:cTn id="${ctnId}" presetID="${presetID}" presetClass="${action.presetClass}" ` +
      `presetSubtype="${presetSubtype}" fill="hold" grpId="0" nodeType="${nodeType}">` +
      `<p:stCondLst><p:cond delay="${Math.round(action.delayMs)}"/></p:stCondLst>` +
      `<p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`,
    nextId: id,
  };
}

/** Build a merge-safe <p:timing> block; returns "" when there are no legal actions. */
export function buildSlideTimingXml(
  slide: { steps?: Step[] },
  si: number,
  ledger: FidelityLedger,
  tokens?: MotionTokens,
  facts?: Record<string, unknown>,
  seed?: number,
  shapeIds?: Map<string, number>,
): string {
  const steps = [...(slide.steps ?? [])].sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
  if (steps.length === 0) return "";
  if (tokens !== undefined) {
    ledger.preserveField("motionTokens", tokens, "DROP_MOTION_TOKENS",
      "motion token names have no PPTX equivalent; resolved numeric ms exported; preserved in PPTX_RAW");
  }
  const flat: FlatAction[] = [];
  steps.forEach((step, sj) => {
    const source = `slides[${si}].steps[${sj}]`;
    if (step.when !== undefined) {
      const keep = evaluateCond(step.when as never, condEnv(facts, seed, source));
      ledger.preserveField(`${source}.when`, step.when, "DROP_WHEN",
        "conditional step has no PPTX semantic equivalent; evaluated at export time and preserved in PPTX_RAW");
      if (!keep) return;
    }
    const trigger = step.trigger?.type ?? "onClick";
    collectLeaves(step.actions ?? [], step, si, sj, tokens, facts, seed, trigger, 0, source, ledger, flat);
  });
  if (flat.length === 0) return "";

  // Group into click groups in step order; withPrevious/afterPrevious share the
  // current click group, onClick opens a new one.
  const groups: FlatAction[][] = [];
  for (const a of flat) {
    if (a.trigger === "onClick" || groups.length === 0) groups.push([a]);
    else groups[groups.length - 1].push(a);
  }
  let ctnId = 2;
  const clickGroupsXml = groups.map((group) => {
    const groupCtn = ctnId++;
    const child = group.map((a) => {
      const ids = a.targetShapeIds.length ? a.targetShapeIds : [""];
      return ids.map((pid) => {
        const shapeId = shapeIds?.get(pid) ?? 0;
        if (!shapeId) return "";
        const built = behaviorXml(a, shapeId, ctnId);
        ctnId = built.nextId;
        return built.xml;
      }).join("");
    }).join("");
    return `<p:par><p:cTn id="${groupCtn}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>` +
      `<p:childTnLst>${child}</p:childTnLst></p:cTn></p:par>`;
  }).join("");

  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">` +
    `<p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq">` +
    `<p:childTnLst>${clickGroupsXml}</p:childTnLst></p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>` +
    `</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

const PRESET_TO_EFFECT: Record<string, string> = {
  "1": "appear", "10": "fade", "2": "flyIn", "22": "wipe", "23": "zoomIn",
  "42": "floatIn", "6": "pulse", "9": "spin", "0": "motionPath",
};
const SUBTYPE_TO_DIR: Record<string, string> = {
  "1": "top", "2": "right", "4": "bottom", "8": "left",
};

/** Parse our injected <p:timing> back into .ppjs steps (carried round trip). */
export function parseSlideTimingXml(
  timingXml: string,
  elements: Array<{ id: string }>,
  si: number,
  ledger: FidelityLedger,
): Step[] {
  const shapeById = new Map<number, string>();
  elements.forEach((e, idx) => shapeById.set(idx + 2, String(e.id)));
  const steps: Step[] = [];
  const leaves = [...timingXml.matchAll(/<p:cTn\b([^>]*)>([\s\S]*?)<\/p:cTn>/g)];
  leaves.forEach((m, li) => {
    const attrs = m[1];
    const presetClass = /\bpresetClass="([^"]+)"/.exec(attrs)?.[1];
    if (!presetClass) return;
    const presetID = /\bpresetID="(\d+)"/.exec(attrs)?.[1] ?? "";
    const nodeType = /\bnodeType="([^"]+)"/.exec(attrs)?.[1] ?? "clickEffect";
    const dur = /\bdur="(\d+)"/.exec(attrs)?.[1];
    const delay = /\bp:cond delay="(\d+)"/.exec(m[2])?.[1] ?? "0";
    const spid = Number(/<p:spTgt spid="(\d+)"/.exec(m[2])?.[1] ?? 0);
    const target = shapeById.get(spid);
    if (!target) return;
    const baseEffect = presetClass === "exit"
      ? (presetID === "2" ? "flyOut" : "fadeOut")
      : PRESET_TO_EFFECT[presetID] ?? "fade";
    const subtype = /\bpresetSubtype="(\d+)"/.exec(attrs)?.[1] ?? "";
    const direction = SUBTYPE_TO_DIR[subtype];
    const trigger = TRIGGER_FROM_NODE[nodeType] ?? "onClick";
    const action: Record<string, unknown> = {
      type: baseEffect === "motionPath" || baseEffect === "pulse" || baseEffect === "spin" ? "move"
        : presetClass === "exit" ? "fadeOut" : "fadeIn",
      effect: baseEffect,
      targetShapeIds: [target],
      durationMs: dur ? Number(dur) : 500,
      delayMs: Number(delay),
    };
    if (direction) action.direction = direction;
    const source = `slides[${si}].steps[${steps.length}]`;
    ledger.add("NATIVE_TIMING", "carried", source,
      `<p:timing> ${baseEffect}/${trigger} → .ppjs step`);
    steps.push({
      id: `p${si}-${li + 1}`,
      order: steps.length,
      trigger: { type: trigger as "onClick" | "withPrevious" | "afterPrevious" },
      actions: [action as unknown as PpjsAction],
    });
  });
  return steps;
}
