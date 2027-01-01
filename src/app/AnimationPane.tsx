/**
 * Animation pane (v0.3.0 Step 3) — PowerPoint 动画窗格 + tinyfly Dope Sheet.
 *
 * - 每行 = 一个效果：分类色（进入绿 / 强调黄 / 退出红 / 路径蓝）、触发标识、
 *   时间条（长度 = 持续时间，位置 = 起始时间）。
 * - 添加动画：选中元素 → PPTX-safe 词表 → 追加到序列末尾（Add Animation）。
 * - 计时区：开始（单击时 / 与上一动画同时 / 上一动画之后）、持续时间、延迟、
 *   easing。改动写入 steps/actions，进独立撤销栈（AnimHistory），
 *   一次拖拽一个 undo 步，不与画布 undo 混。
 * - 拖拽时间条：拖移动调 delayMs（shiftKeyframes 语义），拖右缘调
 *   durationMs（scaleKeyframes 语义）。
 * - 播放自：单步预览，预览后状态完全恢复，不进画布 undo。
 * - 逐页显式加 / 不加：默认无动画；关闭 = 清空该页 steps（显式空数组），
 *   绝不全局套用。
 * - 页级 transition 在此编辑（none / fade），通过 facade updateSlide 提交。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { effectsByClass, PRESET_CLASS_LABEL, TRIGGER_LABEL } from "../anim/effects";
import { actionDurationMs } from "../anim/engine";
import {
  animAddEffect,
  animAppendStep,
  animDragBar,
  animGroupRows,
  animMoveEffect,
  animRemoveEffect,
  animSetPageEnabled,
  animSetSteps,
  animSetTiming,
  animSetTrigger,
  animUngroupRow,
  flattenEffects,
  AnimHistory,
  type EffectRow,
} from "./animStore";
import { RECIPES, applyRecipe } from "../anim/recipes";
import { applyAnimationPreset, type AnimationPreset, type MotionTokens, type PpjsAction, type Slide, type Step } from "../model";

const CLASS_COLOR: Record<string, string> = {
  entr: "var(--sp-class-entr)",
  emph: "var(--sp-class-emph)",
  exit: "var(--sp-class-exit)",
  path: "var(--sp-class-path)",
};
const PX_PER_MS = 0.14;
const TRIGGER_ICON: Record<string, string> = { onClick: "🖱", withPrevious: "⇄", afterPrevious: "↳" };

export interface AnimationPaneProps {
  slide: Slide | undefined;
  steps: Step[];
  selectedIds: string[];
  hist: AnimHistory;
  tick: number;
  onPreview: (groupIndex: number) => void;
  onUpdateSlide: (id: string, patch: Record<string, unknown>) => void;
  /** Deck-level motion tokens (v0.4.0): edit once, whole deck follows. */
  motionTokens?: MotionTokens;
  onMotionTokens?: (tokens: MotionTokens) => void;
}

function effectLabel(action: PpjsAction): string {
  const spec = action.effect ? effectsByClass() : null;
  void spec;
  const names: Record<string, string> = {
    appear: "出现", fade: "淡入", flyIn: "飞入", wipe: "擦除", zoomIn: "缩放", floatIn: "浮入",
    pulse: "脉冲", spin: "陀螺旋", disappear: "消失", fadeOut: "淡出", flyOut: "飞出", motionPath: "动作路径",
  };
  return names[action.effect ?? ""] ?? (action.type === "fadeIn" ? "淡入" : action.type === "fadeOut" ? "淡出" : action.type === "move" ? "位移" : action.type);
}

function effectClass(action: PpjsAction): string {
  const byKind: Record<string, string> = { entrance: "entr", emphasis: "emph", exit: "exit", path: "path" };
  return byKind[action.kind ?? ""] ?? (action.type === "fadeOut" ? "exit" : action.type === "move" ? "emph" : "entr");
}

