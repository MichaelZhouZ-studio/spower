/**
 * Validation for spower/slides v1.
 *
 * Returns a list of issues carrying precise paths (e.g.
 * `slides[2].elements[1].fontSize`); never throws bare exceptions for
 * document problems. Severity: "error" (refuses save / nonzero exit) and
 * "warning" (e.g. 4K magnitude hints).
 */

import {
  RATIO_SIZES,
  ELEMENT_TYPES,
  isFiniteNumber,
  scaleOf,
  MAX_COND_DEPTH,
  MAX_GROUP_DEPTH,
  type MotionTokens,
  type PpjsElement,
  type PpjsAction,
  type Slide,
  type Step,
} from "./model";
import { EFFECTS } from "./anim/effects";
import { isLegalEasing } from "./anim/easings";
import { isTokenRef, tokenMissing } from "./anim/conditions";
import { validateFeatureDoc } from "./validateFeatures";

export type Severity = "error" | "warning";

export interface Issue {
  path: string;
  severity: Severity;
  message: string;
}

const TEXT_TAGS_ALLOWED = new Set(["b", "i", "u", "s", "code", "br", "span", "a"]);
const ACTION_TYPES = new Set(["fadeIn", "fadeOut", "move", "wait", "parallel", "sequence"]);
const TRIGGER_TYPES = new Set(["onClick", "withPrevious", "afterPrevious"]);

// v0.3.0 animation vocabulary (no-downgrade): unknown effect / trigger /
// easing / direction is REJECTED, never auto-replaced with a near match.
const EFFECT_BY_NAME = new Map(EFFECTS.map((s) => [s.effect, s]));
const WEB_ONLY_EFFECTS = new Set(EFFECTS.filter((s) => s.exportBehavior === "web-only").map((s) => s.effect));
/** Lint threshold: animations attached to a single element before warning. */
const ANIM_PER_ELEMENT_WARN = 8;
/** Hard cap: more than this many animations on one element is a schema error. */
const ANIM_PER_ELEMENT_ERR = 32;
const TRANSITION_TYPES = new Set(["none", "fade", "morph"]);

// 4K-magnitude floors (at scale = 1, i.e. height 2160), from docs/format.md.
const FONT_FLOOR_TITLE = 84;
const FONT_FLOOR_BODY = 42;
const FONT_FLOOR_NOTE = 30;

