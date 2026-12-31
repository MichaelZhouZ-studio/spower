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
  isFiniteNumber,
  scaleOf,
  type PpjsElement,
  type PpjsAction,
  type Slide,
  type Step,
} from "./model";

export type Severity = "error" | "warning";

export interface Issue {
  path: string;
  severity: Severity;
  message: string;
}

const TEXT_TAGS_ALLOWED = new Set(["b", "i", "u", "s", "code", "br", "span"]);
const ACTION_TYPES = new Set(["fadeIn", "fadeOut", "move", "wait", "parallel", "sequence"]);
const TRIGGER_TYPES = new Set(["onClick", "withPrevious", "afterPrevious"]);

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
    }
    if ((e.type as string) !== "text" && (e.type as string) !== "image" && (e.type as string) !== "shape") {
      err(`${p}.type`, `element type must be text | image | shape, got ${JSON.stringify(e.type)}`);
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

  // --- steps ---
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
    step.actions.forEach((a, m) => {
      validateAction(a, `${p}.actions[${m}]`, elIds, err);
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
}

function validateTextHtml(html: string, path: string, err: Sink["err"]): void {
  if (/<\/script/i.test(html)) {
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

function validateAction(a: unknown, p: string, elIds: Set<string>, err: Sink["err"]): void {
  if (a === null || typeof a !== "object" || Array.isArray(a)) {
    err(p, "action must be an object");
    return;
  }
  const act = a as PpjsAction & Record<string, unknown>;
  if (typeof act.type !== "string" || !ACTION_TYPES.has(act.type)) {
    err(`${p}.type`, `action type must be one of fadeIn | fadeOut | move | wait | parallel | sequence, got ${JSON.stringify(act.type)}`);
    return;
  }
  if (act.durationMs !== undefined && (!isFiniteNumber(act.durationMs) || act.durationMs < 0)) {
    err(`${p}.durationMs`, "must be a non-negative finite number");
  }
  if (act.delayMs !== undefined && (!isFiniteNumber(act.delayMs) || act.delayMs < 0)) {
    err(`${p}.delayMs`, "must be a non-negative finite number");
  }
  if (act.type === "parallel" || act.type === "sequence") {
    if (!Array.isArray(act.actions)) {
      err(`${p}.actions`, `${act.type} requires an actions array`);
      return;
    }
    act.actions.forEach((child, n) => validateAction(child, `${p}.actions[${n}]`, elIds, err));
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