function elementName(slide: Slide | undefined, id: string): string {
  const el = slide?.elements.find((e) => String(e.id) === id) as Record<string, unknown> | undefined;
  if (!el) return id;
  const t = String(el.ppjsType ?? el.type ?? "");
  if (typeof el.name === "string" && el.name) return el.name;
  const html = typeof el.html === "string" ? el.html.replace(/<[^>]*>/g, "").slice(0, 14) : "";
  return `${t}${html ? "·" + html : "·" + id.slice(0, 8)}`;
}

/** Absolute start time (ms) of each row within the slide timeline. */
function rowTimings(steps: Step[], rows: EffectRow[]): Array<{ start: number; dur: number; groupEnd: number }> {
  // click groups: an onClick step starts a new group; withPrevious /
  // afterPrevious join the current group. Same arithmetic as the engine.
  const stepDur = steps.map((st) => Math.max(0, ...(st.actions ?? []).map((a) => actionDurationMs(a)), 0));
  // map row → its step's group + in-group offset; prefix group starts
  const groupOfStep = new Map<number, { group: number; offset: number }>();
  const groupStartList: Array<{ start: number; dur: number }> = [];
  let group = 0;
  let offset = 0;
  let groupStart = 0;
  let prevS = 0;
  let prevE = 0;
  steps.forEach((st, i) => {
    const trig = st.trigger?.type ?? "onClick";
    if (i === 0 || trig === "onClick") {
      if (i > 0) {
        groupStartList.push({ start: groupStart, dur: prevE }); // prevE is group-relative = group duration
        group += 1;
        groupStart += prevE; // next group starts when the previous ends
      }
      offset = 0;
      prevS = 0;
      prevE = stepDur[i];
    } else {
      const s = trig === "withPrevious" ? prevS : prevE;
      offset = s;
      prevS = s;
      prevE = s + stepDur[i];
    }
    groupOfStep.set(i, { group, offset });
  });
  if (steps.length > 0) groupStartList.push({ start: groupStart, dur: prevE });
  const groupPrefix = groupStartList.map((_, gi) => groupStartList.slice(0, gi).reduce((s, g) => s + g.dur, 0));
  return rows.map((row) => {
    const g = groupOfStep.get(row.stepIndex) ?? { group: 0, offset: 0 };
    const delay = typeof row.action.delayMs === "number" ? row.action.delayMs : 0;
    const dur = actionDurationMs(row.action) - delay;
    return {
      start: (groupPrefix[g.group] ?? 0) + g.offset + delay,
      dur: Math.max(0, dur),
      groupEnd: (groupPrefix[g.group] ?? 0) + (groupStartList[g.group]?.dur ?? 0),
    };
  });
}

