/**
 * Extended-element surfaces (v0.2.0, Path B).
 *
 * Bento "one renderer, four surfaces" applied to table/chart/media/svg:
 * the render* functions below produce the SAME html/svg output for every
 * surface — editor canvas (injected over the adapter placeholder),
 * thumbnails and presentation (same [data-element-id] nodes), and the
 * static export renderer (src/export/staticSlide.ts).
 *
 * Chart rendering is an in-house charts-lite SVG engine for the common
 * ECharts-shaped subset (bar / line / pie) — pure JSON in, SVG out.
 */

import type { SlideKitDeck } from "../adapter/slidekitAdapter";
import { autofitScale, connectorSvg, dashArray, gradientCss, imageCropCss } from "../features";

export type ExtendedType = "table" | "chart" | "media" | "svg" | "connector" | "group";

const EXTENDED_TYPES: readonly string[] = ["table", "chart", "media", "svg", "connector", "group"];

const CHART_PALETTE = ["#5969d9", "#ff9e8a", "#56b4b0", "#f2c14e", "#9b6bb3", "#7bc86c"];

function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---------------------------------------------------------------------------
// Table (Bento model: columns[{w}] / rows[{cells}] / header / style)
// ---------------------------------------------------------------------------

export function renderTableHtml(table: Record<string, unknown>): string {
  const columns = (table.columns as Array<{ w?: unknown }> | undefined) ?? [];
  const rows = (table.rows as Array<{ cells?: Array<Record<string, unknown>> }> | undefined) ?? [];
  const header = table.header !== false;
  const style = (table.style ?? {}) as Record<string, unknown>;
  const totalW = columns.reduce((s, c) => s + (typeof c.w === "number" && c.w > 0 ? c.w : 1), 0) || 1;
  const colgroup = `<colgroup>${columns
    .map((c) => `<col style="width:${((((typeof c.w === "number" && c.w > 0 ? c.w : 1) / totalW) * 100)).toFixed(3)}%">`)
    .join("")}</colgroup>`;

  const cellStyle = (cell: Record<string, unknown>): string => {
    const parts: string[] = [];
    if (typeof cell.align === "string") parts.push(`text-align:${cell.align}`);
    else parts.push("text-align:left");
    if (typeof cell.color === "string") parts.push(`color:${cell.color}`);
    if (typeof cell.bg === "string") parts.push(`background:${cell.bg}`);
    return parts.join(";");
  };

  const renderRow = (row: { cells?: Array<Record<string, unknown>> }, isHeader: boolean, ri: number): string => {
    const cells = row.cells ?? [];
    const zebra = style.zebra === true && !isHeader && ri % 2 === 1 && !cells.some((c) => typeof c.bg === "string");
    const rowBg = zebra ? ` style="background:rgba(0,0,0,0.045)"` : "";
    const tag = isHeader ? "th" : "td";
    const headBg = isHeader && typeof style.headerBg === "string" ? `background:${style.headerBg};color:#fff;` : "";
    return `<tr${rowBg}>${cells
      .map((cell, ci) => {
        if (cell.merged === true) return "";
        const bold = isHeader || cell.bold === true ? "font-weight:600;" : "";
        const html = typeof cell.html === "string" ? cell.html : escapeText(String(cell.html ?? ""));
        const cs = typeof cell.colSpan === "number" && cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : "";
        const rs = typeof cell.rowSpan === "number" && cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : "";
        const border = typeof cell.border === "string" ? `border:${escapeText(cell.border)};` : "";
        return `<${tag} contenteditable="true" data-cell="1" data-col="${ci}"${cs}${rs} style="${headBg}${bold}${border}${cellStyle(cell)}">${html}</${tag}>`;
      })
      .join("")}</tr>`;
  };

  const border = typeof style.borderColor === "string" ? style.borderColor : "#d9d9d9";
  const pad = typeof style.cellPad === "number" ? style.cellPad : 8;
  const radius = typeof style.radius === "number" ? style.radius : 0;
  const head = header && rows.length > 0 ? renderRow(rows[0], true, -1) : "";
  const body = rows.slice(header ? 1 : 0).map((r, i) => renderRow(r, false, i)).join("");

  return `<table class="ppjs-table" style="width:100%;height:100%;border-collapse:collapse;table-layout:fixed;border-radius:${radius}px;overflow:hidden;font-size:inherit">
${colgroup}
${head}${body}
</table>
<style>table.ppjs-table th,table.ppjs-table td{border:1px solid ${border};padding:${pad}px;overflow:hidden;vertical-align:middle}</style>`;
}