export function validateDoc(doc: unknown): Issue[] {
  const issues: Issue[] = [];
  const err = (path: string, message: string) => issues.push({ path, severity: "error", message });
  const warn = (path: string, message: string) => issues.push({ path, severity: "warning", message });

  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    err("", "document root must be a JSON object");
    return issues;
  }
  const d = doc as Record<string, unknown>;

  // --- identity header (invariant 1, 7) ---
  if (d.format !== "spower/slides") {
    err("format", `format must be "spower/slides", got ${JSON.stringify(d.format)}`);
  }
  if (d.version !== 1) {
    err("version", `version must be 1 (got ${JSON.stringify(d.version)}); validator refuses version updates and does not migrate`);
  }
  if (typeof d.docId !== "string" || d.docId.length === 0) {
    err("docId", "docId is required (minted at creation, never regenerated)");
  }

  // --- motion layer (v0.4.0, all optional / additive) ---
  const tokens = d.motionTokens as MotionTokens | undefined;
  if (tokens !== undefined) {
    if (tokens === null || typeof tokens !== "object" || Array.isArray(tokens)) {
      err("motionTokens", "motionTokens must be an object of named non-negative ms values");
    } else {
      for (const [k, v] of Object.entries(tokens)) {
        if (!isFiniteNumber(v) || (v as number) < 0) {
          err(`motionTokens.${k}`, "token values must be non-negative finite numbers (ms)");
        }
      }
    }
  }
  const facts = d.motionFacts as Record<string, unknown> | undefined;
  if (facts !== undefined) {
    if (facts === null || typeof facts !== "object" || Array.isArray(facts)) {
      err("motionFacts", "motionFacts must be an object (boolean | number | string values)");
    } else {
      for (const [k, v] of Object.entries(facts)) {
        if (typeof v !== "boolean" && !isFiniteNumber(v) && typeof v !== "string") {
          err(`motionFacts.${k}`, "fact values must be boolean | number | string (pure data, no functions)");
        }
      }
    }
  }
  if (d.motionSeed !== undefined && (!isFiniteNumber(d.motionSeed) || !Number.isInteger(d.motionSeed) || (d.motionSeed as number) < 0)) {
    err("motionSeed", "motionSeed must be a non-negative integer (seeded, reproducible condition evaluation)");
  }

  // --- ratio / size ---
  if (d.ratio !== "16:9" && d.ratio !== "4:3" && d.ratio !== "custom") {
    err("ratio", `ratio must be "16:9" | "4:3" | "custom", got ${JSON.stringify(d.ratio)}`);
  }
  const size = d.size as { width?: unknown; height?: unknown } | undefined;
  if (size !== undefined) {
    if (size === null || typeof size !== "object") {
      err("size", "size must be an object {width, height}");
    } else {
      const { width, height } = size;
      for (const [k, v] of [["width", width], ["height", height]] as const) {
        if (!isFiniteNumber(v) || !Number.isInteger(v) || v <= 0) {
          err(`size.${k}`, `must be a positive finite integer, got ${JSON.stringify(v)}`);
        }
      }
      if (d.ratio === "custom" && isFiniteNumber(width) && isFiniteNumber(height) && height > 0) {
        warn("size", `custom canvas scale = ${(height as number) / 2160}`);
      }
      if (
        (d.ratio === "16:9" || d.ratio === "4:3") &&
        isFiniteNumber(width) &&
        isFiniteNumber(height) &&
        (width !== RATIO_SIZES[d.ratio].width || height !== RATIO_SIZES[d.ratio].height)
      ) {
        warn(
          "size",
          `declared size ${width}x${height} differs from the ${d.ratio} 4K default ${RATIO_SIZES[d.ratio].width}x${RATIO_SIZES[d.ratio].height}; the declared value wins (linear scaling only)`,
        );
      }
    }
  } else if (d.ratio === "custom") {
    err("size", 'ratio "custom" requires an explicit size {width, height}');
  }

  // --- slides ---
  if (!Array.isArray(d.slides)) {
    err("slides", "slides must be an array");
    return issues;
  }
  const slideIds = new Set<string>();
  const slideIdSeen = new Map<string, number>();
  (d.slides as unknown[]).forEach((s, i) => {
    if (s !== null && typeof s === "object" && !Array.isArray(s)) {
      const id = (s as { id?: unknown }).id;
      if (typeof id === "string") {
        if (slideIdSeen.has(id)) {
          err(`slides[${i}].id`, `duplicate slide id "${id}" (first seen at slides[${slideIdSeen.get(id)}])`);
        } else {
          slideIdSeen.set(id, i);
        }
        slideIds.add(id);
      }
    }
  });

  (d.slides as unknown[]).forEach((s, i) => {
    validateSlide(s, `slides[${i}]`, { err, warn }, slideIds, d);
  });

  // v0.7.0 additive fields (optional; precise paths; unknown fields still tolerated)
  validateFeatureDoc(d, err);

  return issues;
}

interface Sink {
  err: (path: string, message: string) => void;
  warn: (path: string, message: string) => void;
}

