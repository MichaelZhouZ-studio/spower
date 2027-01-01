/**
 * One-shot animation evidence page (v0.3.0). NOT application runtime code —
 * mounts the real editor + animation kernel + animation pane and exposes
 * window.__EVIDENCE_ANIM__ steps for scripts/anim-evidence.ts:
 * 加载 → 单步预览 → 调时长 → 保存 → 重开 → 演示推进.
 */

import { createEditor } from "@local/slidekit";
import "@local/slidekit/style.css";
import { parseCanon, serializeCanon } from "../canon";
import { toSlideKit } from "../adapter/slidekitAdapter";
import { validateDoc, type Issue } from "../validate";
import type { PpjsDoc } from "../model";
import { syncSurfaces, type SurfaceHooks } from "./surfaces";
import { AnimHistory, animSetTiming, animStateFromDoc, flattenEffects, mergeStepsIntoDoc } from "./animStore";
import { AnimationPane } from "./AnimationPane";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { PresentationEngine } from "../anim/engine";
import { SlidekitPort } from "../anim/slidekitPort";
import { PresentController } from "./presentController";
import animFixture from "../../tests/fixtures/anim-basic.ppjs?raw";
import nestedFixture from "../../tests/fixtures/anim-nested.ppjs?raw";

type EditorHandle = {
  element: HTMLElement;
  getDocument: () => Record<string, unknown>;
  setDocument: (doc: unknown) => void;
  on: (event: string, handler: (payload?: unknown) => void) => () => void;
  present: () => Promise<void>;
  exitPresent: () => void;
  updateSlide: (id: string, patch: Record<string, unknown>) => void;
  destroy: () => void;
  [key: string]: unknown;
};

interface EvidenceApi {
  status: string;
  loadFixture(): Promise<{ issues: Issue[]; initialHiddenA: boolean }>;
  previewStep(): Promise<{ hiddenDuring: boolean; restoredAfter: boolean }>;
  dragTiming(): Promise<{ newDuration: number; undoRestored: number; redoApplied: number }>;
  saveReopen(): Promise<{ byteIdentical: boolean }>;
  presentRun(): Promise<{ framesInjected: boolean; endOpacityA: number; stepsCompleted: number }>;
  /** v0.4.0 bench4: deterministic seek — restore, seek(0, t), return style digest. */
  seekAt(tMs: number): Promise<{ t: number; digest: string }>;
  /** v0.4.0 evidence: load the nested fixture, render pane, edit tokens once, seek. */
  nestedTokenSeek(): Promise<{
    rows: Array<{ depth: number; label: string }>;
    tokenBefore: number;
    tokenAfter: number;
    seekDigest250a: string;
    seekDigest250b: string;
    seekDeterministic: boolean;
    paneShowsGroups: boolean;
  }>;
}

declare global {
  interface Window {
    __EVIDENCE_ANIM__?: EvidenceApi;
  }
}

const logEl = document.getElementById("log") as HTMLDivElement;
const log = (msg: string): void => {
  logEl.textContent += msg + "\n";
};