/** Update one cell of a table element (pure data — the renderer re-paints). */
export function setTableCell(table: Record<string, unknown>, row: number, col: number, html: string): void {
  const rows = table.rows as Array<{ cells: Array<Record<string, unknown>> }>;
  if (!rows?.[row]?.cells?.[col]) throw new Error(`cell (${row}, ${col}) out of range`);
  rows[row].cells[col].html = html;
}

// ---------------------------------------------------------------------------
// Chart (ECharts-shaped pure JSON → charts-lite SVG)
// ---------------------------------------------------------------------------

/**
 * Build chart series from a source table (Bento source={tableId} linkage):
 * first column becomes categories, remaining columns become series
 * (non-numeric cells become 0). Existing option values are preserved.
 */
export function chartOptionFromTable(option: Record<string, unknown>, table: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!table) return option;
  const rows = (table.rows as Array<{ cells?: Array<{ html?: string }> }> | undefined) ?? [];
  const dataRows = table.header !== false ? rows.slice(1) : rows;
  const cats = dataRows.map((r) => String(r.cells?.[0]?.html ?? "").replace(/<[^>]*>/g, ""));
  const numCols: number[][] = [];
  const colCount = ((table.columns as unknown[]) ?? []).length;
  for (let c = 1; c < colCount; c++) {
    numCols.push(dataRows.map((r) => {
      const raw = String(r.cells?.[c]?.html ?? "").replace(/<[^>]*>/g, "").replace(/[,%\s]/g, "");
      const v = parseFloat(raw);
      return Number.isFinite(v) ? v : 0;
    }));
  }
  const headerCells = table.header !== false ? rows[0]?.cells : undefined;
  const series = numCols.map((data, i) => ({
    name: String(headerCells?.[i + 1]?.html ?? "").replace(/<[^>]*>/g, "") || `series ${i + 1}`,
    type: "bar",
    data,
  }));
  return { ...option, xAxis: { ...(option.xAxis as Record<string, unknown> | undefined ?? {}), type: "category", data: cats }, yAxis: { type: "value" }, series };
}

