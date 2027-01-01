/**
 * Host inspector panel (v0.2.0). Three-section layout follows the DeckForge
 * toolbar / slide-rail / inspector pattern; SlideKit owns toolbar and slide
 * rail, this panel owns extended + native property editing.
 *
 * All commits go through editor.store.updateElement → the SAME undo stack
 * as canvas gestures and table cell edits (hard requirement ④).
 */

import { useEffect, useState } from "react";

export interface InspectorSnap {
  selected: string[];
  slide: { id: string; elements: Array<Record<string, unknown>> } | undefined;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
      <span style={{ width: 76, flexShrink: 0, color: "var(--sp-text-muted)" }}>{label}</span>
      {children}
    </label>
  );
}

function NumInput({ value, onCommit, step = 1 }: { value: number; onCommit: (v: number) => void; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="number"
      step={step}
      value={text}
      style={{ width: 90 }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseFloat(text);
        if (Number.isFinite(v) && v !== value) onCommit(v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        e.stopPropagation();
      }}
    />
  );
}

function TextInput({ value, onCommit, wide = false }: { value: string; onCommit: (v: string) => void; wide?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      value={text}
      style={{ width: wide ? 180 : 110 }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== value) onCommit(text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        e.stopPropagation();
      }}
    />
  );
}

function Check({ label, value, onCommit }: { label: string; value: boolean; onCommit: (v: boolean) => void }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
      <input type="checkbox" checked={value} onChange={(e) => onCommit(e.target.checked)} />
      {label}
    </label>
  );
}