export function AnimationPane({ slide, steps, selectedIds, hist, tick, onPreview, onUpdateSlide, motionTokens, onMotionTokens }: AnimationPaneProps) {
  void tick;
  const [rows, setRows] = useState<EffectRow[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [addTarget, setAddTarget] = useState<string>("");
  const dragRef = useRef<{ mode: "delay" | "duration"; startX: number; baseMs: number } | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => hist.subscribe(() => setRows(flattenEffects(hist.getSteps(slide?.id ?? "")))), [hist, slide?.id]);
  useEffect(() => setRows(flattenEffects(hist.getSteps(slide?.id ?? ""))), [hist, slide?.id, steps]);
  useEffect(() => {
    if (selected !== null && selected >= rows.length) setSelected(rows.length ? rows.length - 1 : null);
  }, [rows.length, selected]);

  const timings = useMemo(() => rowTimings(steps, rows), [steps, rows]);
  const timelineMs = useMemo(() => Math.max(1200, ...timings.map((t) => t.start + t.dur), ...timings.map((t) => t.groupEnd)), [timings]);
  const enabled = (slide ? (hist.getSteps(slide.id).length > 0) : false) || rows.length > 0;

  const targetId = addTarget || selectedIds[0] || "";
  const specs = useMemo(() => effectsByClass(), []);

  // Pane-scoped undo/redo: animation edits NEVER mix with canvas undo.
  const onKeyDown = (ev: React.KeyboardEvent) => {
    const mod = ev.metaKey || ev.ctrlKey;
    if (mod && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.shiftKey) hist.redo();
      else hist.undo();
    } else if (mod && ev.key.toLowerCase() === "y") {
      ev.preventDefault();
      ev.stopPropagation();
      hist.redo();
    }
  };

  const startDrag = (ev: React.PointerEvent, rowIndex: number, mode: "delay" | "duration", baseMs: number) => {
    ev.preventDefault();
    ev.stopPropagation();
    dragRef.current = { mode, startX: ev.clientX, baseMs };
    hist.begin();
    const move = (mv: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const deltaMs = Math.round((mv.clientX - d.startX) / PX_PER_MS);
      animDragBar(hist, slide!, rowIndex, d.mode, deltaMs);
    };
    const up = () => {
      dragRef.current = null;
      hist.commit(mode === "delay" ? "拖拽延迟" : "拖拽时长");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!slide) return null;
  const row = selected !== null ? rows[selected] : null;
  const selAction = row?.action as (PpjsAction & Record<string, unknown>) | undefined;
  const transition = (slide.transition ?? {}) as { type?: string; durationMs?: number; easing?: string };

  return (
    <div ref={paneRef} onKeyDown={onKeyDown} className="sp-panel sp-ui sp-pane">
      {/* header */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <strong>动画</strong>
        <label style={{ display: "flex", alignItems: "center", gap: 3 }}>
          <input type="checkbox" checked={enabled} onChange={(e) => animSetPageEnabled(hist, slide, e.target.checked)} />
          本页动画
        </label>
        <select value={addTarget || selectedIds[0] || ""} onChange={(e) => setAddTarget(e.target.value)} style={{ maxWidth: 140 }} disabled={!enabled}>
          <option value="">目标：选中元素</option>
          {slide.elements.map((el) => (
            <option key={String(el.id)} value={String(el.id)}>{elementName(slide, String(el.id))}</option>
          ))}
        </select>
        <select
          disabled={!enabled || !targetId}
          value=""
          onChange={(e) => {
            const spec = specs.entr.concat(specs.emph, specs.exit, specs.path).find((s) => s.effect === e.target.value);
            if (spec) {
              animAddEffect(hist, slide, targetId, spec);
              setSelected(rows.length);
            }
            e.target.value = "";
          }}
        >
          <option value="">+ 添加动画…</option>
          <optgroup label={PRESET_CLASS_LABEL.entr}>
            {specs.entr.map((s) => <option key={s.effect} value={s.effect}>{s.label}</option>)}
          </optgroup>
          <optgroup label={PRESET_CLASS_LABEL.emph}>
            {specs.emph.map((s) => <option key={s.effect} value={s.effect}>{s.label}</option>)}
          </optgroup>
          <optgroup label={PRESET_CLASS_LABEL.exit}>
            {specs.exit.map((s) => <option key={s.effect} value={s.effect}>{s.label}</option>)}
          </optgroup>
        </select>
        <select
          disabled={!enabled}
          value=""
          onChange={(e) => {
            const preset = e.target.value as AnimationPreset | "";
            if (!preset) return;
            // kernel expands the intent into a legal step sequence
            const docShim = { slides: [slide] } as never;
            const slideShim = { ...slide, steps: [] as Step[] };
            applyAnimationPreset(docShim, slideShim, preset);
            animSetSteps(hist, slide, slideShim.steps ?? []);
            e.target.value = "";
          }}
        >
          <option value="">预设…</option>
          <option value="sequential-fade">逐个淡入</option>
          <option value="title-then-content">标题先行</option>
          <option value="none">清除本页动画</option>
        </select>
        <select
          disabled={!enabled}
          title="动画配方（kernel 展开，选中多元素时作用于全部）"
          value=""
          onChange={(e) => {
            const rid = e.target.value;
            if (!rid) return;
            const targets = selectedIds.length > 0 ? [...selectedIds] : targetId ? [targetId] : [];
            const step = applyRecipe(rid, targets, motionTokens, (hist.getSteps(slide.id) ?? []).length);
            if (step) animAppendStep(hist, slide, step);
            e.target.value = "";
          }}
        >
          <option value="">配方…</option>
          {RECIPES.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
        </select>
        <button disabled={!hist.canUndo} onClick={() => hist.undo()} title="撤销（动画栈）">↶</button>
        <button disabled={!hist.canRedo} onClick={() => hist.redo()} title="重做（动画栈）">↷</button>
        <span style={{ color: "var(--sp-text-muted)" }}>{rows.length} 个效果</span>
      </div>

      {/* effect list with time bars */}
      {rows.length > 0 && (
        <div style={{ maxHeight: 180, overflowY: "auto", marginBottom: 6 }}>
          {rows.map((r, i) => {
            const cls = effectClass(r.action);
            const t = timings[i];
            const isSel = selected === i;
            const isGroup = r.action.type === "parallel" || r.action.type === "sequence";
            const groupSize = isGroup ? (r.action as { actions?: PpjsAction[] }).actions?.length ?? 0 : 0;
            return (
              <div
                key={`${r.stepIndex}-${r.path.join("-")}-${i}`}
                onClick={() => setSelected(i)}
                style={{
                  display: "grid", gridTemplateColumns: "150px 1fr 60px", alignItems: "center", gap: 6,
                  padding: "2px 4px", paddingLeft: 4 + r.depth * 16,
                  background: isSel ? "var(--sp-selected)" : "transparent", cursor: "pointer", borderRadius: 4,
                  borderLeft: isGroup ? "2px solid var(--sp-border)" : undefined,
                }}
              >
                <span style={{ display: "flex", gap: 4, alignItems: "center", overflow: "hidden", whiteSpace: "nowrap" }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: CLASS_COLOR[cls], flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {isGroup
                      ? `▤ ${r.action.type === "parallel" ? "并行组" : "顺序组"}(${groupSize})${r.action.id ? ` ·${r.action.id}` : ""}`
                      : `${TRIGGER_ICON[r.trigger] ?? ""} ${effectLabel(r.action)} · ${elementName(slide, r.action.targetShapeIds?.[0] ?? "")}`}
                  </span>
                </span>
                <div style={{ position: "relative", height: 16, background: "var(--sp-surface-3)", borderRadius: 3, overflow: "hidden" }}>
                  <div
                    onPointerDown={(ev) => startDrag(ev, i, "delay", typeof r.action.delayMs === "number" ? r.action.delayMs : 0)}
                    title="拖动调整延迟"
                    style={{
                      position: "absolute", left: `${Math.min(100, (t.start / timelineMs) * 100)}%`, width: `max(8px, ${((t.dur / timelineMs) * 100).toFixed(2)}%)`,
                      top: 2, bottom: 2, background: CLASS_COLOR[cls], borderRadius: 3, opacity: 0.85,
                    }}
                  >
                    <div
                      onPointerDown={(ev) => { ev.stopPropagation(); startDrag(ev, i, "duration", typeof r.action.durationMs === "number" ? r.action.durationMs : 0); }}
                      title="拖右缘调整持续时间"
                      style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 6, cursor: "ew-resize", background: "rgba(255,255,255,0.55)" }}
                    />
                  </div>
                </div>
                <span style={{ color: "var(--sp-text-muted)", textAlign: "right" }}>
                  {(t.dur / 1000).toFixed(1)}s{typeof r.action.delayMs === "number" && r.action.delayMs > 0 ? ` +${(r.action.delayMs / 1000).toFixed(1)}s` : ""}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* timing inspector */}
      {row && selAction && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "4px 6px", background: "var(--sp-surface-2)", borderRadius: 4 }}>
          {row.depth === 0 ? (
          <label>
            开始
            <select
              value={row.trigger}
              onChange={(e) => animSetTrigger(hist, slide, row.index, e.target.value as "onClick" | "withPrevious" | "afterPrevious")}
              style={{ marginLeft: 4 }}
            >
              {(["onClick", "withPrevious", "afterPrevious"] as const).map((t) => (
                <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>
              ))}
            </select>
          </label>
          ) : (
            <span style={{ color: "var(--sp-text-muted)" }}>组内子项（组相对组起点计时）</span>
          )}
          <label>
            持续
            <input
              type="number" min={0} step={50}
              value={typeof selAction.durationMs === "number" ? selAction.durationMs : ""}
              style={{ width: 64, marginLeft: 4 }}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0) void animSetTiming(hist, slide, row.index, { durationMs: v });
              }}
            />
            ms
          </label>
          <label>
            延迟
            <input
              type="number" min={0} step={50}
              value={typeof selAction.delayMs === "number" ? selAction.delayMs : 0}
              style={{ width: 64, marginLeft: 4 }}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0) void animSetTiming(hist, slide, row.index, { delayMs: v });
              }}
            />
            ms
          </label>
          <label>
            缓动
            <select
              value={typeof selAction.easing === "string" ? selAction.easing : "ease"}
              onChange={(e) => void animSetTiming(hist, slide, row.index, { easing: e.target.value })}
              style={{ marginLeft: 4 }}
            >
              {["linear", "ease", "ease-in", "ease-out", "ease-in-out"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <button onClick={() => onPreview(row.stepIndex)} title="播放自：单步预览（状态完全恢复）">▶ 播放自</button>
          <button onClick={() => { animMoveEffect(hist, slide, row.index, -1); }}>↑</button>
          <button onClick={() => { animMoveEffect(hist, slide, row.index, 1); }}>↓</button>
          <button
            disabled={row.depth > 0 || !rows[row.index + 1] || rows[row.index + 1].depth > 0}
            onClick={() => animGroupRows(hist, slide, row.index)}
            title="将本行与下一行（顶层相邻）组合为一个并行组"
          >
            组合
          </button>
          <button
            disabled={!(selAction.type === "parallel" || selAction.type === "sequence")}
            onClick={() => animUngroupRow(hist, slide, row.index)}
            title="解散该组，子项回到上一层"
          >
            解组
          </button>
          <button onClick={() => { animRemoveEffect(hist, slide, row.index); setSelected(null); }} style={{ color: "var(--sp-danger)" }}>删除</button>
        </div>
      )}

      {/* motionTokens (v0.4.0): deck-level, one place changes the whole deck */}
      {onMotionTokens && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, padding: "3px 6px", background: "var(--sp-surface-2)", borderRadius: 4 }}>
          <span title="deck 级动画令牌：一处修改全 deck 生效（kernel 展开时不复制进每个 action）">motionTokens：</span>
          {(["fast", "normal", "slow", "stagger"] as const).map((k) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <span style={{ color: "var(--sp-text-muted)" }}>{k}</span>
              <input
                type="number" min={0} step={50}
                value={typeof motionTokens?.[k] === "number" ? (motionTokens as Record<string, number | undefined>)[k] : ""}
                style={{ width: 56 }}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isFinite(v) || v < 0 || !onMotionTokens) return;
                  onMotionTokens({ ...(motionTokens ?? { fast: 300, normal: 600, slow: 1200 }), [k]: v } as MotionTokens);
                }}
              />
            </label>
          ))}
        </div>
      )}

      {/* page transition */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, color: "var(--sp-text-muted)" }}>
        <span>页切换：</span>
        <select
          value={transition.type ?? "none"}
          onChange={(e) => onUpdateSlide(String(slide.id), { transition: { ...transition, type: e.target.value } })}
        >
          <option value="none">无</option>
          <option value="fade">淡入淡出</option>
          <option value="morph">平滑（morph：按稳定 id 自动配对）</option>
        </select>
        <input
          type="number" min={0} step={100}
          value={typeof transition.durationMs === "number" ? transition.durationMs : 500}
          style={{ width: 64 }}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            if (Number.isFinite(v) && v >= 0) onUpdateSlide(String(slide.id), { transition: { type: transition.type ?? "fade", durationMs: v } });
          }}
        />
        ms
      </div>
    </div>
  );
}
