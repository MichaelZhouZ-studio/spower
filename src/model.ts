/**
 * SPower .ppjs model — spower/slides v1.
 *
 * Forward compatibility: every record type carries an index signature so
 * unknown fields survive parse → serialize unchanged (format invariant 2).
 * Serialization canon lives in canon.ts; validation in validate.ts.
 */

export const FORMAT = "spower/slides" as const;
export const VERSION = 1 as const;

export type Ratio = "16:9" | "4:3" | "custom";

export interface Size {
  width: number;
  height: number;
  [key: string]: unknown;
}

export interface Theme {
  background: string;
  color: string;
  accent: string;
  fontFamily?: string;
  [key: string]: unknown;
}

export interface DocMeta {
  author?: string;
  company?: string;
  subject?: string;
  event?: string;
  [key: string]: unknown;
}

export interface FontDecl {
  family: string;
  asset?: string;
  weight?: number;
  [key: string]: unknown;
}

export interface MotionTokens {
  fast?: number;
  normal?: number;
  slow?: number;
  /** Per-child stagger delay for recipes/expansions (v0.4.0). */
  stagger?: number;
  [key: string]: unknown;
}

export interface ElementLink {
  slideId: string;
  [key: string]: unknown;
}

export interface ElementBase {
  id: string;
  type: "text" | "image" | "shape" | "table" | "chart" | "media" | "svg" | "connector" | "group";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  opacity?: number;
  radius?: number;
  link?: ElementLink;
  /** v0.7.0: element name for the selection panel. */
  name?: string;
  /** v0.7.0: hide element from selection panel without deleting it. */
  hidden?: boolean;
  [key: string]: unknown;
}

export interface TextElement extends ElementBase {
  type: "text";
  html: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;
  color?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  lineHeight?: number;
}

export interface ImageElement extends ElementBase {
  type: "image";
  src: string;
  fit?: "cover" | "contain" | "fill";
}

export interface ShapeElement extends ElementBase {
  type: "shape";
  shape: "rect" | "ellipse" | "line";
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}

/** Table cell: sanitized inline html subset + optional presentation hints (Bento model). */
export interface TableCell {
  html: string;
  align?: "left" | "center" | "right";
  color?: string;
  bg?: string;
  bold?: boolean;
  [key: string]: unknown;
}

export interface TableRow {
  cells: TableCell[];
  [key: string]: unknown;
}

/** Column width in canvas coordinate units (scales linearly with size). */
export interface TableColumn {
  w: number;
  [key: string]: unknown;
}

export interface TableStyle {
  headerBg?: string;
  zebra?: boolean;
  borderColor?: string;
  cellPad?: number;
  radius?: number;
  [key: string]: unknown;
}

export interface TableElement extends ElementBase {
  type: "table";
  columns: TableColumn[];
  rows: TableRow[];
  header?: boolean;
  style?: TableStyle;
}

/**
 * Chart element: `option` is an ECharts-shaped PURE-JSON object (no functions,
 * no executable strings). `source` references a same-slide table element id.
 */
export interface ChartElement extends ElementBase {
  type: "chart";
  option: Record<string, unknown>;
  preset?: string;
  source?: string;
}

export interface MediaElement extends ElementBase {
  type: "media";
  kind: "video" | "audio";
  src: string;
  poster?: string;
  fit?: "cover" | "contain" | "fill";
  controls?: boolean;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
}

export interface SvgElement extends ElementBase {
  type: "svg";
  asset?: string;
  markup?: string;
  css?: string;
}

/** v0.7.0 additive element types (hosted via Path B, never a second truth source). */
export interface ConnectorElement extends ElementBase {
  type: "connector";
  from: { x: number; y: number };
  to: { x: number; y: number };
  arrow?: "none" | "end" | "both";
  color?: string;
  strokeWidth?: number;
}
export interface GroupElement extends ElementBase {
  type: "group";
  elements: PpjsElement[];
}
export type PpjsElement =
  | TextElement
  | ImageElement
  | ShapeElement
  | TableElement
  | ChartElement
  | MediaElement
  | SvgElement
  | ConnectorElement
  | GroupElement;

export interface Transition {
  type: string;
  durationMs?: number;
  easing?: string;
  [key: string]: unknown;
}