function validateSlide(s: unknown, basePath: string, sink: Sink, slideIds: Set<string>, doc: Record<string, unknown>): void {
  const { err, warn } = sink;
  if (s === null || typeof s !== "object" || Array.isArray(s)) {
    err(basePath, "slide must be an object");
    return;
  }
  const slide = s as Slide & Record<string, unknown>;
  if (typeof slide.id !== "string" || slide.id.length === 0) {
    err(`${basePath}.id`, "slide id is required");
  }

  // scale for 4K magnitude checks
  const size = doc.size as { width?: unknown; height?: unknown } | undefined;
  const height = size && isFiniteNumber(size.height) ? size.height : 2160;
  const scale = scaleOf({ width: 0, height });

  // --- elements ---
  if (!Array.isArray(slide.elements)) {
    err(`${basePath}.elements`, "elements must be an array");
    return;
  }
  const elIds = new Set<string>();
  const elTypes = new Map<string, string>();
  slide.elements.forEach((el, j) => {
    const p = `${basePath}.elements[${j}]`;
    if (el === null || typeof el !== "object" || Array.isArray(el)) {
      err(p, "element must be an object");
      return;
    }
    const e = el as PpjsElement & Record<string, unknown>;
    if (typeof e.id !== "string" || e.id.length === 0) {
      err(`${p}.id`, "element id is required");
    } else if (elIds.has(e.id)) {
      err(`${p}.id`, `duplicate element id "${e.id}" within this slide (same id across slides is allowed: morph continuity)`);
    } else {
      elIds.add(e.id);
      elTypes.set(e.id, String(e.type));
    }
    if (typeof e.type !== "string" || !ELEMENT_TYPES.includes(e.type)) {
      err(`${p}.type`, `element type must be one of ${ELEMENT_TYPES.join(" | ")}, got ${JSON.stringify(e.type)}`);
    }
    for (const k of ["x", "y"] as const) {
      if (!isFiniteNumber(e[k])) err(`${p}.${k}`, "must be a finite number");
    }
    for (const k of ["w", "h"] as const) {
      if (!isFiniteNumber(e[k]) || (e[k] as number) <= 0) err(`${p}.${k}`, "must be a positive finite number");
    }
    if (e.type === "text") {
      if (typeof e.html !== "string") {
        err(`${p}.html`, "text element requires html string");
      } else {
        validateTextHtml(e.html, `${p}.html`, err);
      }
      if (e.fontSize !== undefined && (!isFiniteNumber(e.fontSize) || e.fontSize <= 0)) {
        err(`${p}.fontSize`, "must be a positive finite number");
      }
      checkMagnitude(e, p, warn, scale);
    }
    if (e.type === "image" && (typeof e.src !== "string" || e.src.length === 0)) {
      err(`${p}.src`, "image element requires a src string");
    }
    if (e.type === "shape" && !["rect", "ellipse", "line"].includes(e.shape as string)) {
      err(`${p}.shape`, `shape must be rect | ellipse | line, got ${JSON.stringify(e.shape)}`);
    }
    if (e.type === "table") {
      validateTableElement(e, p, err);
    }
    if (e.type === "chart") {
      validateChartShape(e, p, err);
      checkChartMagnitude(e, p, warn, scale);
    }
    if (e.type === "media") {
      validateMediaElement(e, p, err);
    }
    if (e.type === "svg") {
      if (typeof e.asset !== "string" && typeof e.markup !== "string") {
        err(`${p}.asset`, "svg element requires asset (asset:key) or markup (string)");
      }
      if (e.markup !== undefined && (/<script/i.test(String(e.markup)) || /on\w+\s*=/i.test(String(e.markup)))) {
        err(`${p}.markup`, "svg markup must not contain <script> or inline event handlers");
      }
      if (e.css !== undefined && typeof e.css !== "string") err(`${p}.css`, "css must be a string");
    }
    // link targets (invariant 4)
    const link = e.link as { slideId?: unknown } | undefined;
    if (link !== undefined) {
      if (link === null || typeof link !== "object" || typeof link.slideId !== "string") {
        err(`${p}.link`, "link must be an object with a slideId string");
      } else if (!slideIds.has(link.slideId)) {
        err(`${p}.link.slideId`, `link target slide "${link.slideId}" does not exist`);
      }
    }
  });

  // chart.source second pass: needs the full same-slide element type map
  slide.elements.forEach((el, j) => {
    const e = el as PpjsElement & Record<string, unknown>;
    if (e.type === "chart" && e.source !== undefined) {
      if (typeof e.source !== "string" || e.source.length === 0) {
        err(`${basePath}.elements[${j}].source`, "chart source must be a non-empty element id string");
      } else if (!elIds.has(e.source)) {
        err(`${basePath}.elements[${j}].source`, `chart source element id "${e.source}" does not exist in this slide`);
      } else if (elTypes.get(e.source) !== "table") {
        err(`${basePath}.elements[${j}].source`, `chart source must reference a table element, but "${e.source}" is ${JSON.stringify(elTypes.get(e.source))}`);
      }
    }
  });

  // --- transition (v0.4.0 adds "morph": derived from stable element ids) ---
  const tr = slide.transition as { type?: unknown } | undefined;
  if (tr !== undefined && tr !== null && typeof tr === "object" && typeof tr.type === "string" && !TRANSITION_TYPES.has(tr.type)) {
    warn(`${basePath}.transition.type`, `unknown transition type ${JSON.stringify(tr.type)} — known: none | fade | morph`);
  }

  // --- steps ---
  const tokens = (doc as { motionTokens?: MotionTokens }).motionTokens;
  if (slide.steps !== undefined && !Array.isArray(slide.steps)) {
    err(`${basePath}.steps`, "steps must be an array");
    return;
  }
  const steps = slide.steps ?? [];
  const seenOrder = new Map<number, number>();
  steps.forEach((st, k) => {
    const p = `${basePath}.steps[${k}]`;
    if (st === null || typeof st !== "object" || Array.isArray(st)) {
      err(p, "step must be an object");
      return;
    }
    const step = st as Step & Record<string, unknown>;
    if (typeof step.id !== "string" || step.id.length === 0) err(`${p}.id`, "step id is required");
    if (!isFiniteNumber(step.order) || !Number.isInteger(step.order) || step.order < 0) {
      err(`${p}.order`, "step order must be a non-negative integer");
    } else if (seenOrder.has(step.order)) {
      err(`${p}.order`, `duplicate order ${step.order} (first seen at ${basePath}.steps[${seenOrder.get(step.order)}])`);
    } else {
      seenOrder.set(step.order, k);
    }
    const trigger = step.trigger as { type?: unknown } | undefined;
    if (trigger === null || typeof trigger !== "object" || !TRIGGER_TYPES.has(trigger.type as string)) {
      err(`${p}.trigger.type`, `trigger type must be onClick | withPrevious | afterPrevious, got ${JSON.stringify(trigger?.type)}`);
    }
    if (!Array.isArray(step.actions)) {
      err(`${p}.actions`, "step actions must be an array");
      return;
    }
    if (step.when !== undefined) {
      validateCond(step.when as unknown, `${p}.when`, sink, 0);
    }
    const groupIds = new Set<string>();
    step.actions.forEach((a, m) => {
      validateAction(a, `${p}.actions[${m}]`, elIds, sink, { tokens, groupIds, depth: 0 });
    });
  });

  // order continuity: 0..n-1
  const orders = steps
    .map((st) => (st && typeof st === "object" ? (st as Step).order : undefined))
    .filter((o): o is number => isFiniteNumber(o));
  for (let want = 0; want < orders.length; want++) {
    if (!orders.includes(want)) {
      err(`${basePath}.steps`, `step orders must be continuous 0..${orders.length - 1}; missing ${want}`);
      break;
    }
  }

  // Animation lint (cheap deterministic checks):
  // - orphan animations are already an ERROR at action level (targetShapeIds
  //   must exist); write-time cascade cleanup lives in the animation pane
  //   store (delete element → its actions are removed), never read-time filtering.
  // - a single element carrying more than ANIM_PER_ELEMENT_WARN actions → warning.
  const perElement = new Map<string, number>();
  const countTargets = (a: unknown): void => {
    if (a === null || typeof a !== "object") return;
    const act = a as PpjsAction;
    if (Array.isArray(act.targetShapeIds)) {
      for (const tid of act.targetShapeIds) perElement.set(tid, (perElement.get(tid) ?? 0) + 1);
    }
    if (act.type === "parallel" || act.type === "sequence") {
      for (const child of act.actions ?? []) countTargets(child);
    }
  };
  for (const st of steps) {
    if (st && typeof st === "object" && Array.isArray((st as Step).actions)) {
      for (const a of (st as Step).actions) countTargets(a);
    }
  }
  for (const [id, count] of perElement) {
    if (count > ANIM_PER_ELEMENT_WARN) {
      if (count > ANIM_PER_ELEMENT_ERR) {
        err(`${basePath}.steps`, `element "${id}" carries ${count} animations (> ${ANIM_PER_ELEMENT_ERR} hard cap) — split into groups`);
      } else {
        warn(`${basePath}.steps`, `element "${id}" carries ${count} animations (> ${ANIM_PER_ELEMENT_WARN}) — consider trimming`);
      }
    }
  }
}

