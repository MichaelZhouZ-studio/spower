import { useCallback, useEffect, useRef, useState } from "react";
// SlideKit is installed locally from the release tarball (@local/slidekit).
import { createEditor } from "@local/slidekit";
import "@local/slidekit/style.css";
import { createStarterDeck, resolveSize, type PpjsDoc, type Ratio } from "../model";
import { validateDoc } from "../validate";
import { serializeCanon, parseCanon } from "../canon";
import { rescalePpjs, toSlideKit, fromSlideKit, type SlideKitDeck } from "../adapter/slidekitAdapter";
import { syncSurfaces, type SurfaceHooks } from "./surfaces";
import { Inspector } from "./Inspector";

type EditorHandle = {
  element: HTMLElement;
  getDocument: () => SlideKitDeck;
  setDocument: (doc: SlideKitDeck) => void;
  on: (event: string, handler: (payload?: unknown) => void) => () => void;
  updateElement: (id: string, patch: Record<string, unknown>) => void;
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
  const editorRef = useRef<EditorHandle | null>(null);
  const lastDeckRef = useRef<SlideKitDeck | null>(null);
  const assetsRef = useRef<Record<string, string>>({});
  const [status, setStatus] = useState("就绪");
  const [ratio, setRatio] = useState<Ratio>("16:9");
  const [customWH, setCustomWH] = useState("2880x2160");
  const [uiTick, setUiTick] = useState(0);
  const snapRef = useRef<EditorSnap>({ selected: [], slide: undefined, doc: null });

  const hooksRef = useRef<SurfaceHooks>({});
  hooksRef.current.resolveAsset = (key: string) => assetsRef.current[key];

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
    editorRef.current?.setDocument(deck);
    lastDeckRef.current = deck;
    setRatio(doc.ratio);
    setStatus(`${label}（${doc.slides.length} 页，${deck.width}×${deck.height}）`);
  }, []);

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
        refresh();
      });
    };
    const off = [
      editor.on("change", schedule),
      editor.on("slideChange", (p) => {
        slideId = String((p as { id?: string })?.id ?? slideId);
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

  const onOpen = () => {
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

  const onSave = () => {
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return setStatus("没有可保存的文档");
    const { value: doc, warnings } = fromSlideKit(deck);
    for (const w of warnings) console.warn("adapter warning:", w);
    const err = downloadPpjs(doc, `${(doc.title || "未命名").replace(/[\\/:*?"<>|]/g, "_")}.ppjs`);
    setStatus(err ?? `已保存 .ppjs（校验通过，canonical 序列化；${warnings.length} 条适配警告见控制台）`);
  };

  const onReopen = () => {
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return setStatus("没有可重开的文档");
    const { value: doc } = fromSlideKit(deck);
    loadPpjsIntoEditor(doc, "已重开（round trip：deck → .ppjs → deck）");
  };

  const onSwitchRatio = (target: Ratio) => {
    setRatio(target);
    if (target === "custom") return;
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return;
    const { value: doc } = fromSlideKit(deck);
    const targetSize = target === "16:9" ? { width: 3840, height: 2160 } : { width: 2880, height: 2160 };
    const scaled = rescalePpjs(doc, targetSize);
    loadPpjsIntoEditor(scaled, `已切换到 ${target}（按 scale=${targetSize.height / resolveSize(doc).height} 线性换算）`);
  };

  const onApplyCustom = () => {
    const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(customWH.trim());
    if (!m) return setStatus("custom 尺寸格式应为 宽x高");
    const deck = editorRef.current?.getDocument() ?? lastDeckRef.current;
    if (!deck) return;
    const { value: doc } = fromSlideKit(deck);
    const scaled = rescalePpjs(doc, { width: parseInt(m[1], 10), height: parseInt(m[2], 10) });
    scaled.ratio = "custom";
    loadPpjsIntoEditor(scaled, "已应用 custom 尺寸（线性换算）");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", gap: 6, padding: 8, boxSizing: "border-box" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong>SPower · .ppjs 编辑器</strong>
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
        <button onClick={() => editorRef.current?.present()}>演示（Esc 退出）</button>
        <span style={{ color: "#666", fontSize: 13 }}>{status}</span>
      </div>
      <div ref={containerRef} style={{ flex: 1, minHeight: 420, width: "100%" }} />
      <Inspector snap={snapRef.current} updateElement={editorRef.current?.updateElement} tick={uiTick} />
    </div>
  );
}
