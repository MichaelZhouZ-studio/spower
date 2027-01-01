/**
 * v0.7.0 additive field validation. Called by validateDoc; every new field is
 * optional and validated with a precise field path, preserving forward
 * compatibility (unknown fields are still ignored, not rejected).
 */
type Err = (path: string, message: string) => void;

function obj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function fin(v: unknown): v is number { return typeof v === "number" && Number.isFinite(v); }
function frac(v: unknown): v is number { return fin(v) && v >= 0 && v <= 1; }
function checkGradient(v: unknown, p: string, err: Err): void {
  if (!obj(v)) { err(p, "gradient must be an object"); return; }
  if (v.type !== undefined && v.type !== "linear" && v.type !== "radial") err(`${p}.type`, "must be linear | radial");
  if (v.angle !== undefined && !fin(v.angle)) err(`${p}.angle`, "must be a finite number");
  if (!Array.isArray(v.stops) || v.stops.length < 2) err(`${p}.stops`, "gradient requires at least 2 stops");
  if (Array.isArray(v.stops)) v.stops.forEach((s, i) => {
    if (!obj(s)) { err(`${p}.stops[${i}]`, "stop must be an object"); return; }
    if (!frac(s.at)) err(`${p}.stops[${i}].at`, "must be a number in [0,1]");
    if (typeof s.color !== "string" || s.color.length === 0) err(`${p}.stops[${i}].color`, "must be a color string");
  });
}

export function validateFeatureDoc(doc: Record<string, unknown>, err: Err): void {
  // doc-level masters / footer / playback
  if (doc.masters !== undefined) {
    if (!Array.isArray(doc.masters)) err("masters", "masters must be an array");
    else doc.masters.forEach((m, mi) => {
      const mp = `masters[${mi}]`;
      if (!obj(m)) { err(mp, "master must be an object"); return; }
      if (typeof m.id !== "string" || !m.id) err(`${mp}.id`, "master id is required");
      if (!Array.isArray(m.layouts)) { err(`${mp}.layouts`, "layouts must be an array"); return; }
      m.layouts.forEach((l, li) => {
        const lp = `${mp}.layouts[${li}]`;
        if (!obj(l)) { err(lp, "layout must be an object"); return; }
        if (typeof l.id !== "string" || !l.id) err(`${lp}.id`, "layout id is required");
        if (l.elements !== undefined && !Array.isArray(l.elements)) err(`${lp}.elements`, "must be an array");
      });
    });
  }
  if (doc.footer !== undefined) {
    if (!obj(doc.footer)) err("footer", "footer must be an object");
    else {
      for (const k of ["showDate", "showNumber"] as const) {
        if (doc.footer[k] !== undefined && typeof doc.footer[k] !== "boolean") err(`footer.${k}`, "must be a boolean");
      }
      for (const k of ["date", "text"] as const) {
        if (doc.footer[k] !== undefined && typeof doc.footer[k] !== "string") err(`footer.${k}`, "must be a string");
      }
    }
  }
  if (doc.playback !== undefined) {
    if (!obj(doc.playback)) err("playback", "playback must be an object");
    else {
      if (doc.playback.loop !== undefined && typeof doc.playback.loop !== "boolean") err("playback.loop", "must be a boolean");
      if (doc.playback.autoAdvanceMs !== undefined && (!fin(doc.playback.autoAdvanceMs) || doc.playback.autoAdvanceMs < 0)) {
        err("playback.autoAdvanceMs", "must be a non-negative finite number (ms)");
      }
    }
  }
  if (!Array.isArray(doc.slides)) return;
  doc.slides.forEach((s, si) => {
    if (!obj(s)) return;
    const sp = `slides[${si}]`;
    if (s.hidden !== undefined && typeof s.hidden !== "boolean") err(`${sp}.hidden`, "must be a boolean");
    if (s.layoutId !== undefined && typeof s.layoutId !== "string") err(`${sp}.layoutId`, "must be a string");
    if (s.backgroundImage !== undefined) {
      if (!obj(s.backgroundImage) || typeof s.backgroundImage.src !== "string") {
        err(`${sp}.backgroundImage`, "requires {src: string}");
      }
    }
    if (s.backgroundGradient !== undefined) checkGradient(s.backgroundGradient, `${sp}.backgroundGradient`, err);
    if (s.advance !== undefined) {
      if (!obj(s.advance)) err(`${sp}.advance`, "must be an object");
      else if (s.advance.afterMs !== undefined && (!fin(s.advance.afterMs) || s.advance.afterMs < 0)) {
        err(`${sp}.advance.afterMs`, "must be a non-negative finite number (ms)");
      }
    }
    if (Array.isArray(s.elements)) s.elements.forEach((el, ei) => validateFeatureElement(el, `${sp}.elements[${ei}]`, err));
  });
}

