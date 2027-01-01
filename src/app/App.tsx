import { useCallback, useEffect, useRef, useState } from "react";
// SlideKit is installed locally from the release tarball (@local/slidekit).
import { createEditor } from "@local/slidekit";
import "@local/slidekit/style.css";
import { createStarterDeck, resolveSize, type PpjsDoc, type Ratio,
  type MotionTokens,
} from "../model";
import { validateDoc } from "../validate";
import { serializeCanon, parseCanon } from "../canon";
import { rescalePpjs, toSlideKit, fromSlideKit, type SlideKitDeck } from "../adapter/slidekitAdapter";
import { syncSurfaces, type SurfaceHooks } from "./surfaces";
import { Inspector } from "./Inspector";
import { AnimationPane } from "./AnimationPane";
import { AnimHistory, animCascadeElement, animStateFromDoc, mergeStepsIntoDoc } from "./animStore";
import { PresentationEngine } from "../anim/engine";
import { SlidekitPort } from "../anim/slidekitPort";
import { PresentController } from "./presentController";
import { getThemeStore, type ThemeStore } from "../theme/themeStore";
import { ThemePanel } from "../theme/ThemePanel";
import { UpdateBadge } from "./UpdateBadge";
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
  const themeStoreRef = useRef<ThemeStore | null>(null);
  if (!themeStoreRef.current) themeStoreRef.current = getThemeStore();
  const [themeOpen, setThemeOpen] = useState(false);
  const themeAnchorRef = useRef<HTMLSpanElement>(null);
  // Theme hangs off data-sp-* attributes on <html> (CSS variables only).
  // Switching it never touches the deck and never rebuilds the editor.
  useEffect(() => {
    const store = themeStoreRef.current!;
    store.start();
    return () => store.stop();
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
    const starter = createStarterDeck("未命名演示文稿");
    const { value: deck, warnings } = toSlideKit(starter);
    if (warnings.length > 0) console.warn("starter deck adapter warnings:", warnings);
    const editor = (createEditor as unknown as (c: HTMLElement, o?: unknown) => EditorHandle)(containerRef.current, {
      document: deck,
      locale: "zh-CN",
      ui: { toolbar: true, thumbnails: true, inspector: true },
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

    setStatus("就绪（新建空白文档）");
    return () => {
      off.forEach((fn) => fn());
      if (raf) cancelAnimationFrame(raf);
      editor.destroy();
      editorRef.current = null;
    };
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
    loadPpjsIntoEditor(doc, "新建空白文档");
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

  return (
    <div className="sp-app">
      <header className="sp-topbar sp-ui sp-glass">
        <strong className="sp-brand">SPower · .ppjs 编辑器</strong>
        <button onClick={onNew}>新建</button>
        <select value={ratio} onChange={(e) => onSwitchRatio(e.target.value as Ratio)}>
          <option value="16:9">16:9（4K 基准 3840×2160）</option>
          <option value="4:3">4:3（4K 基准 2880×2160）</option>
          <option value="custom">custom</option>
        </select>
        {ratio === "custom" && (
          <>
            <input value={customWH} onChange={(e) => setCustomWH(e.target.value)} style={{ width: 120 }} placeholder="宽x高" />
            <button onClick={onApplyCustom}>应用</button>
          </>
        )}
        <button onClick={onOpen}>打开 .ppjs</button>
        <button onClick={onSave}>保存 .ppjs</button>
        <button onClick={onReopen}>重开</button>
        {caps.desktop && recent.length > 0 && (
          <select
            aria-label="最近文件"
            value=""
            onChange={(e) => { if (e.target.value) void openPath(e.target.value); }}
          >
            <option value="">最近文件…</option>
            {recent.map((r) => <option key={r.path} value={r.path}>{r.title} · {r.path.split(/[\\/]/).pop()}</option>)}
          </select>
        )}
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
        <button onClick={() => void onPresent()}>演示（Esc 退出）</button>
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
      </header>
      <div ref={containerRef} className="sp-editor" />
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
      <Inspector
        snap={snapRef.current}
        updateElement={editorRef.current?.updateElement}
        tick={uiTick}
        fonts={[...installedFonts.map((f) => f.family), ...embeddedFonts.map((f) => f.family)]}
        canImportFont={caps.desktop}
        onImportFont={onImportFont}
      />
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
