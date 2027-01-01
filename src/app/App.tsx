import { useCallback, useEffect, useRef, useState } from "react";
// SlideKit is installed locally from the release tarball (@local/slidekit).
import { createEditor } from "@local/slidekit";
import "@local/slidekit/style.css";
import { createStarterDeck, placeholderElements, PLACEHOLDER_TITLE_TEXT, PLACEHOLDER_SUBTITLE_TEXT,
  resolveSize, type PpjsDoc, type Ratio, type MotionTokens, type Theme,
} from "../model";
import { validateDoc } from "../validate";
import { serializeCanon, parseCanon } from "../canon";
import { rescalePpjs, toSlideKit, fromSlideKit, type SlideKitDeck } from "../adapter/slidekitAdapter";
import { syncSurfaces, type SurfaceHooks } from "./surfaces";
import { Inspector } from "./Inspector";
import { BasicFeaturesPanel } from "./BasicFeaturesPanel";
import { exportPptxInBrowser, importPptxInBrowser } from "./pptxBrowser";
import type { DeckApi } from "./basicCommands";
import { AnimationPane } from "./AnimationPane";
import { AnimHistory, animCascadeElement, animStateFromDoc, mergeStepsIntoDoc } from "./animStore";
import { PresentationEngine } from "../anim/engine";
import { SlidekitPort } from "../anim/slidekitPort";
import { PresentController } from "./presentController";
import { getThemeStore, type ThemeStore } from "../theme/themeStore";
import { ThemePanel } from "../theme/ThemePanel";
import { UpdateBadge } from "./UpdateBadge";
import { Ribbon, RIBBON_TABS, type RibbonCtx, type TaskTab } from "./Ribbon";
import { Backstage } from "./Backstage";
import { hasSkLabel, hasSkMenu, clickSkLabel, clickSkMenu, readSkZoom, setSkZoom, fitSkZoom } from "./skCommands";
import { fingerprintDeck, makeCompoundTx, runCompoundUndo, runCompoundRedo,
  type CompoundTx } from "./undoGroup";
import { isEmbeddedHtmlMode, readEmbeddedDoc, saveEmbeddedHtml } from "./embeddedDoc";
import { DistUpdatePanel } from "./DistUpdatePanel";
import { webShellPort, WEB_CAPABILITIES, type ShellCapabilities, type ShellPort,
  type RecentEntry, type FontInfo, type EmbeddedFont } from "../shell/port";

const APP_VERSION = "0.5.0";

function injectFontFace(family: string, dataUri: string) {
  const style = document.createElement("style");
  style.dataset.spFont = family;
  style.textContent = `@font-face { font-family: "${family.replace(/"/g, "")}"; src: url("${dataUri}"); }`;
  document.head.appendChild(style);
}

type EditorHandle = {
  element: HTMLElement;
  getDocument: () => SlideKitDeck;
  setDocument: (doc: SlideKitDeck) => void;
  on: (event: string, handler: (payload?: unknown) => void) => () => void;
  addSlide: (slide?: Record<string, unknown>, index?: number) => string;
  addElement: (type: string, patch?: Record<string, unknown>) => string;
  updateElement: (id: string, patch: Record<string, unknown>) => void;
  updateSlide: (id: string, patch: Record<string, unknown>) => void;
  present: () => void;
  exitPresent: () => void;
  undo: () => void;
  redo: () => void;
  destroy: () => void;
  [key: string]: unknown;
};

/** Inspector snapshot: selection + current slide + deck, rebuilt on every tick. */
export interface EditorSnap {
  selected: string[];
  slide: { id: string; elements: Array<Record<string, unknown>> } | undefined;
  doc: SlideKitDeck | null;
}

/** Minimal editable core for acceptance ③: create/edit/add-shape/save/reopen. */
function ppjsToDeckForLoad(doc: PpjsDoc): SlideKitDeck {
  const { value } = toSlideKit(doc);
  return value;
}