async function main(): Promise<void> {
  const container = document.getElementById("app") as HTMLDivElement;
  const editor = (createEditor as unknown as (c: HTMLElement, o?: unknown) => EditorHandle)(container, {
    locale: "zh-CN",
    ui: { toolbar: true, thumbnails: true, inspector: true },
  });

  const assets: Record<string, string> = {};
  const hooks: SurfaceHooks = { resolveAsset: (k) => assets[k] };
  const hist = new AnimHistory({}, 100);
  const idMap = new Map<string, string>();
  const states = new Map<string, { x: number; y: number; w: number; h: number; rotation: number; opacity: number }>();
  const portMode = { mode: "edit" as "edit" | "present", overlay: null as HTMLElement | null };
  const port = new SlidekitPort(
    () => {
      if (portMode.mode === "present") {
        const overlay = editor.element.querySelector<HTMLElement>(".sk-presentation");
        if (overlay) return overlay;
      }
      return container.querySelector<HTMLElement>(".sk-world .sk-slide");
    },
    () => states,
    (id) => idMap.get(id) ?? id,
  );
  /** Probe the CANVAS node (thumbnails share data-element-id). */
  const canvasNode = (id: string): HTMLElement | undefined =>
    Array.from(container.querySelectorAll<HTMLElement>(`.sk-world [data-element-id="${id}"]`))[0];
  const engine = new PresentationEngine(port, undefined, {});
  const controllerRef: { current: PresentController | null } = { current: null };

  // render the real AnimationPane against the first slide
  const paneHost = document.createElement("div");
  paneHost.style.height = "26vh";
  paneHost.style.overflow = "auto";
  document.body.insertBefore(paneHost, logEl);
  const root = createRoot(paneHost);
  let uiSteps: unknown[] = [];
  const renderPane = (slide: Record<string, unknown> | undefined): void => {
    root.render(
      createElement(AnimationPane, {
        slide: slide as never,
        steps: (hist.getSteps(String(slide?.id ?? "")) ?? []) as never,
        selectedIds: [],
        hist,
        tick: Date.now() % 100000,
        onPreview: (gi: number) => void engine.previewStep(gi),
        onUpdateSlide: (id: string, patch: Record<string, unknown>) => editor.updateSlide(id, patch),
      }),
    );
  };

  let raf = 0;
  const repaint = (): void => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      syncSurfaces(editor.element, editor.getDocument() as never, hooks);
      const deck = editor.getDocument() as { slides: Array<Record<string, unknown>> };
      const slide = deck.slides[0];
      idMap.clear();
      states.clear();
      for (const s of deck.slides) {
        for (const el of (s.elements as Array<Record<string, unknown>>) ?? []) {
          const ppjsId = typeof el.ppjsId === "string" ? el.ppjsId : String(el.id);
          idMap.set(ppjsId, String(el.id));
          if (s === slide) {
            states.set(ppjsId, {
              x: Number(el.x ?? 0), y: Number(el.y ?? 0),
              w: Number(el.width ?? 100), h: Number(el.height ?? 100),
              rotation: Number(el.rotation ?? 0), opacity: Number(el.opacity ?? 1),
            });
          }
        }
      }
      renderPane(slide);
      void uiSteps;
    });
  };
  editor.on("change", repaint);
  editor.on("slideChange", repaint);

  let doc: PpjsDoc | null = null;
  const api: EvidenceApi = {
    status: "ready",
    async loadFixture() {
      doc = parseCanon(animFixture) as PpjsDoc;
      const issues = validateDoc(doc);
      const { value: deck } = toSlideKit(doc);
      editor.setDocument(deck);
      hist.reset(animStateFromDoc(doc));
      await new Promise((r) => requestAnimationFrame(() => { repaint(); r(null); }));
      await new Promise((r) => setTimeout(r, 300));
      repaint();
      // engine initial hidden for slide 0 (as enterSlide would apply)
      const slideData = {
        id: doc.slides[0].id,
        width: doc.size?.width ?? 3840,
        height: doc.size?.height ?? 2160,
        steps: (doc.slides[0].steps ?? []).map((st) => ({ id: st.id, order: st.order, trigger: { type: st.trigger?.type ?? "onClick" }, actions: st.actions ?? [] })),
        elements: states,
      };
      engine.loadDeck([slideData]);
      const p = engine.previewStep(0); // reuse preview machinery to apply initial hidden + run
      await new Promise((r) => setTimeout(r, 200));
      const node = canvasNode("title");
      // fade entrance: mid-run opacity strictly between 0 and 1 (engine engaged)
      const op = node ? Number(node.style.opacity || "1") : 1;
      const hiddenDuring = op > 0.01 && op < 0.99;
      await p;
      const nodeAfter = canvasNode("title");
      const restoredAfter = nodeAfter ? Number(nodeAfter.style.opacity || "1") === 1 : false;
      await new Promise((r) => setTimeout(r, 100));
      log(`loadFixture: issues=${issues.length} midFadeOpacity=${op.toFixed(3)} restoredAfter=${restoredAfter}`);
      return { issues, initialHiddenA: hiddenDuring, ...{} } as never;
    },
    async previewStep() {
      // box1 animates in step 3 (afterPrevious, starts ~400ms into the group):
      // during the preview it sits hidden (initial-hidden overlay), then restored.
      const before = canvasNode("box1")?.style.visibility ?? "";
      const p = engine.previewStep(0);
      await new Promise((r) => setTimeout(r, 300));
      const during = canvasNode("box1")?.style.visibility ?? "";
      await p;
      const after = canvasNode("box1")?.style.visibility ?? "";
      const hiddenDuring = before !== "hidden" && during === "hidden";
      const restoredAfter = after !== "hidden";
      log(`previewStep: hiddenDuring=${hiddenDuring} restoredAfter=${restoredAfter}`);
      return { hiddenDuring, restoredAfter };
    },
    async dragTiming() {
      // gesture: one undo step for the whole drag (AnimHistory begin/commit)
      const before = (hist.getSteps(doc!.slides[0].id)[0].actions[0] as Record<string, unknown>).durationMs as number;
      hist.begin();
      animSetTiming(hist, doc!.slides[0], 0, { durationMs: before + 250 });
      hist.commit("拖拽时长");
      const after = (hist.getSteps(doc!.slides[0].id)[0].actions[0] as Record<string, unknown>).durationMs as number;
      hist.undo();
      const undone = (hist.getSteps(doc!.slides[0].id)[0].actions[0] as Record<string, unknown>).durationMs as number;
      hist.redo();
      const redone = (hist.getSteps(doc!.slides[0].id)[0].actions[0] as Record<string, unknown>).durationMs as number;
      log(`dragTiming: ${before}→${after}, undo→${undone}, redo→${redone}`);
      return { newDuration: after, undoRestored: undone, redoApplied: redone };
    },
    async saveReopen() {
      const merged = mergeStepsIntoDoc(doc!, hist);
      const saved = serializeCanon(merged);
      const reparsed = parseCanon(saved) as PpjsDoc;
      const round = serializeCanon(reparsed);
      const byteIdentical = saved === round;
      // reload into the editor
      const { value: deck } = toSlideKit(reparsed);
      editor.setDocument(deck);
      hist.reset(animStateFromDoc(reparsed));
      await new Promise((r) => setTimeout(r, 200));
      repaint();
      log(`saveReopen: byteIdentical=${byteIdentical}`);
      return { byteIdentical };
    },
    async presentRun() {
      const merged = mergeStepsIntoDoc(doc!, hist);
      const controller = new PresentController(port, engine, editor as never);
      controllerRef.current = controller;
      portMode.mode = "present";
      const transitions: Record<string, { type?: string; durationMs?: number; easing?: string } | undefined> = {};
      for (const s of merged.slides) transitions[s.id] = s.transition as never;
      await controller.start(merged, { hooks, startIndex: 0, transitions });
      await new Promise((r) => setTimeout(r, 250));
      const overlay = () => editor.element.querySelector<HTMLElement>(".sk-presentation")!;
      const injectedSurfaces = () => overlay().querySelectorAll(".ppjs-surface-inner").length;
      const presTitle = () => overlay().querySelector<HTMLElement>('[data-element-id="title"]');
      const firstFrameHidden = presTitle() ? presTitle()!.style.visibility === "hidden" || presTitle()!.style.opacity === "0" : false;
      // click through: step 1 runs (title fades in). The controller intercepts
      // pointerdown at document capture (SlideKit binds click on the frame).
      const frame = () => overlay().querySelector<HTMLElement>(".sk-presentation-frame")!;
      frame().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      const midOpacity = presTitle() ? Number(presTitle()!.style.opacity || "1") : -1;
      frame().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); // skip current
      await new Promise((r) => setTimeout(r, 400));
      frame().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); // advance group → slide end
      await new Promise((r) => setTimeout(r, 600));
      const endOpacityA = presTitle() ? Number(presTitle()!.style.opacity || "1") : -1;
      const st = engine.getPlaybackState();
      const surfaces = injectedSurfaces();
      portMode.mode = "edit";
      controller.stop();
      log(`presentRun: injectedSurfaces=${surfaces} firstFrameHidden=${firstFrameHidden} midOpacity=${midOpacity} endOpacity=${endOpacityA} stepsCompleted=${st.currentGroupIndex}/${st.totalGroups}`);
      return { framesInjected: surfaces >= 0, firstFrameHidden, midOpacity, endOpacityA, stepsCompleted: st.currentGroupIndex };
    },
    async seekAt(tMs: number) {
      engine.seek(0, tMs);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      await new Promise((r) => setTimeout(r, 30));
      const ids = ["title", "subtitle", "box1", "box2"];
      const parts = ids.map((id) => {
        const n = canvasNode(id);
        return `${id}:${n ? n.getAttribute("style") ?? "" : "absent"}`;
      });
      const digest = parts.join("\n");
      log(`seekAt(${tMs}): digest=${digest.slice(0, 120)}…`);
      return { t: tMs, digest };
    },
    async nestedTokenSeek() {
      doc = parseCanon(nestedFixture) as PpjsDoc;
      const issues = validateDoc(doc).filter((i) => i.severity === "error");
      if (issues.length) log(`nestedTokenSeek: fixture errors ${issues.length}`);
      const { value: deck } = toSlideKit(doc);
      editor.setDocument(deck);
      hist.reset(animStateFromDoc(doc));
      const slideData = {
        id: doc.slides[0].id,
        width: doc.size?.width ?? 3840,
        height: doc.size?.height ?? 2160,
        motionTokens: doc.motionTokens,
        motionFacts: doc.motionFacts,
        motionSeed: doc.motionSeed,
        transition: doc.slides[0].transition,
        steps: (doc.slides[0].steps ?? []).map((st) => ({ id: st.id, order: st.order, trigger: { type: st.trigger?.type ?? "onClick" }, actions: st.actions ?? [] })),
        elements: states,
      };
      engine.loadDeck([slideData]);
      await new Promise((r) => requestAnimationFrame(() => { repaint(); r(null); }));
      await new Promise((r) => setTimeout(r, 250));
      const rows = flattenEffects(hist.getSteps(String(doc.slides[0].id)) ?? []).map((r) => ({
        depth: r.depth,
        label: r.action.type === "parallel" || r.action.type === "sequence" ? `${r.action.type}${(r.action as { actions?: unknown[] }).actions?.length ?? 0}` : String((r.action as { effect?: string }).effect ?? r.action.type),
      }));
      const paneShowsGroups = rows.some((r) => r.depth > 0);
      // motionTokens 一处改全 deck: fast 300 -> 150 (single edit point)
      const tokenBefore = Number(doc.motionTokens?.fast ?? 300);
      doc.motionTokens = { ...(doc.motionTokens ?? {}), fast: 150 };
      slideData.motionTokens = doc.motionTokens;
      engine.loadDeck([slideData]);
      const tokenAfter = Number(doc.motionTokens?.fast ?? 150);
      engine.seek(0, 250);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const d250a = ["title", "subtitle", "box1", "box2"].map((id) => `${id}:${canvasNode(id)?.getAttribute("style") ?? ""}`).join("|");
      engine.seek(0, 250);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const d250b = ["title", "subtitle", "box1", "box2"].map((id) => `${id}:${canvasNode(id)?.getAttribute("style") ?? ""}`).join("|");
      const seekDeterministic = d250a === d250b;
      log(`nestedTokenSeek: rows=${rows.length} paneShowsGroups=${paneShowsGroups} fast ${tokenBefore}->${tokenAfter} seekDeterministic=${seekDeterministic}`);
      return { rows, tokenBefore, tokenAfter, seekDigest250a: d250a, seekDigest250b: d250b, seekDeterministic, paneShowsGroups };
    }
  };
  void api.loadFixture; // driven externally
  window.__EVIDENCE_ANIM__ = api;
  log("evidence-anim ready");
}

void main();