/** Validate a table element (Bento-shaped: columns / rows / header / style). */
function validateTableElement(e: Record<string, unknown>, p: string, err: Sink["err"]): void {
  const columns = e.columns;
  if (!Array.isArray(columns) || columns.length === 0) {
    err(`${p}.columns`, "table element requires a non-empty columns array");
  } else {
    columns.forEach((c, i) => {
      const w = (c as { w?: unknown } | null)?.w;
      if (!isFiniteNumber(w) || (w as number) <= 0) {
        err(`${p}.columns[${i}].w`, `column width must be a positive finite number, got ${JSON.stringify(w)}`);
      }
    });
  }
  const rows = e.rows;
  if (!Array.isArray(rows)) {
    err(`${p}.rows`, "table element requires a rows array");
    return;
  }
  const colCount = Array.isArray(columns) ? columns.length : -1;
  rows.forEach((r, i) => {
    if (r === null || typeof r !== "object" || Array.isArray(r)) {
      err(`${p}.rows[${i}]`, "row must be an object");
      return;
    }
    const cells = (r as { cells?: unknown }).cells;
    if (!Array.isArray(cells)) {
      err(`${p}.rows[${i}].cells`, "row requires a cells array");
      return;
    }
    if (colCount >= 0) {
      const rec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
      const hasMerge = cells.some((c) => rec(c) &&
        (c.colSpan !== undefined || c.rowSpan !== undefined || c.merged !== undefined));
      const effective = hasMerge
        ? cells.reduce((sum, c) => sum + (rec(c) && c.merged === true ? 0 : (rec(c) && typeof c.colSpan === "number" ? c.colSpan : 1)), 0)
        : cells.length;
      if (effective !== colCount) {
        err(`${p}.rows[${i}].cells`, `row has ${effective} effective cells but the table declares ${colCount} columns`);
      }
    }
    cells.forEach((cell, k) => {
      const cp = `${p}.rows[${i}].cells[${k}]`;
      if (cell === null || typeof cell !== "object" || Array.isArray(cell)) {
        err(cp, "cell must be an object");
        return;
      }
      const c = cell as { html?: unknown; align?: unknown; color?: unknown; bg?: unknown; bold?: unknown };
      if (typeof c.html !== "string") err(`${cp}.html`, "cell requires an html string");
      else validateTextHtml(c.html, `${cp}.html`, err);
      if (c.align !== undefined && !["left", "center", "right"].includes(c.align as string)) {
        err(`${cp}.align`, `align must be left | center | right, got ${JSON.stringify(c.align)}`);
      }
      if (c.color !== undefined && typeof c.color !== "string") err(`${cp}.color`, "color must be a string");
      if (c.bg !== undefined && typeof c.bg !== "string") err(`${cp}.bg`, "bg must be a string");
      if (c.bold !== undefined && typeof c.bold !== "boolean") err(`${cp}.bold`, "bold must be a boolean");
    });
  });
  if (e.header !== undefined && typeof e.header !== "boolean") {
    err(`${p}.header`, "header must be a boolean");
  }
  const style = e.style;
  if (style !== undefined) {
    if (style === null || typeof style !== "object" || Array.isArray(style)) {
      err(`${p}.style`, "style must be an object");
    } else {
      const st = style as Record<string, unknown>;
      for (const key of ["headerBg", "borderColor"] as const) {
        if (st[key] !== undefined && typeof st[key] !== "string") err(`${p}.style.${key}`, "must be a string");
      }
      if (st.zebra !== undefined && typeof st.zebra !== "boolean") err(`${p}.style.zebra`, "must be a boolean");
      for (const key of ["cellPad", "radius"] as const) {
        const v = st[key];
        if (v !== undefined && (!isFiniteNumber(v) || (v as number) < 0)) {
          err(`${p}.style.${key}`, "must be a non-negative finite number");
        }
      }
    }
  }
}