function downloadPpjs(doc: PpjsDoc, filename: string): string | null {
  const issues = validateDoc(doc);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) {
    return `无法保存：${errors.length} 个校验错误，第一个：${errors[0].path}: ${errors[0].message}`;
  }
  const text = serializeCanon(doc);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return null;
}

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  /** v0.5.5: in-memory placeholder prompts (deck element id → prompt text). Never stored in .ppjs. */
  const placeholderPromptsRef = useRef<Map<string, string>>(new Map());
  /** v0.6.0 Step 0: compound undo group for "new slide + placeholders" (one Ctrl+Z). */
  const compoundTxRef = useRef<CompoundTx | null>(null);
  const themeStoreRef = useRef<ThemeStore | null>(null);
  if (!themeStoreRef.current) themeStoreRef.current = getThemeStore();
  const [themeOpen, setThemeOpen] = useState(false);
  const themeAnchorRef = useRef<HTMLSpanElement>(null);
  // Theme hangs off data-sp-* attributes on <html> (CSS variables only).
  // Switching it never touches the deck and never rebuilds the editor.
  useEffect(() => {
    const store = themeStoreRef.current!;
    store.start();
    const off = store.subscribe(() => setThemeTick((t) => t + 1));
    return () => { off(); store.stop(); };
  }, []);
  // Popover dismissal: Esc or click/tap outside the anchor.
  useEffect(() => {
    if (!themeOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setThemeOpen(false);
    };
    const onPointer = (ev: PointerEvent) => {
      const root = themeAnchorRef.current;
      if (root && !root.contains(ev.target as Node)) setThemeOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, [themeOpen]);
  const editorRef = useRef<EditorHandle | null>(null);
  /** Deck-level motion layer (v0.4.0): tokens/facts/seed ride outside the SlideKit deck. */
  const docMotionRef = useRef<{ tokens?: MotionTokens; facts?: Record<string, boolean | number | string>; seed?: number }>({});
  const lastDeckRef = useRef<SlideKitDeck | null>(null);
  const assetsRef = useRef<Record<string, string>>({});
  const [status, setStatus] = useState("就绪");
  // v0.5.0 shell capabilities (injected narrow port; kernel stays Tauri-free)
  const shellRef = useRef<ShellPort>(webShellPort);
  const capsRef = useRef<ShellCapabilities>(WEB_CAPABILITIES);
  const deckToMergedRef = useRef<(() => PpjsDoc | null) | null>(null);
  const draftTimerRef = useRef<number | undefined>(undefined);
  const [caps, setCaps] = useState<ShellCapabilities>(WEB_CAPABILITIES);
  const filePathRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [installedFonts, setInstalledFonts] = useState<FontInfo[]>([]);
  const [embeddedFonts, setEmbeddedFonts] = useState<EmbeddedFont[]>([]);
  const [closeAsk, setCloseAsk] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [customWH, setCustomWH] = useState("2880x2160");
  const [uiTick, setUiTick] = useState(0);
  // v0.5.0-patch: PowerPoint-style host chrome state (UI only, zero kernel change)
  const [activeTab, setActiveTab] = useState("home");
  const [backstageOpen, setBackstageOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(true);
  const [taskTab, setTaskTab] = useState<TaskTab>("props");
  const [taskWidth, setTaskWidth] = useState(300);
  const [helpOpen, setHelpOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [themeTick, setThemeTick] = useState(0);
  const skRoot = () => containerRef.current?.querySelector<HTMLElement>(".slidekit") ?? null;
  // Keep host status bar zoom indicator in sync with SlideKit's own slider.
  useEffect(() => {
    setZoomPct(readSkZoom(skRoot()));
  }, [uiTick]);
  const snapRef = useRef<EditorSnap>({ selected: [], slide: undefined, doc: null });

  // --- v0.3.0 animation wiring ---
  const animHistRef = useRef<AnimHistory>(new AnimHistory({}, 100));
  const [, setAnimTick] = useState(0);
  const currentSlideIdRef = useRef<string>("");
  const prevElementIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const portModeRef = useRef<{ mode: "edit" | "present"; overlay: HTMLElement | null }>({ mode: "edit", overlay: null });
  const ppjsIdMapRef = useRef<Map<string, string>>(new Map()); // ppjs id → deck id
  const surfaceStatesRef = useRef<Map<string, { x: number; y: number; w: number; h: number; rotation: number; opacity: number }>>(new Map());
  const controllerRef = useRef<PresentController | null>(null);
  const engineRef = useRef<PresentationEngine | null>(null);

  const hooksRef = useRef<SurfaceHooks>({});
  hooksRef.current.resolveAsset = (key: string) => assetsRef.current[key];

  /** Build engine slide data + port lookup tables from a merged ppjs doc. */
  const syncAnimSurfaceRefs = useCallback((doc: PpjsDoc, deck: SlideKitDeck | null) => {
    const idMap = new Map<string, string>();
    const states = new Map<string, { x: number; y: number; w: number; h: number; rotation: number; opacity: number }>();
    const deckSlides = deck?.slides ?? [];
    for (const ds of deckSlides) {
      for (const el of (ds.elements as Array<Record<string, unknown>>) ?? []) {
        const ppjsId = typeof el.ppjsId === "string" ? el.ppjsId : String(el.id);
        idMap.set(ppjsId, String(el.id));
        if (String(ds.id) === currentSlideIdRef.current || ds.id === currentSlideIdRef.current) {
          states.set(ppjsId, {
            x: typeof el.x === "number" ? el.x : 0,
            y: typeof el.y === "number" ? el.y : 0,
            w: typeof el.width === "number" ? el.width : 100,
            h: typeof el.height === "number" ? el.height : 100,
            rotation: typeof el.rotation === "number" ? el.rotation : 0,
            opacity: typeof el.opacity === "number" ? el.opacity : 1,
          });
        }
      }
    }
    void doc;
    ppjsIdMapRef.current = idMap;
    surfaceStatesRef.current = states;
  }, []);

  const portRef = useRef<SlidekitPort | null>(null);
  if (!portRef.current) {
    portRef.current = new SlidekitPort(
      () => {
        if (portModeRef.current.mode === "present" && portModeRef.current.overlay) return portModeRef.current.overlay;
        const root = editorRef.current?.element;
        return root ? root.querySelector<HTMLElement>(".sk-world .sk-slide") : null;
      },
      () => surfaceStatesRef.current,
      (id) => ppjsIdMapRef.current.get(id) ?? id,
    );
    engineRef.current = new PresentationEngine(portRef.current, undefined, {
      onSlideEnd: () => void controllerRef.current?.advanceSlide(),
      onDeckEnd: () => controllerRef.current?.stop(),
      onSlideStart: () => void controllerRef.current?.backSlide(),
    });
  }

  /** Commit an extended-element data mutation through the SlideKit undo stack. */
  const commitExtended = useCallback((ppjsId: string, mutate: (data: Record<string, unknown>) => void) => {
    const editor = editorRef.current;
    if (!editor) return;
    const deck = editor.getDocument();
    for (const slide of deck.slides) {
      const deckEl = (slide.elements as Array<Record<string, unknown>>).find((e) => String(e.id) === ppjsId);
      if (deckEl && deckEl.ppjsType) {
        const data = JSON.parse(JSON.stringify(deckEl.ppjsData ?? {})) as Record<string, unknown>;
        mutate(data);
        editor.updateElement(String(deckEl.id), { ppjsData: data });
        return;
      }
    }
  }, []);

  // surface hooks: table cell edits + column width drags (same undo stack)
  useEffect(() => {
    hooksRef.current.onCellEdit = (ppjsId, r, c, html) => {
      commitExtended(ppjsId, (data) => {
        const rows = data.rows as Array<{ cells: Array<Record<string, unknown>> }>;
        if (rows?.[r]?.cells?.[c]) rows[r].cells[c].html = html;
      });
    };
    hooksRef.current.onColumnWidth = (ppjsId, col, newW, otherW) => {
      commitExtended(ppjsId, (data) => {
        const cols = data.columns as Array<{ w: number }>;
        if (cols?.[col - 1] && cols?.[col]) {
          cols[col - 1].w = newW;
          cols[col].w = otherW;
        }
      });
    };
  }, [commitExtended]);

  const loadPpjsIntoEditor = useCallback((doc: PpjsDoc, label: string) => {
    const issues = validateDoc(doc);
    const errors = issues.filter((i) => i.severity === "error");
    if (errors.length > 0) {
      setStatus(`打开失败：${errors[0].path}: ${errors[0].message}`);
      return;
    }
    const deck = ppjsToDeckForLoad(doc);
    placeholderPromptsRef.current = new Map();
    assetsRef.current = typeof doc.assets === "object" && doc.assets !== null ? { ...doc.assets } : {};
    currentSlideIdRef.current = String(doc.slides[0]?.id ?? "");
    editorRef.current?.setDocument(deck);
    lastDeckRef.current = deck;
    animHistRef.current.reset(animStateFromDoc(doc));
    docMotionRef.current = { tokens: doc.motionTokens, facts: doc.motionFacts, seed: doc.motionSeed };
    syncAnimSurfaceRefs(doc, deck);
    setRatio(doc.ratio);
    dirtyRef.current = false;
    setStatus(`${label}（${doc.slides.length} 页，${deck.width}×${deck.height}）`);
  }, [syncAnimSurfaceRefs]);

  useEffect(() => {
    if (!containerRef.current || editorRef.current) return;
    let starter = createStarterDeck("未命名演示文稿");
    let embedded = false;
    if (isEmbeddedHtmlMode()) {
      try {
        const loaded = readEmbeddedDoc();
        if (loaded) {
          starter = loaded;
          embedded = true;
        }
      } catch (e) {
        setStatus(`内嵌文档读取失败：${(e as Error).message}`);
      }
    }
    const { value: deck, warnings } = toSlideKit(starter);
    if (warnings.length > 0) console.warn("starter deck adapter warnings:", warnings);
    const editor = (createEditor as unknown as (c: HTMLElement, o?: unknown) => EditorHandle)(containerRef.current, {
      document: deck,
      locale: "zh-CN",
      // Host chrome owns the tabs/Ribbon/status bar; SlideKit keeps its
      // thumbnail pane (same-source rendering) and the editing canvas.
      ui: { toolbar: false, thumbnails: true, inspector: false },
    });
    editorRef.current = editor;
    lastDeckRef.current = deck;

    // repaint extended surfaces + refresh inspector on any editor mutation.
    // Facade events only (SlideKit 0.2.0 exposes change/selectionChange/
    // slideChange/error through createEditor's `on`; no internal store).
    let raf = 0;
    let selIds: string[] = [];
    let slideId: string = deck.slides[0]?.id ?? "";
    currentSlideIdRef.current = slideId;
    const refresh = () => {
      const cur = editor.getDocument();
      lastDeckRef.current = cur;
      snapRef.current = {
        selected: selIds,
        slide: cur.slides.find((s) => s.id === slideId) as EditorSnap["slide"],
        doc: cur,
      };
      setUiTick((t) => t + 1);
    };
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const root = containerRef.current;
        const cur = editor.getDocument();
        if (root) syncSurfaces(root, cur, hooksRef.current);
        // Write-time cascade: element deleted → its animations are removed
        // from the anim store (never read-time filtering).
        for (const slide of cur.slides) {
          const ids = new Set(((slide.elements as Array<Record<string, unknown>>) ?? []).map((e) => String(e.ppjsId ?? e.id)));
          const prev = prevElementIdsRef.current.get(String(slide.id));
          if (prev) {
            for (const gone of prev) {
              if (!ids.has(gone)) animCascadeElement(animHistRef.current, String(slide.id), gone);
            }
          }
          prevElementIdsRef.current.set(String(slide.id), ids);
        }
        dirtyRef.current = true;
        if (capsRef.current.desktop && draftTimerRef.current === undefined) {
          draftTimerRef.current = window.setTimeout(() => {
            draftTimerRef.current = undefined;
            const doc = deckToMergedRef.current?.();
            if (doc) void shellRef.current.saveDraft(serializeCanon(doc));
          }, 2000);
        }
        refresh();
      });
    };
    const off = [
      editor.on("change", schedule),
      editor.on("slideChange", (p) => {
        slideId = String((p as { id?: string })?.id ?? slideId);
        currentSlideIdRef.current = slideId;
        schedule();
      }),
      editor.on("selectionChange", (p) => {
        selIds = ((p as { ids?: string[] })?.ids ?? []).map(String);
        schedule();
      }),
    ];

    // v0.5.5: double-click capture runs BEFORE SlideKit's canvas dblclick,
    // clearing the placeholder prompt from the real .ppjs element so its
    // Tiptap editor opens on an empty paragraph. Never rebuilds the editor.
    const onDblClickCapture = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      const node = target?.closest?.("[data-element-id]") as HTMLElement | null;
      const id = node?.dataset.elementId;
      const prompt = id ? placeholderPromptsRef.current.get(id) : undefined;
      if (!id || !prompt) return;
      const cur = editor.getDocument();
      const el = (cur.slides.find((s) => String(s.id) === slideId)?.elements as Array<Record<string, unknown>> | undefined)
        ?.find((x) => String(x.id) === id);
      if (!el) return;
      const content = el.content as { content?: Array<{ content?: Array<{ text?: string }> }> } | undefined;
      const plain = content?.content?.[0]?.content?.[0]?.text ?? "";
      if (plain === prompt) {
        placeholderPromptsRef.current.delete(id);
        editor.updateElement(id, { content: { type: "doc", content: [{ type: "paragraph", content: [] }] } });
      }
    };
    containerRef.current.addEventListener("dblclick", onDblClickCapture, true);

    if (embedded) {
      docMotionRef.current = {
        tokens: starter.motionTokens, facts: starter.motionFacts, seed: starter.motionSeed,
      };
      animHistRef.current.reset(animStateFromDoc(starter));
      setRatio(starter.ratio);
      syncAnimSurfaceRefs(starter, deck);
      queueMicrotask(() => registerPromptsFromDeck());
      setStatus(`已打开单文件分发态（${starter.slides.length} 页，${deck.width}×${deck.height}）`);
    } else {
      setStatus("就绪（新建空白文档）");
    }
    return () => {
      containerRef.current?.removeEventListener("dblclick", onDblClickCapture, true);
      off.forEach((fn) => fn());
      if (raf) cancelAnimationFrame(raf);
      editor.destroy();
      editorRef.current = null;
    };
  }, []);

  /** v0.5.5: convert .ppjs placeholder elements into SlideKit addElement patches via the same adapter. */
  const placeholderPatches = useCallback((size: { width: number; height: number }, theme: Theme) => {
    const probe: PpjsDoc = {
      format: "spower/slides", version: 1, docId: "placeholder-probe", title: "", ratio: "custom",
      size, theme, assets: {}, fonts: [], slides: [
        { id: "ph", elements: placeholderElements("ph", size, theme), steps: [] },
      ],
    };
    const deck = toSlideKit(probe).value;
    return (deck.slides[0].elements as Array<Record<string, unknown>>).map(({ id: _id, ...rest }) => rest);
  }, []);

  /** v0.5.5: register live deck placeholder prompts in memory (never written to .ppjs). */
  const registerPromptsFromDeck = useCallback(() => {
    const deck = editorRef.current?.getDocument();
    if (!deck) return;
    const map = new Map<string, string>();
    for (const slide of deck.slides) {
      for (const el of (slide.elements as Array<Record<string, unknown>>) ?? []) {
        const content = el.content as { content?: Array<{ content?: Array<{ text?: string }> }> } | undefined;
        const text = content?.content?.[0]?.content?.[0]?.text ?? "";
        if (text === PLACEHOLDER_TITLE_TEXT || text === PLACEHOLDER_SUBTITLE_TEXT) {
          map.set(String(el.id), text);
        }
      }
    }
    placeholderPromptsRef.current = map;
  }, []);

  const onNew = () => {
    let size: { width: number; height: number } | undefined;
    if (ratio === "16:9") size = { width: 3840, height: 2160 };
    else if (ratio === "4:3") size = { width: 2880, height: 2160 };
    else {
      const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(customWH.trim());
      if (!m) {
        setStatus("custom 尺寸格式应为 宽x高，如 2880x2160");
        return;
      }
      size = { width: parseInt(m[1], 10), height: parseInt(m[2], 10) };
    }
    const doc = createStarterDeck("未命名演示文稿", { ratio, size });
    if (doc.slides[0]) {
      doc.slides[0].elements = placeholderElements(String(doc.slides[0].id), size, doc.theme);
    }
    loadPpjsIntoEditor(doc, "新建空白文档");
    registerPromptsFromDeck();
  };

  const knownFontsRef = useRef<Set<string>>(new Set());

  /** Font not installed / not embedded → fall back to a real system font and write back. */
  const applyFontFallback = useCallback((doc: PpjsDoc) => {
    const known = knownFontsRef.current;
    if (known.size === 0) return;
    const fallback = known.has("Segoe UI") ? "Segoe UI" : [...known].sort()[0];
    const editor = editorRef.current;
    if (!editor) return;
    let fixed = 0;
    for (const slide of doc.slides) {
      for (const el of slide.elements ?? []) {
        const font = (el as { fontFamily?: unknown }).fontFamily;
        if (typeof font === "string" && font.trim() && !known.has(font) && !font.includes(",")) {
          editor.updateElement(String(el.id), { fontFamily: fallback });
          fixed++;
        }
      }
    }
    if (fixed > 0) setStatus(`字体回退：${fixed} 处不存在字体已写回为 ${fallback}`);
  }, []);

  const openPath = useCallback(async (path: string) => {
    const port = shellRef.current;
    try {
      const text = await port.readFile(path);
      const doc = parseCanon(text);
      const errors = validateDoc(doc).filter((i) => i.severity === "error");
      if (errors.length > 0) throw new Error(`${errors[0].path}: ${errors[0].message}`);
      loadPpjsIntoEditor(doc, `已打开 ${path.split(/[\\/]/).pop()}`);
      filePathRef.current = path;
      dirtyRef.current = false;
      setDraftNotice(null);
      applyFontFallback(doc);
      await port.pushRecent(path, doc.title || path);
      setRecent(await port.recentList());
      await port.clearDraft();
    } catch (e) {
      // Bad file → return to blank home with a clear message (never half-load).
      const starter = createStarterDeck("未命名演示文稿");
      loadPpjsIntoEditor(starter, "已回首页（新建空白文档）");
      filePathRef.current = null;
      setStatus(`打开失败（已回首页）：${(e as Error).message}`);
    }
  }, [loadPpjsIntoEditor, applyFontFallback]);

  // Shell bootstrap: narrow port injection, startup file, single instance, close handshake.
  useEffect(() => {
    let alive = true;
    let offOpen: (() => void) | undefined;
    let offClose: (() => void) | undefined;
    void (async () => {
      const port = await (window.__SPOWER_SHELL__ ?? Promise.resolve(webShellPort));
      if (!alive) return;
      shellRef.current = port;
      const c = await port.getCapabilities();
      if (!alive) return;
      capsRef.current = c;
      setCaps(c);
      if (!c.desktop) return;
      setRecent(await port.recentList());
      const [fonts, embedded] = await Promise.all([port.listFonts(), port.listEmbeddedFonts()]);
      if (!alive) return;
      setInstalledFonts(fonts);
      setEmbeddedFonts(embedded);
      knownFontsRef.current = new Set([
        ...fonts.map((f) => f.family),
        ...embedded.map((f) => f.family),
      ]);
      for (const f of embedded) injectFontFace(f.family, f.dataUri);
      offOpen = port.onOpenFile((p) => void openPath(p));
      offClose = port.onCloseRequest(() => {
        if (dirtyRef.current) setCloseAsk(true);
        else void port.confirmClose();
      });
      const startup = await port.takeStartupFile();
      if (startup) {
        await openPath(startup);
      } else if (await port.loadDraft()) {
        setDraftNotice("检测到未保存草稿，可点击恢复");
      }
    })();
    return () => {
      alive = false;
      offOpen?.();
      offClose?.();
      if (draftTimerRef.current !== undefined) window.clearTimeout(draftTimerRef.current);
    };
  }, [openPath]);

  const onOpen = () => {
    if (caps.desktop) {
      void (async () => {
        const path = await shellRef.current.pickOpenFile();
        if (path) await openPath(path);
      })();
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".ppjs,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const doc = parseCanon(text);
        loadPpjsIntoEditor(doc, `已打开 ${file.name}`);
      } catch (e) {
        setStatus(`打开失败：${(e as Error).message}`);
      }
    };
    input.click();
  };

  /** Deck → .ppjs with animation-store steps merged in. */
  const deckToMergedDoc = useCallback((): PpjsDoc | null => {
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return null;
    const { value: doc, warnings } = fromSlideKit(deck);
    for (const w of warnings) console.warn("adapter warning:", w);
    doc.motionTokens = docMotionRef.current.tokens ?? doc.motionTokens;
    doc.motionFacts = docMotionRef.current.facts ?? doc.motionFacts;
    doc.motionSeed = docMotionRef.current.seed ?? doc.motionSeed;
    const mergedAssets = doc.assets ?? (doc.assets = {});
    for (const [k, v] of Object.entries(assetsRef.current)) {
      // Explicitly embedded fonts ride in .ppjs assets (data URI), no schema change.
      if (k.startsWith("font:") && !(k in mergedAssets)) mergedAssets[k] = v;
    }
    return mergeStepsIntoDoc(doc, animHistRef.current);
  }, []);
  deckToMergedRef.current = deckToMergedDoc;

  /** Three-stage save chain: validate → render/compile check → atomic replace + read-back. */
  const saveToPath = useCallback(async (path: string): Promise<boolean> => {
    const doc = deckToMergedDoc();
    if (!doc) { setStatus("没有可保存的文档"); return false; }
    const issues = validateDoc(doc);
    const errors = issues.filter((i) => i.severity === "error");
    if (errors.length > 0) {
      setStatus(`无法保存：${errors.length} 个校验错误，第一个：${errors[0].path}: ${errors[0].message}`);
      return false;
    }
    const canonical = serializeCanon(doc);
    try {
      toSlideKit(parseCanon(canonical)); // render/compile check before touching disk
    } catch (e) {
      setStatus(`渲染校验失败，已取消保存：${(e as Error).message}`);
      return false;
    }
    if (!capsRef.current.desktop) {
      if (isEmbeddedHtmlMode()) {
        const name = `${(doc.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs.html`;
        const err = await saveEmbeddedHtml(canonical, name);
        if (err) { setStatus(err); return false; }
        dirtyRef.current = false;
        setStatus("已保存 .ppjs.html（仅替换文档块，外壳字节不变）");
        return true;
      }
      const err = downloadPpjs(doc, path);
      setStatus(err ?? `已保存 .ppjs（校验通过，canonical 序列化）`);
      return err === null;
    }
    const port = shellRef.current;
    try {
      let old = "";
      try { old = await port.readFile(path); } catch { /* new file: no snapshot */ }
      if (old) await port.snapshotBeforeSave(path, old);
      const res = await port.atomicWrite(path, canonical);
      if (!res.readBackEqual) { setStatus("保存失败：写后读回比对不一致"); return false; }
      filePathRef.current = path;
      dirtyRef.current = false;
      setDraftNotice(null);
      await port.clearDraft();
      await port.pushRecent(path, doc.title || path);
      setRecent(await port.recentList());
      setStatus(`已保存 ${path.split(/[\\/]/).pop()}（${res.bytes} 字节，原子替换 + 读回一致）`);
      return true;
    } catch (e) {
      setStatus(`保存失败：${(e as Error).message}`);
      return false;
    }
  }, [deckToMergedDoc]);

  const onSave = () => {
    if (caps.desktop) {
      void (async () => {
        let target = filePathRef.current;
        if (!target) {
          const doc = deckToMergedDoc();
          const name = `${(doc?.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs`;
          target = await shellRef.current.pickSavePath(name);
          if (!target) return setStatus("已取消另存");
        }
        await saveToPath(target);
      })();
      return;
    }
    const doc = deckToMergedDoc();
    if (!doc) return setStatus("没有可保存的文档");
    if (isEmbeddedHtmlMode()) {
      const name = `${(doc.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs.html`;
      void saveEmbeddedHtml(serializeCanon(doc), name).then((err) => {
        setStatus(err ?? "已保存 .ppjs.html（仅替换文档块，外壳字节不变）");
      });
      return;
    }
    const err = downloadPpjs(doc, `${(doc.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs`);
    setStatus(err ?? "已保存 .ppjs（校验通过，canonical 序列化）");
  };

  const onImportFont = () => {
    void (async () => {
      const picked = await shellRef.current.pickFontFile();
      if (typeof picked !== "string") return;
      try {
        const embedded = await shellRef.current.importFont(picked);
        injectFontFace(embedded.family, embedded.dataUri);
        assetsRef.current[`font:${embedded.family}`] = embedded.dataUri;
        knownFontsRef.current.add(embedded.family);
        setEmbeddedFonts((prev) => [...prev.filter((f) => f.family !== embedded.family), embedded]);
        const sel = snapRef.current.selected[0];
        if (sel) editorRef.current?.updateElement(sel, { fontFamily: embedded.family });
        setStatus(`已显式内嵌字体 ${embedded.family}（写入 .ppjs assets，体积与授权由用户确认）`);
      } catch (e) {
        setStatus(`字体导入失败：${(e as Error).message}`);
      }
    })();
  };

  const onReopen = () => {
    const doc = deckToMergedDoc();
    if (!doc) return setStatus("没有可重开的文档");
    loadPpjsIntoEditor(doc, "已重开（round trip：deck → .ppjs → deck）");
  };

  const onSwitchRatio = (target: Ratio) => {
    setRatio(target);
    if (target === "custom") return;
    const doc = deckToMergedDoc();
    if (!doc) return;
    const targetSize = target === "16:9" ? { width: 3840, height: 2160 } : { width: 2880, height: 2160 };
    const scaled = rescalePpjs(doc, targetSize);
    loadPpjsIntoEditor(scaled, `已切换到 ${target}（按 scale=${targetSize.height / resolveSize(doc).height} 线性换算）`);
  };

  const onApplyCustom = () => {
    const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(customWH.trim());
    if (!m) return setStatus("custom 尺寸格式应为 宽x高");
    const doc = deckToMergedDoc();
    if (!doc) return;
    const scaled = rescalePpjs(doc, { width: parseInt(m[1], 10), height: parseInt(m[2], 10) });
    scaled.ratio = "custom";
    loadPpjsIntoEditor(scaled, "已应用 custom 尺寸（线性换算）");
  };

  const onPresent = async () => {
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return;
    const doc = deckToMergedDoc();
    if (!doc) return;
    const issues = validateDoc(doc).filter((i) => i.severity === "error");
    if (issues.length > 0) return setStatus(`演示取消：文档有 ${issues.length} 个校验错误（${issues[0].path}）`);
    const transitions: Record<string, { type?: string; durationMs?: number; easing?: string } | undefined> = {};
    for (const slide of doc.slides) transitions[slide.id] = slide.transition as typeof transitions[string];
    const startIndex = Math.max(0, doc.slides.findIndex((s) => s.id === currentSlideIdRef.current));
    const controller = new PresentController(portRef.current!, engineRef.current!, editorRef.current!);
    controllerRef.current = controller;
    portModeRef.current = { mode: "present", overlay: null };
    syncAnimSurfaceRefs(doc, deck);
    // engine paint root switches to the overlay once it exists
    const origGetRoot = () => {
      const editorEl = editorRef.current?.element;
      const overlay = editorEl?.querySelector<HTMLElement>(".sk-presentation");
      if (overlay) {
        portModeRef.current.overlay = overlay;
        return overlay;
      }
      return editorEl ? editorEl.querySelector<HTMLElement>(".sk-world .sk-slide") : null;
    };
    void origGetRoot;
    try {
      await controller.start(doc, {
        hooks: hooksRef.current,
        startIndex,
        transitions,
        playback: doc.playback as { loop?: boolean; autoAdvanceMs?: number } | undefined,
        onState: () => setAnimTick((t) => t + 1),
      });
      setStatus("演示中（Esc 退出；单击推进）");
    } catch (e) {
      portModeRef.current = { mode: "edit", overlay: null };
      setStatus(`演示启动失败：${(e as Error).message}`);
    }
  };

  const onPreview = useCallback((groupIndex: number) => {
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck || !engineRef.current) return;
    const doc = deckToMergedDoc();
    if (!doc) return;
    const slide = doc.slides.find((s) => s.id === currentSlideIdRef.current) ?? doc.slides[0];
    if (!slide) return;
    const idMap = new Map<string, string>();
    const states = new Map<string, { x: number; y: number; w: number; h: number; rotation: number; opacity: number }>();
    const deckSlide = deck.slides.find((s) => String(s.id) === currentSlideIdRef.current || String((s as Record<string, unknown>).ppjsId) === currentSlideIdRef.current);
    for (const el of ((deckSlide?.elements ?? []) as Array<Record<string, unknown>>)) {
      const ppjsId = typeof el.ppjsId === "string" ? el.ppjsId : String(el.id);
      idMap.set(ppjsId, String(el.id));
      states.set(ppjsId, {
        x: typeof el.x === "number" ? el.x : 0,
        y: typeof el.y === "number" ? el.y : 0,
        w: typeof el.width === "number" ? el.width : 100,
        h: typeof el.height === "number" ? el.height : 100,
        rotation: typeof el.rotation === "number" ? el.rotation : 0,
        opacity: typeof el.opacity === "number" ? el.opacity : 1,
      });
    }
    ppjsIdMapRef.current = idMap;
    surfaceStatesRef.current = states;
    void doc;
    engineRef.current.loadDeck([
      {
        id: slide.id,
        width: doc.size?.width ?? 3840,
        height: doc.size?.height ?? 2160,
        motionTokens: docMotionRef.current.tokens ?? doc.motionTokens,
        motionFacts: docMotionRef.current.facts ?? doc.motionFacts,
        motionSeed: docMotionRef.current.seed ?? doc.motionSeed,
        transition: slide.transition,
        steps: (slide.steps ?? []).map((st) => ({ id: st.id, order: st.order, trigger: { type: st.trigger?.type ?? "onClick" }, actions: st.actions ?? [] })),
        elements: states,
      },
    ]);
    void engineRef.current.previewStep(groupIndex);
  }, [deckToMergedDoc]);

  // --- v0.5.0-patch host chrome commands (all delegate to real existing logic) ---
  const onSaveAs = () => {
    void (async () => {
      const doc = deckToMergedDoc();
      const name = `${(doc?.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs`;
      let target: string;
      if (caps.desktop) {
        const picked = await shellRef.current.pickSavePath(name);
        if (!picked) return setStatus("已取消另存");
        target = picked;
      } else {
        target = name;
      }
      await saveToPath(target);
    })();
  };
  const onUndo = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const tx = compoundTxRef.current;
    if (tx) {
      compoundTxRef.current = runCompoundUndo(
        tx,
        () => editor.undo(),
        () => fingerprintDeck(editor.getDocument()),
      );
      return;
    }
    editor.undo();
  };
  const onRedo = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const tx = compoundTxRef.current;
    if (tx) {
      compoundTxRef.current = runCompoundRedo(
        tx,
        () => editor.redo(),
        () => fingerprintDeck(editor.getDocument()),
      );
      return;
    }
    editor.redo();
  };
  const onNewSlide = () => {
    // v0.5.5: create the slide + real placeholder text elements through
    // SlideKit's own public commands (same undo stack, no editor rebuild).
    // v0.6.0 Step 0: group them into one logical Ctrl+Z / Ctrl+Y transaction.
    const editor = editorRef.current;
    if (!editor) return false;
    const before = fingerprintDeck(editor.getDocument());
    const deck = editor.getDocument();
    const first = deck.slides[0] as { background?: string } | undefined;
    const theme = (deck.ppjs as { theme?: Theme } | undefined)?.theme ?? {
      background: "#101418", color: "#F2F0EA", accent: "#FF9E8A",
      fontFamily: "DengXian, SimSun, sans-serif",
    };
    const patches = placeholderPatches({ width: deck.width, height: deck.height }, theme);
    editor.addSlide(first?.background ? { background: first.background } : {});
    for (const patch of patches) {
      editor.addElement("text", patch);
    }
    compoundTxRef.current = makeCompoundTx(
      before,
      fingerprintDeck(editor.getDocument()),
      1 + patches.length,
    );
    registerPromptsFromDeck();
    return true;
  };
  const onFit = () => fitSkZoom(skRoot());
  const onToggleThumbnails = () => clickSkLabel(skRoot(), "切换页面栏", ".sk-tools");
  const onCopy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => setStatus("导出命令已复制到剪贴板"),
      () => setStatus("复制失败，请手动选择命令"),
    );
  };
  // v0.7.0 F55/F56: real browser PPTX import/export using the same OOXML core as CLI.
  const onImportPptx = (file: File) => {
    void importPptxInBrowser(file).then(
      (doc) => { loadPpjsIntoEditor(doc, `已导入 PPTX：${file.name}`); registerPromptsFromDeck(); },
      (e) => setStatus(`PPTX 导入失败：${(e as Error).message}`),
    );
  };
  const onExportPptx = () => {
    try {
      const doc = deckToMergedDoc();
      if (!doc) return setStatus("PPTX 导出失败：当前无文稿");
      const name = exportPptxInBrowser(doc, `${(doc.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.pptx`);
      setStatus(`已导出 PPTX：${name}`);
    } catch (e) { setStatus(`PPTX 导出失败：${(e as Error).message}`); }
  };
  const deckApiRef = useRef<DeckApi | null>(null);
  if (!deckApiRef.current) {
    deckApiRef.current = {
      getDocument: () => editorRef.current!.getDocument(),
      setDocument: (d) => editorRef.current!.setDocument(d),
      updateSlide: (id, p) => editorRef.current!.updateSlide(id, p),
      updateElement: (id, p) => editorRef.current!.updateElement(id, p),
      addElement: (t, p) => editorRef.current!.addElement(t, p),
    };
  }
  const openBasic = (section: string) => {
    setTaskTab("basic");
    setTaskOpen(true);
    requestAnimationFrame(() => {
      const d = document.querySelector<HTMLDetailsElement>(`details[data-sp-v070="${section}"]`);
      if (d) { d.open = true; d.scrollIntoView?.({ block: "nearest" }); }
    });
  };
  const ribbonCtx: RibbonCtx = {
    onNew, onOpen, onSave, onPresent,
    onUndo: () => onUndo(),
    onRedo: () => onRedo(),
    onNewSlide,
    hasSk: (label, scope) => hasSkLabel(skRoot(), label, scope),
    hasSkMenu: (menu, item) => hasSkMenu(skRoot(), menu, item),
    onSk: (label, scope) => clickSkLabel(skRoot(), label, scope),
    onSkMenu: (menu, item) => clickSkMenu(skRoot(), menu, item),
    onRatio: onSwitchRatio,
    onBackstage: () => setBackstageOpen(true),
    onOpenTask: (tab) => { setTaskTab(tab); setTaskOpen(true); },
    onBasic: openBasic,
    onPreviewAnim: () => onPreview(0),
    onFit,
    onTheme: () => setThemeOpen(true),
    onToggleThumbnails,
    onHelp: () => setHelpOpen(true),
    canUndo: true,
    canRedo: true,
    canNewSlide: hasSkLabel(skRoot(), "新建页面", ".sk-tools"),
    canFit: !!skRoot()?.querySelector(".sk-zoom-label"),
    canToggleThumbnails: hasSkLabel(skRoot(), "切换页面栏", ".sk-tools"),
    capsDesktop: caps.desktop,
  };

  // PowerPoint shortcut mental model: Ctrl+N/O/S/Shift+S/Z/Y/M, F5, Esc.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      const mod = ev.ctrlKey || ev.metaKey;
      const k = ev.key.toLowerCase();
      const appShortcut = mod && ["n", "o", "s", "z", "y", "m"].includes(k);
      // App-level capture shortcuts work even when a Tiptap contenteditable has focus;
      // plain typing keys inside inputs/editors still belong to the text editor.
      if (!appShortcut && t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (mod && k === "n") { ev.preventDefault(); onNew(); }
      else if (mod && k === "o") { ev.preventDefault(); onOpen(); }
      else if (mod && ev.shiftKey && k === "s") { ev.preventDefault(); onSaveAs(); }
      else if (mod && k === "s") { ev.preventDefault(); ev.stopPropagation(); onSave(); }
      // v0.6.0: own Ctrl+Z/Y in capture phase so SlideKit's root-level
      // handler cannot bypass the compound new-slide transaction.
      else if (mod && k === "z") { ev.preventDefault(); ev.stopPropagation(); onUndo(); }
      else if (mod && k === "y") { ev.preventDefault(); ev.stopPropagation(); onRedo(); }
      else if (mod && k === "m") { ev.preventDefault(); ev.stopPropagation(); onNewSlide(); }
      else if (ev.key === "F5") { ev.preventDefault(); void onPresent(); }
      else if (ev.key === "Escape") {
        if (backstageOpen) setBackstageOpen(false);
        if (helpOpen) setHelpOpen(false);
        if (ctxMenu) setCtxMenu(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  // Dismiss context menu on outside click.
  useEffect(() => {
    if (!ctxMenu) return;
    const off = () => setCtxMenu(null);
    document.addEventListener("pointerdown", off, true);
    return () => document.removeEventListener("pointerdown", off, true);
  }, [ctxMenu]);

  const startTaskResize = (ev: React.PointerEvent) => {
    ev.preventDefault();
    const startX = ev.clientX;
    const startW = taskWidth;
    const move = (e: PointerEvent) => setTaskWidth(Math.max(260, Math.min(480, startW - (e.clientX - startX))));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const slides = snapRef.current.doc?.slides ?? [];
  const curPage = Math.max(1, slides.findIndex((s) => String(s.id) === currentSlideIdRef.current) + 1);
  const totalPages = slides.length || 1;
  const themeState = themeStoreRef.current!.getState();
  const themeLabel = `${themeState.skin === "glass" ? "玻璃" : "橙实色"} / ${themeStoreRef.current!.getResolvedMode() === "dark" ? "深色" : "浅色"}`;
  void themeTick;
  const exportCommand = `npx tsx scripts/export.ts <your-file>.ppjs <out-dir>`;
  const ctxItems: Array<{ label: string; run: () => void; disabled?: boolean }> = [
    { label: "新建页面 (Ctrl+M)", run: () => { onNewSlide(); } },
    { label: "插入文本框", run: () => { ribbonCtx.onSk("文字", ".sk-tools"); }, disabled: !hasSkLabel(skRoot(), "文字", ".sk-tools") },
    { label: "插入图片", run: () => { ribbonCtx.onSk("图片", ".sk-tools"); }, disabled: !hasSkLabel(skRoot(), "图片", ".sk-tools") },
    { label: "插入矩形", run: () => { ribbonCtx.onSkMenu("形状", "矩形"); }, disabled: !hasSkMenu(skRoot(), "形状", "矩形") },
    { label: "撤销 (Ctrl+Z)", run: () => onUndo() },
    { label: "重做 (Ctrl+Y)", run: () => onRedo() },
    { label: "属性面板", run: () => { setTaskTab("props"); setTaskOpen(true); } },
    { label: "动画窗格", run: () => { setTaskTab("anim"); setTaskOpen(true); } },
  ];

  return (
    <div className="sp-app">
      <header className="sp-topbar sp-ui sp-glass">
        {/* Quick Access Toolbar + title bar (v0.5.0 version/update/theme position kept) */}
        <div className="sp-qat-row">
          <strong className="sp-brand">SPower</strong>
          <button onClick={onNew} title="新建 (Ctrl+N)">新建</button>
          <button onClick={onOpen} title="打开 .ppjs (Ctrl+O)">打开</button>
          <button onClick={onSave} title="保存 .ppjs (Ctrl+S)">保存</button>
          <button onClick={onReopen} title="重开（deck → .ppjs → deck 往返）">重开</button>
          <span className="sp-qat-sep" aria-hidden="true" />
          <button onClick={() => onUndo()} title="撤销 (Ctrl+Z)">撤销</button>
          <button onClick={() => onRedo()} title="重做 (Ctrl+Y)">重做</button>
          <button onClick={() => void onPresent()} title="放映 (F5，Esc 退出)">放映</button>
          {draftNotice && (
            <button onClick={() => void (async () => {
              const text = await shellRef.current.loadDraft();
              if (!text) return;
              try {
                const doc = parseCanon(text);
                loadPpjsIntoEditor(doc, "已恢复草稿");
                setDraftNotice(null);
              } catch (e) { setStatus(`草稿损坏：${(e as Error).message}`); }
            })()}>{draftNotice}</button>
          )}
          <span className="sp-status" title={status}>{status}</span>
          <span className="sp-version" title="spower 版本号">v{APP_VERSION}</span>
          {caps.desktop && <UpdateBadge caps={caps} port={shellRef.current} onStatus={setStatus} />}
          <span className="sp-theme-anchor" ref={themeAnchorRef}>
            <button
              className="sp-theme-btn"
              onClick={() => setThemeOpen((o) => !o)}
              aria-haspopup="dialog"
              aria-expanded={themeOpen}
              aria-label="外观设置"
              title="外观：皮肤 / 浅深模式"
            >
              <span className="sp-theme-dot" aria-hidden="true" />
              ◐ 外观
            </button>
            {themeOpen && <ThemePanel store={themeStoreRef.current} onClose={() => setThemeOpen(false)} />}
          </span>
        </div>
        {/* PowerPoint-style tab row */}
        <nav className="sp-tabrow" role="tablist" aria-label="功能选项卡">
          {RIBBON_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.backstage ? backstageOpen : (!backstageOpen && activeTab === t.id)}
              className={t.backstage ? (backstageOpen ? "sp-tab sp-active" : "sp-tab") : (!backstageOpen && activeTab === t.id ? "sp-tab sp-active" : "sp-tab")}
              onClick={() => {
                if (t.backstage) { setBackstageOpen(true); return; }
                setBackstageOpen(false);
                setActiveTab(t.id);
              }}
            >{t.label}</button>
          ))}
        </nav>
        {/* Ribbon groups for the active tab */}
        {!backstageOpen && <Ribbon tab={activeTab} ctx={ribbonCtx} />}
        {!backstageOpen && activeTab === "design" && ratio === "custom" && (
          <div className="sp-ribbon-extra">
            <label>自定义尺寸（宽x高） <input value={customWH} onChange={(e) => setCustomWH(e.target.value)} placeholder="2880x2160" /></label>
            <button onClick={onApplyCustom}>应用尺寸</button>
          </div>
        )}
      </header>
      <div className="sp-workbench">
        <div
          ref={containerRef}
          className="sp-editor"
          onContextMenu={(ev) => {
            ev.preventDefault();
            setCtxMenu({ x: Math.min(ev.clientX, window.innerWidth - 230), y: Math.min(ev.clientY, window.innerHeight - 320) });
          }}
        />
        {taskOpen && (
          <aside className="sp-taskpane sp-ui sp-glass" style={{ width: taskWidth }} aria-label="任务窗格">
            <div className="sp-taskpane-resizer" onPointerDown={startTaskResize} title="拖拽调整宽度" role="separator" aria-orientation="vertical" />
            <div className="sp-taskpane-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={taskTab === "props"} className={taskTab === "props" ? "sp-active" : ""} onClick={() => setTaskTab("props")}>属性</button>
              <button type="button" role="tab" aria-selected={taskTab === "anim"} className={taskTab === "anim" ? "sp-active" : ""} onClick={() => setTaskTab("anim")}>动画</button>
              <button type="button" role="tab" aria-selected={taskTab === "basic"} className={taskTab === "basic" ? "sp-active" : ""} onClick={() => setTaskTab("basic")}>基本功能</button>
              <button type="button" className="sp-taskpane-close" onClick={() => setTaskOpen(false)} title="关闭任务窗格">✕</button>
            </div>
            <div className="sp-taskpane-body">
              <div hidden={taskTab !== "props"}>
                <Inspector
                  snap={snapRef.current}
                  updateElement={editorRef.current?.updateElement}
                  tick={uiTick}
                  fonts={[...installedFonts.map((f) => f.family), ...embeddedFonts.map((f) => f.family)]}
                  canImportFont={caps.desktop}
                  onImportFont={onImportFont}
                />
              </div>
              <div hidden={taskTab !== "anim"}>
                <AnimationPane
                  slide={snapRef.current.slide as never}
                  steps={animHistRef.current.getSteps(currentSlideIdRef.current)}
                  selectedIds={snapRef.current.selected}
                  hist={animHistRef.current}
                  tick={uiTick}
                  onPreview={onPreview}
                  onUpdateSlide={(id, patch) => editorRef.current?.updateSlide(id, patch)}
                  motionTokens={docMotionRef.current.tokens}
                  onMotionTokens={(tokens) => {
                    docMotionRef.current.tokens = tokens;
                    setUiTick((t) => t + 1);
                  }}
                />
              </div>
              <div hidden={taskTab !== "basic"}>
                {taskTab === "basic" && deckApiRef.current && (() => {
                  const merged = deckToMergedDoc() ?? createStarterDeck("未命名演示文稿");
                  return (
                    <BasicFeaturesPanel
                      api={deckApiRef.current}
                      doc={merged}
                      currentSlideId={currentSlideIdRef.current}
                      selectedDeckIds={snapRef.current.selected}
                      onStatus={setStatus}
                      onRefresh={() => setUiTick((t) => t + 1)}
                    />
                  );
                })()}
              </div>
            </div>
          </aside>
        )}
      </div>
      <footer className="sp-statusbar sp-ui" aria-label="状态栏">
        <span className="sp-status-page">第 {curPage} / {totalPages} 页</span>
        <span>比例 {ratio}</span>
        <label className="sp-status-zoom">缩放
          <input type="range" min={10} max={200} step={5} value={zoomPct}
            aria-label="画布缩放"
            onChange={(e) => setZoomPct(setSkZoom(skRoot(), Number(e.target.value)))} />
          {zoomPct}%
        </label>
        <span className="sp-status-save">{dirtyRef.current ? "● 未保存" : "✓ 已保存"}</span>
        <span className="sp-status-msg" title={status}>{status}</span>
        <button onClick={() => setTaskOpen((o) => !o)} title="显示/关闭右侧任务窗格">{taskOpen ? "隐藏任务窗格" : "显示任务窗格"}</button>
        <span className="sp-status-theme" title="当前主题模式（仅存 localStorage）">◐ {themeLabel}</span>
      </footer>
      {backstageOpen && (
        <Backstage
          version={APP_VERSION}
          capsDesktop={caps.desktop}
          recent={recent}
          exportCommand={exportCommand}
          onClose={() => setBackstageOpen(false)}
          onNew={onNew}
          onOpen={onOpen}
          onSave={onSave}
          onSaveAs={onSaveAs}
          onOpenRecent={(p) => void openPath(p)}
          onCopy={onCopy}
          onImportPptx={onImportPptx}
          onExportPptx={onExportPptx}
          distributionUpdate={isEmbeddedHtmlMode() ? <DistUpdatePanel /> : undefined}
        />
      )}
      {helpOpen && (
        <div className="sp-modal-backdrop" role="dialog" aria-modal="true" aria-label="快捷键与说明" onClick={() => setHelpOpen(false)}>
          <div className="sp-modal sp-help-modal" onClick={(e) => e.stopPropagation()}>
            <h3>快捷键与能力边界</h3>
            <p>
              Ctrl+N 新建 · Ctrl+O 打开 · Ctrl+S 保存 · Ctrl+Shift+S 另存为 · Ctrl+Z/Y 撤销重做 ·
              Ctrl+M 新页面 · F5 放映 · Esc 退出放映/关闭弹窗。右侧任务窗格可在「属性 / 动画」间切换，
              未实现的功能按钮均已禁用并附「尚未实现」提示。
            </p>
            <div className="sp-modal-actions"><button onClick={() => setHelpOpen(false)}>知道了</button></div>
          </div>
        </div>
      )}
      {ctxMenu && (
        <div className="sp-context-menu sp-ui sp-glass" style={{ left: ctxMenu.x, top: ctxMenu.y }} role="menu">
          {ctxItems.map((it) => (
            <button key={it.label} type="button" role="menuitem" disabled={it.disabled} onClick={() => { it.run(); setCtxMenu(null); }}>{it.label}</button>
          ))}
        </div>
      )}
      {closeAsk && (
        <div className="sp-modal-backdrop" role="dialog" aria-modal="true" aria-label="保存并关闭">
          <div className="sp-modal">
            <h3>文档尚未保存</h3>
            <p>要保存修改后再关闭吗？</p>
            <div className="sp-modal-actions">
              <button onClick={() => void (async () => {
                let target = filePathRef.current;
                if (!target) {
                  const doc = deckToMergedDoc();
                  target = await shellRef.current.pickSavePath(`${(doc?.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs`);
                }
                if (!target) return;
                if (await saveToPath(target)) {
                  setCloseAsk(false);
                  await shellRef.current.confirmClose();
                }
              })()}>保存</button>
              <button onClick={() => {
                setCloseAsk(false);
                dirtyRef.current = false;
                void shellRef.current.confirmClose();
              }}>不保存</button>
              <button onClick={() => setCloseAsk(false)}>取消</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