function validateFeatureElement(el: unknown, p: string, err: Err): void {
  if (!obj(el)) return;
  if (el.name !== undefined && typeof el.name !== "string") err(`${p}.name`, "must be a string");
  if (el.hidden !== undefined && typeof el.hidden !== "boolean") err(`${p}.hidden`, "must be a boolean");
  if (el.link !== undefined) {
    if (!obj(el.link) || typeof el.link.slideId !== "string") err(`${p}.link`, "requires {slideId: string}");
  }
  if (el.crop !== undefined) {
    if (!obj(el.crop)) err(`${p}.crop`, "crop must be an object");
    else for (const k of ["top", "right", "bottom", "left"]) {
      if (el.crop[k] !== undefined && !frac(el.crop[k])) err(`${p}.crop.${k}`, "must be a number in [0,1]");
    }
  }
  if (el.cropPreset !== undefined && typeof el.cropPreset !== "string") err(`${p}.cropPreset`, "must be a string");
  for (const k of ["indent", "spaceBefore", "spaceAfter"] as const) {
    if (el[k] !== undefined && !fin(el[k])) err(`${p}.${k}`, "must be a finite number");
  }
  if (el.list !== undefined) {
    if (!obj(el.list) || (el.list.type !== "bullet" && el.list.type !== "number")) {
      err(`${p}.list`, "must be {type: 'bullet'|'number', start?: number}");
    }
  }
  if (el.autofit !== undefined && !["none", "shrink", "overflow"].includes(String(el.autofit))) {
    err(`${p}.autofit`, "must be none | shrink | overflow");
  }
  if (el.fillGradient !== undefined) checkGradient(el.fillGradient, `${p}.fillGradient`, err);
  if (el.strokeDash !== undefined && !["solid", "dash", "dot", "longDash"].includes(String(el.strokeDash))) {
    err(`${p}.strokeDash`, "must be solid | dash | dot | longDash");
  }
  if (el.arrowHead !== undefined && !["none", "end", "both"].includes(String(el.arrowHead))) {
    err(`${p}.arrowHead`, "must be none | end | both");
  }
  if (el.type === "connector") {
    if (!obj(el.from) || !fin(el.from.x) || !fin(el.from.y)) err(`${p}.from`, "connector requires {x,y}");
    if (!obj(el.to) || !fin(el.to.x) || !fin(el.to.y)) err(`${p}.to`, "connector requires {x,y}");
  }
  if (el.type === "group") {
    if (!Array.isArray(el.elements)) err(`${p}.elements`, "group requires elements array");
    else el.elements.forEach((child, i) => validateFeatureElement(child, `${p}.elements[${i}]`, err));
  }
  if (el.type === "table" && Array.isArray(el.rows)) {
    el.rows.forEach((r, ri) => {
      if (!obj(r) || !Array.isArray(r.cells)) return;
      r.cells.forEach((c, ci) => {
        const cp = `${p}.rows[${ri}].cells[${ci}]`;
        if (!obj(c)) return;
        if (c.colSpan !== undefined && (!fin(c.colSpan) || c.colSpan < 1)) err(`${cp}.colSpan`, "must be integer >= 1");
        if (c.rowSpan !== undefined && (!fin(c.rowSpan) || c.rowSpan < 1)) err(`${cp}.rowSpan`, "must be integer >= 1");
        if (c.border !== undefined && typeof c.border !== "string") err(`${cp}.border`, "must be a CSS border string");
      });
    });
  }
}