/** Validate the pure-JSON chart option shape (no functions, no executable strings). */
function validateChartShape(e: Record<string, unknown>, p: string, err: Sink["err"]): void {
  const option = e.option;
  if (option === null || typeof option !== "object" || Array.isArray(option)) {
    err(`${p}.option`, "chart element requires an option object (ECharts-shaped pure JSON)");
    return;
  }
  const offenders: string[] = [];
  const scan = (v: unknown, path: string): void => {
    if (typeof v === "function") {
      offenders.push(`${path} (function)`);
      return;
    }
    if (typeof v === "string") {
      if (/function\s*\(|=>|new\s+Function|eval\s*\(|javascript\s*:|on\w+\s*=/i.test(v)) offenders.push(`${path} (executable string)`);
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((item, i) => scan(item, `${path}[${i}]`));
      return;
    }
    if (v !== null && typeof v === "object") {
      for (const [k, item] of Object.entries(v as Record<string, unknown>)) scan(item, `${path}.${k}`);
    }
  };
  scan(option, "option");
  if (offenders.length > 0) {
    err(`${p}.option`, `chart option must be pure JSON without functions or executable strings; offenders: ${offenders.slice(0, 3).join(", ")}`);
  }
  if (e.preset !== undefined && typeof e.preset !== "string") {
    err(`${p}.preset`, "preset must be a string");
  }
  if (e.source !== undefined && (typeof e.source !== "string" || e.source.length === 0)) {
    err(`${p}.source`, "source must be a non-empty element id string (same-slide table)");
  }
}

/** Validate a media element. */
function validateMediaElement(e: Record<string, unknown>, p: string, err: Sink["err"]): void {
  if (e.kind !== "video" && e.kind !== "audio") {
    err(`${p}.kind`, `kind must be video | audio, got ${JSON.stringify(e.kind)}`);
  }
  if (typeof e.src !== "string" || e.src.length === 0) {
    err(`${p}.src`, "media element requires a src string (data URI or asset:key)");
  }
  if (e.poster !== undefined && typeof e.poster !== "string") err(`${p}.poster`, "poster must be a string");
  if (e.fit !== undefined && !["cover", "contain", "fill"].includes(e.fit as string)) {
    err(`${p}.fit`, `fit must be cover | contain | fill, got ${JSON.stringify(e.fit)}`);
  }
  for (const key of ["controls", "autoplay", "loop", "muted"] as const) {
    if (e[key] !== undefined && typeof e[key] !== "boolean") err(`${p}.${key}`, "must be a boolean");
  }
}

function validateTextHtml(html: string, path: string, err: Sink["err"]): void {  if (/<\/script/i.test(html)) {
    err(path, 'contains "</script" — executable/unsafe content is forbidden; sanitize or keep it escaped (\\u003c)');
    return;
  }
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*)?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    const closing = m[0].startsWith("</");
    const tag = m[1].toLowerCase();
    const attrs = (m[2] ?? "").trim();
    if (!TEXT_TAGS_ALLOWED.has(tag)) {
      err(path, `tag "<${closing ? "/" : ""}${tag}>" is not allowed (allowed: b, i, u, s, code, br, span)`);
      continue;
    }
    if (tag === "br") {
      if (attrs && attrs !== "/") err(path, "<br> must not carry attributes");
      continue;
    }
    if (tag === "a") {
      const linkRe = /^\s*(?:data-slide-id\s*=\s*"[^"]+"\s*)?(?:href\s*=\s*"#[^"]*"\s*)?\/?\s*$/i;
      if (!linkRe.test(attrs)) err(path, '<a> may only carry data-slide-id="..." and href="#..." attributes');
      continue;
    }
    if (attrs) {
      if (tag !== "span") {
        err(path, `<${tag}> must not carry attributes`);
      } else {
        const styleRe = /^(?:style\s*=\s*"[^"]*"\s*)+$/i;
        if (!styleRe.test(attrs)) err(path, `<span> may only carry a style="..." attribute`);
      }
    }
  }
}