export function renderChartSvg(option: Record<string, unknown>): string {
  const W = 800;
  const H = 500;
  const parts: string[] = [];
  const title = option.title as { text?: string; textStyle?: { fontSize?: number } } | undefined;
  if (title?.text) {
    const fs = title.textStyle?.fontSize ?? 28;
    parts.push(`<text x="${W / 2}" y="${fs + 8}" text-anchor="middle" font-size="${fs}" font-weight="600" fill="#202a3a">${escapeText(title.text)}</text>`);
  }
  const series = (option.series as Array<Record<string, unknown>> | undefined) ?? [];
  const pie = series.find((s) => s.type === "pie");

  if (pie) {
    const data = (pie.data as Array<{ name?: string; value?: number }> | undefined) ?? [];
    const total = data.reduce((s, d) => s + (typeof d.value === "number" ? d.value : 0), 0) || 1;
    const cx = W / 2;
    const cy = H / 2 + 20;
    const r = Math.min(W, H) / 2 - 60;
    let angle = -Math.PI / 2;
    let li = 0;
    let lx = 20;
    for (const d of data) {
      const v = typeof d.value === "number" ? d.value : 0;
      const a2 = angle + (v / total) * Math.PI * 2;
      const large = a2 - angle > Math.PI ? 1 : 0;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(a2);
      const y2 = cy + r * Math.sin(a2);
      const color = CHART_PALETTE[li % CHART_PALETTE.length];
      if (v > 0) {
        parts.push(`<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" stroke="#fff" stroke-width="2"/>`);
        parts.push(`<rect x="${lx}" y="${H - 26}" width="14" height="14" fill="${color}" rx="3"/>`);
        parts.push(`<text x="${lx + 20}" y="${H - 14}" font-size="16" fill="#666">${escapeText(String(d.name ?? ""))} (${((v / total) * 100).toFixed(1)}%)</text>`);
        lx += 30 + 8 * String(d.name ?? "").length + 80;
      }
      angle = a2;
      li++;
    }
  } else {
    // bar / line with category xAxis
    const xAxis = option.xAxis as { data?: string[]; axisLabel?: { fontSize?: number } } | undefined;
    const cats = xAxis?.data ?? [];
    const n = Math.max(cats.length, 1);
    const plotL = 70;
    const plotR = W - 30;
    const plotT = (title?.text ? 60 : 24);
    const plotB = H - 60;
    const allVals: number[] = [];
    const bars: Array<{ type: string; data: number[] }> = [];
    for (const s of series) {
      const data = (s.data as unknown[] | undefined) ?? [];
      bars.push({ type: String(s.type ?? "bar"), data: data.map((v) => (typeof v === "number" ? v : Number(v) || 0)) });
      for (const v of bars[bars.length - 1].data) allVals.push(v);
    }
    const max = Math.max(...allVals, 1) * 1.1;
    // grid lines
    for (let g = 0; g <= 4; g++) {
      const y = plotT + ((plotB - plotT) * g) / 4;
      parts.push(`<line x1="${plotL}" y1="${y}" x2="${plotR}" y2="${y}" stroke="#eee"/>`);
      parts.push(`<text x="${plotL - 8}" y="${y + 5}" text-anchor="end" font-size="14" fill="#999">${(max * (1 - g / 4)).toFixed(0)}</text>`);
    }
    const bandW = (plotR - plotL) / n;
    const labelFs = xAxis?.axisLabel?.fontSize ?? 16;
    cats.forEach((c, i) => {
      parts.push(`<text x="${plotL + bandW * (i + 0.5)}" y="${plotB + 22}" text-anchor="middle" font-size="${labelFs}" fill="#666">${escapeText(String(c))}</text>`);
    });
    const groupW = bandW * 0.7;
    bars.forEach((s, si) => {
      const color = CHART_PALETTE[si % CHART_PALETTE.length];
      if (s.type === "line") {
        const pts = s.data.map((v, i) => `${(plotL + bandW * (i + 0.5)).toFixed(1)},${(plotB - (v / max) * (plotB - plotT)).toFixed(1)}`);
        parts.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="3"/>`);
        s.data.forEach((v, i) => {
          parts.push(`<circle cx="${plotL + bandW * (i + 0.5)}" cy="${plotB - (v / max) * (plotB - plotT)}" r="5" fill="${color}"/>`);
        });
      } else {
        const bw = groupW / bars.length;
        s.data.forEach((v, i) => {
          const h = (v / max) * (plotB - plotT);
          const bx = plotL + bandW * i + (bandW - groupW) / 2 + si * bw;
          parts.push(`<rect x="${bx.toFixed(1)}" y="${(plotB - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" rx="3"/>`);
        });
      }
    });
    // legend
    let lx = plotL;
    series.forEach((s, si) => {
      const name = String((s as { name?: string }).name ?? `series ${si + 1}`);
      parts.push(`<rect x="${lx}" y="8" width="14" height="14" fill="${CHART_PALETTE[si % CHART_PALETTE.length]}" rx="3"/>`);
      parts.push(`<text x="${lx + 20}" y="20" font-size="15" fill="#666">${escapeText(name)}</text>`);
      lx += 40 + 8 * name.length;
    });
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;display:block;background:#fff;border-radius:6px">${parts.join("")}</svg>`;
}

// ---------------------------------------------------------------------------
// Media / SVG
// ---------------------------------------------------------------------------

function assetUrl(ref: string | undefined, resolveAsset?: (key: string) => string | undefined): string {
  if (typeof ref !== "string") return "";
  const m = /^asset:(.+)$/.exec(ref);
  if (m) return resolveAsset?.(m[1]) ?? "";
  return ref;
}

export function renderMediaHtml(media: Record<string, unknown>, resolveAsset?: (key: string) => string | undefined): string {
  const kind = media.kind === "audio" ? "audio" : "video";
  const url = assetUrl(typeof media.src === "string" ? media.src : undefined, resolveAsset);
  const attrs = [
    media.controls !== false ? "controls" : "",
    media.autoplay === true ? "autoplay" : "",
    media.loop === true ? "loop" : "",
    media.muted !== false ? "muted" : "",
    'style="width:100%;height:100%;object-fit:' + (typeof media.fit === "string" ? media.fit : "cover") + '"',
  ].join(" ");
  if (kind === "audio") return `<audio ${attrs} src="${escapeText(url)}"></audio>`;
  const poster = assetUrl(typeof media.poster === "string" ? media.poster : undefined, resolveAsset);
  return `<video ${attrs} src="${escapeText(url)}"${poster ? ` poster="${escapeText(poster)}"` : ""}></video>`;
}

export function renderSvgContent(svg: Record<string, unknown>, resolveAsset?: (key: string) => string | undefined): string {
  if (typeof svg.markup === "string" && svg.markup.length > 0) {
    return `<div style="width:100%;height:100%;${typeof svg.css === "string" ? svg.css : ""}">${svg.markup}</div>`;
  }
  const markup = assetUrl(typeof svg.asset === "string" ? svg.asset : undefined, resolveAsset);
  if (markup) {
    return `<div style="width:100%;height:100%;${typeof svg.css === "string" ? svg.css : ""}">${markup}</div>`;
  }
  return `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#999">svg 资源缺失</div>`;
}

// ---------------------------------------------------------------------------
// Injection sync: paint extended surfaces over adapter placeholders
// ---------------------------------------------------------------------------

export interface SurfaceHooks {
  /** Commit a table cell edit (called with the .ppjs element id). */
  onCellEdit?: (ppjsId: string, row: number, col: number, html: string) => void;
  /** Commit a column width change (absolute canvas units; otherW keeps the table width). */
  onColumnWidth?: (ppjsId: string, col: number, newW: number, otherW: number) => void;
  /** Resolve doc asset keys to URLs (data: URIs / blob urls). */
  resolveAsset?: (key: string) => string | undefined;
}

function cssEscapeId(id: string): string {
  if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(id);
  return id.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}

export function extendedElementId(el: Record<string, unknown>): string | null {
  const t = el.ppjsType;
  return typeof t === "string" && EXTENDED_TYPES.includes(t) ? String(el.id) : null;
}

/** Stable stamp of the payload — avoids pointless re-injection. */
export function surfaceStamp(el: Record<string, unknown>): string {
  const data = (el.ppjsData ?? {}) as Record<string, unknown>;
  return `${String(el.ppjsType)}|${JSON.stringify(data.columns ?? "")}|${JSON.stringify(data.rows ?? "")}|${JSON.stringify(data.option ?? "")}|${JSON.stringify(data.src ?? "")}|${JSON.stringify(data.markup ?? "")}|${JSON.stringify(data.from ?? "")}|${JSON.stringify(data.to ?? "")}|${JSON.stringify(data.elements ?? "")}|${JSON.stringify(data.crop ?? "")}`;
}

/** Paint one surface node (used by injection AND by static export). */
export function renderSurfaceInner(el: Record<string, unknown>, hooks: SurfaceHooks = {}, sameSlideElements?: Array<Record<string, unknown>>): string {
  const t = el.ppjsType;
  const data = (el.ppjsData ?? {}) as Record<string, unknown>;
  if (t === "table") return renderTableHtml(data);
  if (t === "chart") {
    let option = (data.option ?? {}) as Record<string, unknown>;
    if (typeof data.source === "string" && data.source.length > 0 && sameSlideElements) {
      const table = sameSlideElements.find((e) => String(e.ppjsData && (e.ppjsData as Record<string, unknown>).id) === data.source);
      if (table) option = chartOptionFromTable(option, table.ppjsData as Record<string, unknown>);
    }
    return renderChartSvg(option);
  }
  if (t === "media") return renderMediaHtml(data, hooks.resolveAsset);
  if (t === "svg") return renderSvgContent(data, hooks.resolveAsset);
  if (t === "connector") return renderConnector(data);
  if (t === "group") return renderGroup(data, hooks, sameSlideElements);
  return "";
}

function renderConnector(data: Record<string, unknown>): string {
  const from = (data.from ?? { x: 0, y: 0 }) as { x: number; y: number };
  const to = (data.to ?? { x: 100, y: 100 }) as { x: number; y: number };
  const w = typeof data.w === "number" && data.w > 0 ? data.w : Math.max(from.x, to.x) + 1;
  const h = typeof data.h === "number" && data.h > 0 ? data.h : Math.max(from.y, to.y) + 1;
  return `<div style="width:100%;height:100%">${connectorSvg({
    from, to, arrow: data.arrow as "none" | "end" | "both" | undefined,
    color: typeof data.color === "string" ? data.color : undefined,
    width: typeof data.strokeWidth === "number" ? data.strokeWidth : undefined,
  }, w, h)}</div>`;
}

function renderGroup(data: Record<string, unknown>, hooks: SurfaceHooks, sameSlideElements?: Array<Record<string, unknown>>): string {
  const children = Array.isArray(data.elements) ? (data.elements as Array<Record<string, unknown>>) : [];
  return children.map((c) => {
    const style = `position:absolute;left:${Number(c.x) || 0}px;top:${Number(c.y) || 0}px;width:${Number(c.w) || 100}px;height:${Number(c.h) || 100}px;transform:rotate(${Number(c.rotation) || 0}deg);opacity:${typeof c.opacity === "number" ? c.opacity : 1}`;
    const placeholder = { ppjsType: c.type, ppjsData: c, id: c.id };
    const inner = EXTENDED_TYPES.includes(String(c.type))
      ? renderSurfaceInner(placeholder, hooks, sameSlideElements)
      : c.type === "text"
        ? `<div style="font-size:${Number(c.fontSize) || 24}px;color:${escapeText(String(c.color ?? "#202a3a"))};white-space:pre-wrap">${typeof c.html === "string" ? c.html : ""}</div>`
        : escapeText(String(c.html ?? ""));
    return `<div style="${style}" data-element-id="${escapeText(String(c.id))}">${inner}</div>`;
  }).join("");
}

/** Apply additive v0.7.0 visual fields to a native SlideKit node (no second renderer). */
export function applyAdditiveNodeStyle(node: HTMLElement, raw: Record<string, unknown>): void {
  const extras = (raw.ppjsExtras ?? {}) as Record<string, unknown>;
  if (Object.keys(extras).length === 0) return;
  const crop = extras.crop as { top?: number; right?: number; bottom?: number; left?: number } | undefined;
  const clip = imageCropCss(crop);
  if (clip) node.style.clipPath = clip;
  const shape = node.querySelector<SVGElement>("svg rect, svg ellipse, svg line");
  const grad = gradientCss(extras.fillGradient as never);
  if (grad && shape && shape.tagName !== "line") {
    shape.setAttribute("fill", "transparent");
    node.style.backgroundImage = grad;
  }
  const dash = dashArray(extras.strokeDash as never);
  if (dash && shape) shape.setAttribute("stroke-dasharray", dash);
  if (typeof extras.indent === "number" || typeof extras.spaceBefore === "number" || typeof extras.spaceAfter === "number") {
    const inner = node.querySelector<HTMLElement>(".sk-text-content, [contenteditable]");
    if (inner) {
      if (typeof extras.indent === "number") inner.style.textIndent = `${extras.indent}px`;
      if (typeof extras.spaceBefore === "number") inner.style.marginTop = `${extras.spaceBefore}px`;
      if (typeof extras.spaceAfter === "number") inner.style.marginBottom = `${extras.spaceAfter}px`;
    }
  }
  if (extras.autofit === "shrink") {
    const factor = autofitScale({ ...extras, w: raw.width, h: raw.height });
    const inner = node.querySelector<HTMLElement>(".sk-text-content, [contenteditable]");
    if (inner && factor < 1) inner.style.fontSize = `${factor}em`;
  }
}

const activeDrag = new WeakSet<HTMLElement>();

function injectSurface(node: HTMLElement, deckEl: Record<string, unknown>, ppjsId: string, hooks: SurfaceHooks, sameSlideElements?: Array<Record<string, unknown>>): void {
  const t = deckEl.ppjsType as ExtendedType;
  node.classList.add("ppjs-surface");
  const wrap = document.createElement("div");
  wrap.className = "ppjs-surface-inner";
  wrap.style.cssText = "position:absolute;inset:0;overflow:hidden;border-radius:inherit";
  wrap.innerHTML = renderSurfaceInner(deckEl, hooks, sameSlideElements);
  node.replaceChildren(wrap);

  if (t === "table") bindTableEditing(wrap, deckEl, ppjsId, hooks);

  // editor duplicates may clone injected nodes with stale stamps
  node.dataset.surfaceStamp = surfaceStamp(deckEl);
}

function bindTableEditing(wrap: HTMLElement, deckEl: Record<string, unknown>, ppjsId: string, hooks: SurfaceHooks): void {
  const data = deckEl.ppjsData as Record<string, unknown>;
  const table = wrap.querySelector("table.ppjs-table") as HTMLTableElement | null;
  if (!table) return;
  const cells = Array.from(table.querySelectorAll<HTMLElement>("[data-cell]"));
  cells.forEach((cell) => {
    const td = cell as HTMLTableCellElement;
    const tr = td.parentElement as HTMLTableRowElement;
    const th = Array.from(tr.children).indexOf(td);
    const table2 = tr.parentElement as HTMLTableElement;
    const ri = Array.from(table2.rows).indexOf(tr);
    td.addEventListener("blur", () => {
      const html = escapeText(td.textContent ?? "");
      const rows = data.rows as Array<{ cells: Array<Record<string, unknown>> }>;
      const old = rows?.[ri]?.cells?.[th]?.html;
      if (old !== html) hooks.onCellEdit?.(ppjsId, ri, th, html);
    });
    td.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        td.blur();
      } else if (ev.key === "Tab") {
        ev.preventDefault();
        const idx = cells.indexOf(td);
        const next = cells[ev.shiftKey ? idx - 1 : idx + 1];
        if (next) (next as HTMLTableCellElement).focus();
        else td.blur();
      }
      ev.stopPropagation(); // keep SlideKit global shortcuts out of cell editing
    });
  });

  // column width drag handles at cell boundaries (Bento-style)
  const colCount = ((data.columns as unknown[]) ?? []).length;
  if (colCount > 1 && !activeDrag.has(wrap)) {
    activeDrag.add(wrap);
    for (let c = 1; c < colCount; c++) {
      const handle = document.createElement("div");
      handle.className = "ppjs-col-handle";
      handle.style.cssText = "position:absolute;top:0;bottom:0;width:10px;cursor:col-resize;z-index:5";
      const tableRect = () => table.getBoundingClientRect();
      const place = () => {
        const rect = tableRect();
        const colW = (rect.width / colCount) * c;
        handle.style.left = `${colW - 5}px`;
      };
      place();
      handle.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const startX = ev.clientX;
        const cols = data.columns as Array<{ w: number }>;
        const totalW = cols.reduce((s, k) => s + (typeof k.w === "number" ? k.w : 1), 0);
        const w0 = typeof cols[c - 1].w === "number" ? cols[c - 1].w : 1;
        const w1 = typeof cols[c].w === "number" ? cols[c].w : 1;
        const move = (mv: PointerEvent) => {
          const dxPct = (mv.clientX - startX) / tableRect().width;
          const newW = Math.max(20, Math.round(w0 + dxPct * totalW));
          const otherW = Math.max(20, w0 + w1 - newW);
          hooks.onColumnWidth?.(ppjsId, c, newW, otherW);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      });
      wrap.appendChild(handle);
    }
  }
}

/**
 * Sweep every rendered surface of the editor (canvas, thumbnails,
 * presentation overlay) and paint extended elements over their placeholders.
 * Cheap when nothing changed (stamp comparison).
 */
export function syncSurfaces(root: HTMLElement, deck: SlideKitDeck, hooks: SurfaceHooks = {}): void {
  if (!root || !deck) return;
  for (const slide of deck.slides) {
    const slideEls = slide.elements as Array<Record<string, unknown>>;
    for (const raw of slideEls) {
      for (const node of Array.from(root.querySelectorAll<HTMLElement>(`[data-element-id="${cssEscapeId(String(raw.id))}"]`))) {
        applyAdditiveNodeStyle(node, raw);
      }
      const ppjsId = extendedElementId(raw);
      if (ppjsId === null) continue;
      const stamp = surfaceStamp(raw);
      for (const node of Array.from(root.querySelectorAll<HTMLElement>(`[data-element-id="${cssEscapeId(String(raw.id))}"]`))) {
        if (node.dataset.surfaceStamp === stamp && node.querySelector(".ppjs-surface-inner")) continue;
        injectSurface(node, raw, ppjsId, hooks, slideEls);
        node.dataset.surfaceStamp = stamp;
      }
    }
  }
}