export function Inspector({ snap, updateElement, tick, fonts = [], canImportFont = false, onImportFont }: {
  snap: InspectorSnap;
  updateElement?: (id: string, patch: Record<string, unknown>) => void;
  tick: number;
  fonts?: string[];
  canImportFont?: boolean;
  onImportFont?: () => void;
}) {
  const [, force] = useState(0);
  useEffect(() => force(Math.random()), [tick]);

  if (!updateElement) return null;
  if (snap.selected.length !== 1) {
    return (
      <div className="sp-panel sp-ui sp-inspector-note">
        属性面板：选中 1 个元素后可编辑几何 / 外观 / 扩展字段（多选对齐分布请用画布工具栏）
      </div>
    );
  }
  const el = snap.slide?.elements.find((e) => String(e.id) === snap.selected[0]);
  if (!el) return <div className="sp-panel sp-ui sp-inspector-note">选中元素不在当前页</div>;

  const patch = (p: Record<string, unknown>) => updateElement(String(el.id), p);
  const patchData = (p: Record<string, unknown>) => {
    const data = { ...(el.ppjsData as Record<string, unknown>) };
    updateElement(String(el.id), { ppjsData: { ...data, ...p } });
  };
  const ppjsType = el.ppjsType as string | undefined;
  const data = (el.ppjsData ?? {}) as Record<string, unknown>;

  return (
    <div className="sp-panel sp-glass sp-ui sp-inspector-panel">
      <strong style={{ fontSize: 12 }}>
        {ppjsType ? `扩展元素（${ppjsType}）` : `元素（${String(el.type)}）`} · {String(el.id)}
      </strong>

      <Row label="位置/尺寸">
        <NumInput value={num(el.x)} onCommit={(v) => patch({ x: v })} />
        <NumInput value={num(el.y)} onCommit={(v) => patch({ y: v })} />
        <NumInput value={num(el.width)} onCommit={(v) => patch({ width: v, w: v })} />
        <NumInput value={num(el.height)} onCommit={(v) => patch({ height: v, h: v })} />
      </Row>
      <Row label="旋转/透明度">
        <NumInput value={num(el.rotation)} onCommit={(v) => patch({ rotation: v })} />
        <NumInput value={num(el.opacity, 1)} step={0.05} onCommit={(v) => patch({ opacity: Math.min(1, Math.max(0, v)) })} />
      </Row>

      {!ppjsType && el.type === "text" && (
        <>
          <Row label="字号/颜色">
            <NumInput value={num(el.fontSize, 28)} onCommit={(v) => patch({ fontSize: v })} />
            <input type="color" value={typeof el.color === "string" && /^#[0-9a-fA-F]{6}$/.test(el.color) ? el.color : "#000000"} onChange={(e) => patch({ color: e.target.value })} />
          </Row>
          <Row label="字体">
            <select
              aria-label="字体（仅真实安装/已内嵌）"
              style={{ maxWidth: 190 }}
              value={String(el.fontFamily ?? "")}
              onChange={(e) => patch({ fontFamily: e.target.value })}
            >
              {fonts.length > 0 ? (
                <>
                  <option value="">系统默认 + 回退链</option>
                  {fonts.map((f) => <option key={f} value={f}>{f}</option>)}
                  {String(el.fontFamily ?? "") && !fonts.includes(String(el.fontFamily)) && (
                    <option value={String(el.fontFamily)}>{String(el.fontFamily)}（未安装，保存时回退）</option>
                  )}
                </>
              ) : (
                <option value={String(el.fontFamily ?? "")}>{String(el.fontFamily || "系统默认")}</option>
              )}
            </select>
            {canImportFont && onImportFont && (
              <button type="button" onClick={onImportFont} title="显式导入并内嵌本地字体（写入 .ppjs assets）">内嵌字体</button>
            )}
          </Row>
        </>
      )}
      {!ppjsType && el.type === "shape" && (
        <Row label="填充/描边">
          <input type="color" value={typeof el.fill === "string" && /^#[0-9a-fA-F]{6}$/.test(el.fill) ? el.fill : "#5969d9"} onChange={(e) => patch({ fill: e.target.value })} />
          <input type="color" value={typeof el.stroke === "string" && /^#[0-9a-fA-F]{6}$/.test(el.stroke) ? el.stroke : "#000000"} onChange={(e) => patch({ stroke: e.target.value })} />
          <NumInput value={num(el.strokeWidth)} onCommit={(v) => patch({ strokeWidth: v })} />
          <NumInput value={num(el.radius)} onCommit={(v) => patch({ radius: v, ppjsRadius: v })} />
        </Row>
      )}

      {ppjsType === "table" && (
        <>
          <Row label="表头底色">
            <input type="color" value={typeof data.style && (data.style as Record<string, unknown>).headerBg === "string" && /^#[0-9a-fA-F]{6}$/.test(String((data.style as Record<string, unknown>).headerBg)) ? String((data.style as Record<string, unknown>).headerBg) : "#336699"} onChange={(e) => patchData({ style: { ...(data.style as Record<string, unknown> | undefined ?? {}), headerBg: e.target.value } })} />
          </Row>
          <Row label="斑马纹/边框色">
            <Check label="zebra" value={(data.style as Record<string, unknown> | undefined)?.zebra === true} onCommit={(v) => patchData({ style: { ...((data.style as Record<string, unknown>) ?? {}), zebra: v } })} />
            <TextInput value={String((data.style as Record<string, unknown> | undefined)?.borderColor ?? "#d9d9d9")} onCommit={(v) => patchData({ style: { ...((data.style as Record<string, unknown>) ?? {}), borderColor: v } })} />
            <NumInput value={num((data.style as Record<string, unknown> | undefined)?.cellPad, 8)} onCommit={(v) => patchData({ style: { ...((data.style as Record<string, unknown>) ?? {}), cellPad: v } })} />
            <NumInput value={num((data.style as Record<string, unknown> | undefined)?.radius, 0)} onCommit={(v) => patchData({ style: { ...((data.style as Record<string, unknown>) ?? {}), radius: v } })} />
          </Row>
          <span style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>单元格：画布上直接点击编辑（Tab / Enter 导航），列宽可拖拽</span>
        </>
      )}

      {ppjsType === "chart" && (
        <Row label="标题/系列">
          <TextInput wide value={String((data.option as Record<string, unknown> | undefined)?.title && (data.option as Record<string, unknown>).title !== null ? ((data.option as Record<string, unknown>).title as Record<string, unknown>).text ?? "" : "")} onCommit={(v) => patchData({ option: { ...((data.option as Record<string, unknown>) ?? {}), title: { ...((((data.option as Record<string, unknown>).title as Record<string, unknown>) ?? {})), text: v } } })} />
          <TextInput wide value={JSON.stringify(((data.option as Record<string, unknown>)?.series as unknown[] | undefined)?.[0] ?? {})} onCommit={(v) => {
            try {
              const opt = { ...((data.option as Record<string, unknown>) ?? {}) };
              const series = Array.isArray(opt.series) ? [...(opt.series as unknown[])] : [];
              series[0] = JSON.parse(v);
              patchData({ option: { ...opt, series } });
            } catch { /* invalid JSON ignored */ }
          }} />
        </Row>
      )}

      {ppjsType === "media" && (
        <Row label="媒体">
          <span style={{ fontSize: 12 }}>{String(data.kind)} · {String(data.src).slice(0, 32)}</span>
          <Check label="controls" value={data.controls !== false} onCommit={(v) => patchData({ controls: v })} />
          <Check label="autoplay" value={data.autoplay === true} onCommit={(v) => patchData({ autoplay: v })} />
          <Check label="loop" value={data.loop === true} onCommit={(v) => patchData({ loop: v })} />
          <Check label="muted" value={data.muted !== false} onCommit={(v) => patchData({ muted: v })} />
        </Row>
      )}

      {ppjsType === "svg" && (
        <Row label="SVG">
          <TextInput wide value={String(data.markup ?? "").slice(0, 60)} onCommit={(v) => patchData({ markup: v })} />
        </Row>
      )}
    </div>
  );
}