function checkMagnitude(e: TextElementShaped, p: string, warn: Sink["warn"], scale: number): void {
  const fontSize = e.fontSize;
  if (!isFiniteNumber(fontSize)) return;
  const id = typeof e.id === "string" ? e.id.toLowerCase() : "";
  let floor = FONT_FLOOR_BODY;
  let role = "body";
  if (/title/.test(id)) {
    floor = FONT_FLOOR_TITLE;
    role = "title";
  } else if (/note/.test(id)) {
    floor = FONT_FLOOR_NOTE;
    role = "note";
  }
  const scaled = floor * scale;
  if (fontSize < scaled) {
    warn(
      `${p}.fontSize`,
      `4K magnitude: ${role} fontSize ${fontSize} is below the ${Math.round(scaled)} floor at scale ${scale} (height ${Math.round(scale * 2160)}); warning only, not an error`,
    );
  }
}

interface TextElementShaped {
  id?: unknown;
  fontSize?: unknown;
}

/** 4K magnitude check for chart option fontSize leaves (warning only). */
function checkChartMagnitude(e: Record<string, unknown>, p: string, warn: Sink["warn"], scale: number): void {
  const option = e.option as Record<string, unknown> | undefined;
  if (!option || typeof option !== "object") return;
  const floor = FONT_FLOOR_BODY * scale;
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) {
      v.forEach((item, i) => walk(item, `${path}[${i}]`));
      return;
    }
    if (v === null || typeof v !== "object") return;
    for (const [k, item] of Object.entries(v as Record<string, unknown>)) {
      if (k === "fontSize" && isFiniteNumber(item) && (item as number) < floor) {
        warn(
          `${p}.option${path}.${k}`,
          `4K magnitude: chart fontSize ${item} is below the ${Math.round(floor)} floor at scale ${scale}; warning only, not an error`,
        );
      } else {
        walk(item, `${path}.${k}`);
      }
    }
  };
  walk(option, "");
}

/** Per-action validation context: deck tokens, group-id uniqueness, depth. */
interface ActionCtx {
  tokens: MotionTokens | undefined;
  groupIds: Set<string>;
  depth: number;
}