export interface Trigger {
  type: "onClick" | "withPrevious" | "afterPrevious";
  [key: string]: unknown;
}

/**
 * Pure-data condition expression (v0.4.0, json-only). No functions, no
 * executable code — evaluated by the kernel against {facts, seed, key}, so
 * the same doc + seed always yields the same schedule (motionary
 * resolveRandom discipline: order-independent, hash-of-path seeded).
 */
export type CondExpr =
  | { op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte"; key: string; value: boolean | number | string }
  | { op: "exists"; key: string }
  | { op: "random"; p: number }
  | { op: "all" | "any"; of: CondExpr[] }
  | { op: "not"; of: CondExpr };

/** Max nesting depth of a condition expression (lint error beyond this). */
export const MAX_COND_DEPTH = 8;
/** Max nesting depth of parallel/sequence group nodes (validate error). */
export const MAX_GROUP_DEPTH = 8;

export interface Step {
  id: string;
  order: number;
  trigger: Trigger;
  actions: PpjsAction[];
  /** Pure-data condition; false at schedule time ⇒ the whole step is skipped. (json-only) */
  when?: CondExpr;
  [key: string]: unknown;
}

export interface ActionBase {
  type: string;
  targetShapeIds?: string[];
  kind?: "entrance" | "emphasis" | "exit" | "path";
  effect?: string;
  direction?: string;
  /** Per-paragraph animation index (PowerPoint 按段落); validated, not yet UI-editable. */
  paragraph?: number;
  /** Duration in ms, or a motion-token reference like "motion.fast" (v0.4.0). */
  durationMs?: number | string;
  /** Delay in ms, or a motion-token reference like "motion.stagger" (v0.4.0). */
  delayMs?: number | string;
  easing?: string;
  /** Pure-data condition; false at schedule time ⇒ node skipped. (json-only) */
  when?: CondExpr;
  [key: string]: unknown;
}

export interface FadeInAction extends ActionBase {
  type: "fadeIn";
}
export interface FadeOutAction extends ActionBase {
  type: "fadeOut";
}
export interface MoveAction extends ActionBase {
  type: "move";
  dx?: number;
  dy?: number;
}
export interface WaitAction extends ActionBase {
  type: "wait";
}
export interface GroupActionBase extends ActionBase {
  /** Stable node id (unique within the slide). (v0.4.0) */
  id?: string;
  /**
   * Group-level trigger (json-only — PowerPoint has no group triggers).
   * Absent ⇒ the group inherits its step's click-group semantics.
   */
  trigger?: Trigger;
}

export interface ParallelAction extends GroupActionBase {
  type: "parallel";
  actions: PpjsAction[];
}
export interface SequenceAction extends GroupActionBase {
  type: "sequence";
  actions: PpjsAction[];
}

export type PpjsAction =
  | FadeInAction
  | FadeOutAction
  | MoveAction
  | WaitAction
  | ParallelAction
  | SequenceAction;

export interface Slide {
  id: string;
  name?: string;
  background?: string;
  notes?: string;
  transition?: Transition;
  elements: PpjsElement[];
  steps?: Step[];
  /** v0.7.0 additive: hidden / skipped in presentation, layout binding, timing & background. */
  hidden?: boolean;
  layoutId?: string;
  backgroundImage?: { src: string; fit?: "cover" | "contain" | "fill"; opacity?: number };
  backgroundGradient?: { stops: Array<{ at: number; color: string }>; angle?: number; type?: "linear" | "radial" };
  advance?: { afterMs?: number; onClick?: boolean };
  [key: string]: unknown;
}

export interface PpjsDoc {
  format: typeof FORMAT;
  version: number;
  docId: string;
  title: string;
  ratio: Ratio;
  size?: Size;
  theme: Theme;
  meta?: DocMeta;
  assets?: Record<string, string>;
  fonts?: FontDecl[];
  motionTokens?: MotionTokens;
  /** Deck-level animation facts consumed by `when` conditions (v0.4.0, json-only). */
  motionFacts?: Record<string, boolean | number | string>;
  /** Seed for seeded condition evaluation (default 1; motionary discipline). */
  motionSeed?: number;
  /** v0.7.0 additive: masters/layouts, footer, playback and section grouping. */
  masters?: Array<{
    id: string;
    name: string;
    background?: string;
    theme?: Partial<Theme>;
    layouts: Array<{ id: string; name: string; elements?: Array<Record<string, unknown>>; background?: string }>;
  }>;
  footer?: { date?: string; showDate?: boolean; showNumber?: boolean; text?: string };
  playback?: { loop?: boolean; autoAdvanceMs?: number };
  slides: Slide[];
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Defaults (canon omits values equal to these; normalize restores them)
// ---------------------------------------------------------------------------

export interface PpjsDefaults {
  rotation: number;
  opacity: number;
  radius: number;
  fit: "cover" | "contain" | "fill";
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  fontWeight: number;
  lineHeight: number;
  delayMs: number;
  easing: string;
  fadeInKind: "entrance" | "emphasis" | "exit" | "path";
  tableHeader: boolean;
  tableZebra: boolean;
  mediaControls: boolean;
  mediaAutoplay: boolean;
  mediaLoop: boolean;
  mediaMuted: boolean;
}

export const DEFAULTS: PpjsDefaults = {
  rotation: 0,
  opacity: 1,
  radius: 0,
  fit: "cover",
  align: "left",
  valign: "top",
  fontWeight: 400,
  lineHeight: 1.2,
  delayMs: 0,
  easing: "ease-out",
  fadeInKind: "entrance",
  tableHeader: true,
  tableZebra: false,
  mediaControls: true,
  mediaAutoplay: false,
  mediaLoop: false,
  mediaMuted: true,
};

// ---------------------------------------------------------------------------
// Ratio / size
// ---------------------------------------------------------------------------

export const BASE_4K_HEIGHT = 2160;

export const RATIO_SIZES: Record<Exclude<Ratio, "custom">, Size> = {
  "16:9": { width: 3840, height: 2160 },
  "4:3": { width: 2880, height: 2160 },
};

/** Resolve the effective canvas size for a doc (declared size wins). */
export function resolveSize(doc: Pick<PpjsDoc, "ratio" | "size">): Size {
  if (doc.size && isFiniteNumber(doc.size.width) && isFiniteNumber(doc.size.height)) {
    return { width: doc.size.width, height: doc.size.height };
  }
  if (doc.ratio === "custom") {
    // custom without an explicit size is invalid; validation reports it.
    return { width: 0, height: 0 };
  }
  return { ...RATIO_SIZES[doc.ratio] };
}

/** Linear scale of a canvas against the 4K baseline height. */
export function scaleOf(size: Size): number {
  return size.height / BASE_4K_HEIGHT;
}

// ---------------------------------------------------------------------------
// Deterministic id minting
// ---------------------------------------------------------------------------

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Mint a deterministic id: `<prefix>-N` where N is the smallest positive
 * integer not colliding with any existing id of the same prefix inside `doc`.
 * Deterministic given (doc, prefix) — safe for both UI and generators.
 */
export function mintId(
  doc: Pick<PpjsDoc, "slides">,
  prefix: string,
  scope?: Slide,
): string {
  const used = new Set<string>();
  for (const s of doc.slides) {
    used.add(s.id);
    for (const el of s.elements) used.add(el.id);
    for (const st of s.steps ?? []) {
      used.add(st.id);
      collectActionIds(st.actions, used);
    }
    if (scope === undefined) continue;
  }
  if (scope) {
    for (const el of scope.elements) used.add(el.id);
  }
  let n = 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

function collectActionIds(actions: PpjsAction[] | undefined, used: Set<string>): void {
  for (const a of actions ?? []) {
    if (typeof a.id === "string") used.add(a.id);
    if (a.type === "parallel" || a.type === "sequence") collectActionIds(a.actions, used);
  }
}

function randomUUID(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  // Deterministic fallback for environments without crypto.randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Mint a fresh docId at document creation time (never regenerated). */
export function mintDocId(): string {
  return randomUUID();
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

export function newTextElement(partial: { id: string } & Partial<TextElement>): TextElement {
  return { ...partial, type: "text" } as TextElement;
}

export function newImageElement(partial: { id: string; src: string } & Partial<ImageElement>): ImageElement {
  return { ...partial, type: "image" } as ImageElement;
}

export function newShapeElement(partial: { id: string; shape: ShapeElement["shape"] } & Partial<ShapeElement>): ShapeElement {
  return { ...partial, type: "shape" } as ShapeElement;
}

export function newTableElement(partial: { id: string; columns: TableColumn[]; rows: TableRow[] } & Partial<TableElement>): TableElement {
  return { ...partial, type: "table" } as TableElement;
}

export function newChartElement(partial: { id: string; option: Record<string, unknown> } & Partial<ChartElement>): ChartElement {
  return { ...partial, type: "chart" } as ChartElement;
}

export function newMediaElement(partial: { id: string; kind: MediaElement["kind"]; src: string } & Partial<MediaElement>): MediaElement {
  return { ...partial, type: "media" } as MediaElement;
}

export function newSvgElement(partial: { id: string } & Partial<SvgElement>): SvgElement {
  return { ...partial, type: "svg" } as SvgElement;
}

export function newStep(
  doc: Pick<PpjsDoc, "slides">,
  slide: Slide,
  partial: { id?: string; order?: number; trigger?: Trigger; actions?: PpjsAction[] },
): Step {
  const order = partial.order ?? (slide.steps ?? []).reduce((m, s) => Math.max(m, s.order + 1), 0);
  return {
    id: partial.id ?? mintId(doc, "step", slide),
    order,
    trigger: partial.trigger ?? { type: "onClick" },
    actions: partial.actions ?? [],
  };
}

export function newSlide(
  doc: Pick<PpjsDoc, "slides">,
  partial: { id?: string; name?: string; background?: string; notes?: string; transition?: Transition; elements?: PpjsElement[]; steps?: Step[] },
): Slide {
  return {
    id: partial.id ?? mintId(doc, "slide"),
    name: partial.name,
    background: partial.background,
    notes: partial.notes,
    transition: partial.transition,
    elements: partial.elements ?? [],
    steps: partial.steps ?? [],
  };
}

export function newAction(partial: PpjsAction): PpjsAction {
  return partial;
}

// ---------------------------------------------------------------------------
// Animation cascade (v0.3.0): deleting an element must cascade-delete its
// animations at WRITE time — orphan animation filtering at read time is
// forbidden (lint contract). Orphan animation in a file → `spctl validate`
// reports an error with a precise path.
// ---------------------------------------------------------------------------

/** Remove every action targeting `elementId` (recursively through groups). */
function pruneActions(actions: PpjsAction[], elementId: string, changed: { v: boolean }): PpjsAction[] {
  const out: PpjsAction[] = [];
  for (const a of actions) {
    if (a.type === "parallel" || a.type === "sequence") {
      const children = pruneActions(a.actions, elementId, changed);
      if (children.length === 0) {
        changed.v = true; // empty group dies with its targets
        continue;
      }
      out.push({ ...a, actions: children });
      continue;
    }
    if (Array.isArray(a.targetShapeIds) && a.targetShapeIds.includes(elementId)) {
      changed.v = true;
      if (a.targetShapeIds.length > 1) {
        out.push({ ...a, targetShapeIds: a.targetShapeIds.filter((t) => t !== elementId) });
      }
      continue; // single-target action dies with the element
    }
    out.push(a);
  }
  return out;
}

/**
 * Cascade-clean a slide's animation data after an element was deleted:
 * removes its actions, drops empty steps, reindexes `order` 0..n-1.
 * Mutates the given slide. Returns true if anything changed.
 */
export function cascadeRemoveElementAnimations(slide: Slide, elementId: string): boolean {
  if (!slide.steps || slide.steps.length === 0) return false;
  const changed = { v: false };
  const next: Step[] = [];
  for (const st of slide.steps) {
    const actions = pruneActions(st.actions ?? [], elementId, changed);
    if (actions.length > 0) next.push({ ...st, actions });
    else changed.v = true; // empty step dropped
  }
  if (!changed.v) return false;
  next.forEach((st, i) => (st.order = i));
  slide.steps = next;
  return true;
}

/** Reindex a slide's step orders to 0..n-1 (after delete / reorder). */
export function reindexSteps(slide: Slide): void {
  if (!slide.steps) return;
  slide.steps.forEach((st, i) => (st.order = i));
}

/**
 * Semantic animation presets (kernel-level; the UI picks intent, the kernel
 * expands a legal step sequence). Applied to one slide, replacing its steps.
 */
export type AnimationPreset = "sequential-fade" | "title-then-content" | "none";

export function applyAnimationPreset(doc: PpjsDoc, slide: Slide, preset: AnimationPreset): void {
  if (preset === "none") {
    slide.steps = [];
    return;
  }
  const els = slide.elements;
  if (els.length === 0) {
    slide.steps = [];
    return;
  }
  const mkStep = (order: number, trigger: Trigger["type"], action: PpjsAction): Step => ({
    id: mintId(doc, "step", slide),
    order,
    trigger: { type: trigger },
    actions: [action],
  });
  const steps: Step[] = [];
  if (preset === "sequential-fade") {
    els.forEach((el, i) => {
      steps.push(
        mkStep(i, i === 0 ? "onClick" : "afterPrevious", {
          type: "fadeIn",
          kind: "entrance",
          effect: "fade",
          targetShapeIds: [String(el.id)],
          durationMs: 500,
          easing: "ease-out",
        }),
      );
    });
  } else {
    // title-then-content: first title-ish element on click, the rest chained.
    const title = els.find((e) => e.type === "text") ?? els[0];
    const rest = els.filter((e) => e.id !== title.id);
    steps.push(
      mkStep(0, "onClick", {
        type: "fadeIn",
        kind: "entrance",
        effect: "fade",
        targetShapeIds: [String(title.id)],
        durationMs: 500,
        easing: "ease-out",
      }),
    );
    rest.forEach((el, i) => {
      steps.push(
        mkStep(i + 1, "afterPrevious", {
          type: "fadeIn",
          kind: "entrance",
          effect: "fade",
          targetShapeIds: [String(el.id)],
          durationMs: 400,
          delayMs: 120 * i,
          easing: "ease-out",
        }),
      );
    });
  }
  slide.steps = steps;
}

// ---------------------------------------------------------------------------
// Starter deck
// ---------------------------------------------------------------------------

/** v0.5.5 · PowerPoint-style placeholder prompts (real text elements, never fake overlay). */
export const PLACEHOLDER_TITLE_TEXT = "单击此处添加标题";
export const PLACEHOLDER_SUBTITLE_TEXT = "单击此处添加副标题";

/**
 * Real `.ppjs` text elements for a blank / newly inserted slide.
 * Geometry and font sizes scale linearly from the 2160-height 4K baseline
 * (see docs/format.md 4K-magnitude floors: title >= 84, body >= 42).
 * No schema change: these are ordinary TextElement records.
 */
export function placeholderElements(
  slideId: string,
  size: { width: number; height: number },
  theme: Theme,
): TextElement[] {
  const sx = size.width / 3840;
  const sy = size.height / 2160;
  const font = theme.fontFamily ?? "DengXian, SimSun, sans-serif";
  const color = theme.color ?? "#F2F0EA";
  return [
    newTextElement({
      id: `${slideId}-title`,
      x: Math.round(420 * sx),
      y: Math.round(620 * sy),
      w: Math.round(3000 * sx),
      h: Math.round(360 * sy),
      html: PLACEHOLDER_TITLE_TEXT,
      fontSize: Math.round(180 * sy),
      fontFamily: font,
      fontWeight: 700,
      color,
      align: "left",
      valign: "middle",
      lineHeight: 1.1,
    }),
    newTextElement({
      id: `${slideId}-subtitle`,
      x: Math.round(420 * sx),
      y: Math.round(1060 * sy),
      w: Math.round(3000 * sx),
      h: Math.round(240 * sy),
      html: PLACEHOLDER_SUBTITLE_TEXT,
      fontSize: Math.round(96 * sy),
      fontFamily: font,
      fontWeight: 400,
      color,
      align: "left",
      valign: "top",
      lineHeight: 1.2,
    }),
  ];
}

export function createStarterDeck(
  title: string,
  opts?: { ratio?: Ratio; size?: Size },
): PpjsDoc {
  const ratio: Ratio = opts?.ratio ?? "16:9";
  const size = opts?.size ?? (ratio === "custom" ? undefined : { ...RATIO_SIZES[ratio] });
  const doc: PpjsDoc = {
    format: FORMAT,
    version: VERSION,
    docId: mintDocId(),
    title,
    ratio,
    ...(size ? { size } : {}),
    theme: {
      background: "#101418",
      color: "#F2F0EA",
      accent: "#FF9E8A",
      fontFamily: "DengXian, SimSun, sans-serif",
    },
    meta: { author: "", company: "", subject: "", event: "" },
    assets: {},
    fonts: [],
    motionTokens: { fast: 300, normal: 600, slow: 1200 },
    slides: [],
  };
  const cover: Slide = newSlide(doc, {
    id: "s1",
    name: "封面",
    background: "#101418",
    notes: "",
    elements: [
      newTextElement({
        id: "title",
        x: 288,
        y: 900,
        w: 3264,
        h: 540,
        html: title,
        fontSize: 252,
        fontFamily: "DengXian, SimSun, sans-serif",
        fontWeight: 800,
        color: "#F2F0EA",
        align: "left",
        valign: "top",
        lineHeight: 1.05,
      }),
    ],
    steps: [],
  });
  doc.slides.push(cover);
  return doc;
}

// ---------------------------------------------------------------------------
// Parse / serialize plumbing shared by canon.ts and the app
// ---------------------------------------------------------------------------

/**
 * Normalize a parsed document: fill omitted defaults back in so that
 * parse(canon(doc)) deep-equals normalize(parse(doc)).
 * Normalization never deletes or renames fields (forward compatibility).
 */
export function normalize(raw: unknown): PpjsDoc {
  return normalizeValue(raw) as PpjsDoc;
}

function normalizeValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalizeValue);
  if (v === null || typeof v !== "object") return v;
  const obj = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(obj)) {
    out[k] = normalizeValue(val);
  }
  applyDefaults(out);
  return out;
}

function applyDefaults(obj: Record<string, unknown>): void {
  // Element base defaults
  if (typeof obj.type === "string" && ELEMENT_TYPES.includes(obj.type)) {
    if (obj.rotation === undefined) obj.rotation = DEFAULTS.rotation;
    if (obj.opacity === undefined) obj.opacity = DEFAULTS.opacity;
    if (obj.radius === undefined) obj.radius = DEFAULTS.radius;
    if ((obj.type === "image" || obj.type === "media") && obj.fit === undefined) obj.fit = DEFAULTS.fit;
    if (obj.type === "text") {
      if (obj.fontWeight === undefined) obj.fontWeight = DEFAULTS.fontWeight;
      if (obj.align === undefined) obj.align = DEFAULTS.align;
      if (obj.valign === undefined) obj.valign = DEFAULTS.valign;
      if (obj.lineHeight === undefined) obj.lineHeight = DEFAULTS.lineHeight;
    }
    if (obj.type === "table") {
      if (obj.header === undefined) obj.header = DEFAULTS.tableHeader;
    }
    if (obj.type === "media") {
      if (obj.controls === undefined) obj.controls = DEFAULTS.mediaControls;
      if (obj.autoplay === undefined) obj.autoplay = DEFAULTS.mediaAutoplay;
      if (obj.loop === undefined) obj.loop = DEFAULTS.mediaLoop;
      if (obj.muted === undefined) obj.muted = DEFAULTS.mediaMuted;
    }
  }
  // Action defaults
  if (typeof obj.type === "string" && isActionType(obj.type)) {
    if (obj.delayMs === undefined) obj.delayMs = DEFAULTS.delayMs;
    if (obj.easing === undefined) obj.easing = DEFAULTS.easing;
    if (obj.type === "fadeIn" && obj.kind === undefined) obj.kind = DEFAULTS.fadeInKind;
  }
}

export const ELEMENT_TYPES: readonly string[] = ["text", "image", "shape", "table", "chart", "media", "svg", "connector", "group"];

export function isActionType(t: string): boolean {
  return ["fadeIn", "fadeOut", "move", "wait", "parallel", "sequence"].includes(t);
}