function validateAction(a: unknown, p: string, elIds: Set<string>, sink: Sink, ctx: ActionCtx): void {
  const { err, warn } = sink;
  if (a === null || typeof a !== "object" || Array.isArray(a)) {
    err(p, "action must be an object");
    return;
  }
  const act = a as PpjsAction & Record<string, unknown>;
  if (typeof act.type !== "string" || !ACTION_TYPES.has(act.type)) {
    err(`${p}.type`, `action type must be one of fadeIn | fadeOut | move | wait | parallel | sequence, got ${JSON.stringify(act.type)}`);
    return;
  }
  // number ⇒ must be non-negative; "motion.x" ⇒ must be defined in deck tokens.
  const badTiming = (v: unknown): boolean =>
    v !== undefined && (isFiniteNumber(v) ? (v as number) < 0 : !isTokenRef(v));
  if (badTiming(act.durationMs)) {
    err(`${p}.durationMs`, "must be a non-negative finite number or a motion-token reference like \"motion.fast\"");
  } else if (tokenMissing(act.durationMs, ctx.tokens)) {
    err(`${p}.durationMs`, `motion-token reference "${act.durationMs}" is not defined in deck motionTokens (v0.4.0: one place to change the whole deck)`);
  }
  if (badTiming(act.delayMs)) {
    err(`${p}.delayMs`, "must be a non-negative finite number or a motion-token reference like \"motion.stagger\"");
  } else if (tokenMissing(act.delayMs, ctx.tokens)) {
    err(`${p}.delayMs`, `motion-token reference "${act.delayMs}" is not defined in deck motionTokens`);
  }
  if (act.when !== undefined) {
    validateCond(act.when as unknown, `${p}.when`, sink, ctx.depth);
  }
  const isGroup = act.type === "parallel" || act.type === "sequence";
  if (isGroup) {
    if (ctx.depth + 1 > MAX_GROUP_DEPTH) {
      err(`${p}`, `group nesting deeper than ${MAX_GROUP_DEPTH} (flatten the tree — deep nesting is unreadable in the pane)`);
    }
    if (act.id !== undefined) {
      if (typeof act.id !== "string" || act.id.length === 0) {
        err(`${p}.id`, "group node id must be a non-empty string (stable node identity)");
      } else if (ctx.groupIds.has(act.id)) {
        err(`${p}.id`, `duplicate group node id "${act.id}" within the step`);
      } else {
        ctx.groupIds.add(act.id);
      }
    }
    if (act.trigger !== undefined) {
      const tr = act.trigger as { type?: unknown };
      if (tr === null || typeof tr !== "object" || Array.isArray(tr)) {
        err(`${p}.trigger`, "group trigger must be an object {type}");
      } else if (!TRIGGER_TYPES.has(tr.type as string)) {
        err(`${p}.trigger.type`, `group trigger type must be onClick | withPrevious | afterPrevious, got ${JSON.stringify(tr.type)}`);
      }
    }
  }
  if (act.easing !== undefined && !isLegalEasing(act.easing)) {
    err(`${p}.easing`, `easing must be linear | ease | ease-in | ease-out | ease-in-out | cubic-bezier(a,b,c,d), got ${JSON.stringify(act.easing)}`);
  }
  if (act.paragraph !== undefined) {
    if (!Number.isInteger(act.paragraph) || (act.paragraph as unknown as number) < 0) {
      err(`${p}.paragraph`, "paragraph must be a non-negative integer (per-paragraph animation index)");
    }
  }

  // Effect vocabulary (no-downgrade): a PRESENT effect must be known and
  // family-consistent (entrance→fadeIn, exit→fadeOut, emphasis/path→move);
  // unknown effects are rejected, never auto-replaced. An ABSENT effect keeps
  // the v0.1.0 primitive semantics (fadeIn→fade, fadeOut→fadeOut,
  // move→raw dx/dy translate) — additive compatibility with pre-v0.3.0 files.
  const isLeaf = act.type === "fadeIn" || act.type === "fadeOut" || act.type === "move";
  if (isLeaf) {
    if (act.effect !== undefined) {
      if (typeof act.effect !== "string" || act.effect.length === 0) {
        err(`${p}.effect`, `${act.type} action effect must be a non-empty vocabulary name`);
      } else {
        const spec = EFFECT_BY_NAME.get(act.effect);
        if (!spec) {
          err(`${p}.effect`, `unknown effect "${act.effect}" — must be one of the PPTX-safe vocabulary (see src/anim/effects.ts); unknown effects are rejected, not approximated`);
        } else {
          const familyOk =
            (spec.presetClass === "entr" && act.type === "fadeIn") ||
            (spec.presetClass === "exit" && act.type === "fadeOut") ||
            ((spec.presetClass === "emph" || spec.presetClass === "path") && act.type === "move");
          if (!familyOk) {
            err(`${p}.type`, `effect "${act.effect}" (${spec.presetClass}) must be authored with type "${spec.actionType}", got "${act.type}"`);
          }
          if (spec.directions) {
            if (typeof act.direction !== "string" || !spec.directions.includes(act.direction as never)) {
              err(`${p}.direction`, `effect "${act.effect}" requires direction ∈ [${spec.directions.join(" | ")}], got ${JSON.stringify(act.direction)}`);
            }
          } else if (act.direction !== undefined) {
            err(`${p}.direction`, `effect "${act.effect}" takes no direction, got ${JSON.stringify(act.direction)}`);
          }
          if (spec.needsPath) {
            const path = (act as { path?: unknown }).path;
            const pts = Array.isArray(path) ? path : [];
            const okPts =
              pts.length >= 2 &&
              pts.every((pt) => {
                if (pt === null || typeof pt !== "object") return false;
                const o = pt as { x?: unknown; y?: unknown };
                return isFiniteNumber(o.x) && isFiniteNumber(o.y) && (o.x as number) >= 0 && (o.x as number) <= 1 && (o.y as number) >= 0 && (o.y as number) <= 1;
              });
            if (!okPts) {
              err(`${p}.path`, `effect "${act.effect}" requires path: at least 2 points [{x, y}] with relative slide coordinates in 0.0–1.0`);
            }
          }
          if (WEB_ONLY_EFFECTS.has(act.effect)) {
            warn(`${p}.effect`, `effect "${act.effect}" is exportBehavior: web-only — it will be dropped on PPTX export (declared loss)`);
          }
        }
      }
    } else if (act.direction !== undefined) {
      err(`${p}.direction`, "direction requires an effect from the vocabulary (raw primitives take no direction)");
    }
  } else if (act.effect !== undefined) {
    err(`${p}.effect`, `action type "${act.type}" takes no effect field`);
  }
  if (act.type === "parallel" || act.type === "sequence") {
    if (!Array.isArray(act.actions)) {
      err(`${p}.actions`, `${act.type} requires an actions array`);
      return;
    }
    act.actions.forEach((child, n) => validateAction(child, `${p}.actions[${n}]`, elIds, sink, { tokens: ctx.tokens, groupIds: ctx.groupIds, depth: ctx.depth + 1 }));
    return;
  }
  if (act.type === "fadeIn" || act.type === "fadeOut" || act.type === "move") {
    if (!Array.isArray(act.targetShapeIds) || act.targetShapeIds.length === 0) {
      err(`${p}.targetShapeIds`, `${act.type} requires a non-empty targetShapeIds array`);
      return;
    }
    act.targetShapeIds.forEach((tid, n) => {
      if (!elIds.has(tid)) {
        err(`${p}.targetShapeIds[${n}]`, `target element id "${tid}" does not exist in this slide`);
      }
    });
  }
}

/**
 * Validate a pure-data condition expression (v0.4.0). No functions and no
 * executable code are expressible — the union is closed and every leaf is
 * plain data, so evaluation is reproducible given {facts, seed, key}.
 */
function validateCond(c: unknown, p: string, sink: Sink, depth: number): void {
  const { err } = sink;
  if (depth > MAX_COND_DEPTH) {
    err(p, `condition nesting deeper than ${MAX_COND_DEPTH}`);
    return;
  }
  if (c === null || typeof c !== "object" || Array.isArray(c)) {
    err(p, "condition must be an object (pure-data expression, no functions)");
    return;
  }
  const e = c as { op?: unknown; key?: unknown; value?: unknown; p?: unknown; of?: unknown };
  switch (e.op) {
    case "eq":
    case "ne":
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      if (typeof e.key !== "string" || e.key.length === 0) err(`${p}.key`, "comparison needs a non-empty fact key");
      const v = e.value;
      if (typeof v !== "boolean" && !isFiniteNumber(v) && typeof v !== "string") {
        err(`${p}.value`, "comparison value must be boolean | number | string");
      }
      break;
    }
    case "exists": {
      if (typeof e.key !== "string" || e.key.length === 0) err(`${p}.key`, "exists needs a non-empty fact key");
      break;
    }
    case "random": {
      if (!isFiniteNumber(e.p) || (e.p as number) <= 0 || (e.p as number) > 1) {
        err(`${p}.p`, "random needs p in (0, 1] — evaluated with the doc motionSeed, reproducible per node path");
      }
      break;
    }
    case "all":
    case "any": {
      if (!Array.isArray(e.of) || e.of.length === 0) {
        err(`${p}.of`, `${e.op} needs a non-empty of array`);
        break;
      }
      e.of.forEach((sub: unknown, i: number) => validateCond(sub, `${p}.of[${i}]`, sink, depth + 1));
      break;
    }
    case "not": {
      if (e.of === undefined) {
        err(`${p}.of`, "not needs an of expression");
        break;
      }
      validateCond(e.of, `${p}.of`, sink, depth + 1);
      break;
    }
    default:
      err(`${p}.op`, `unknown condition op ${JSON.stringify(e.op)} — must be eq | ne | gt | gte | lt | lte | exists | random | all | any | not`);
  }
}
