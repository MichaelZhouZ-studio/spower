/**
 * v0.7.0 Step 2/G4: Basic-features task pane (PowerPoint-style groups).
 *
 * Every control writes through basicCommands → the existing SlideKit editor
 * facade, so changes share the same undo stack, adapter and .ppjs round trip.
 * No placeholder actions: every button mutates a real field.
 */
import { useState } from "react";
import type { PpjsDoc } from "../model";
import {
  applyCrop, applyFormatPainter, chartOp, deckToPpjs, findAndReplace, findDeckEl,
  insertConnector, insertGroup, loadPpjsIntoDeck, patchDocExtras, patchElementExtras,
  patchExtendedData, patchSlideMeta, patchTheme, setLink, spellCheckIssues, tableOp,
  type DeckApi,
} from "./basicCommands";
import { applyLayoutToSlide, insertLayout, resetSlideToLayout, mastersOf, layoutOf,
  type CropPreset, type MasterLayout } from "../features";
import { exportSlideJpeg, openHandoutExport, openNotesPagesExport } from "./exportBrowser";

export interface BasicFeaturesPanelProps {
  api: DeckApi;
  doc: PpjsDoc;
  currentSlideId: string;
  selectedDeckIds: string[];
  onStatus: (msg: string) => void;
  onRefresh: () => void;
}

const SECTIONS = [
  ["master", "母版与版式"], ["page", "页面 / 页脚 / 放映"], ["format", "格式刷"],
  ["find", "查找与替换"], ["spell", "拼写检查"], ["image", "图片与裁剪"],
  ["text", "文本与段落"], ["shape", "形状 / 连接线 / 组合"], ["table", "表格与图表"],
  ["link", "超链接与媒体"], ["notes", "演讲者备注"], ["selection", "选择面板 / 视图辅助"],
  ["export", "导出（讲义 / 备注页 / JPEG）"],
] as const;

function pickDataUri(file: File | undefined, cb: (uri: string) => void): void {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => cb(String(reader.result ?? ""));
  reader.readAsDataURL(file);
}

export function BasicFeaturesPanel({ api, doc, currentSlideId, selectedDeckIds, onStatus, onRefresh }: BasicFeaturesPanelProps) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [formatSource, setFormatSource] = useState<string | null>(null);
  const [cropPreset, setCropPreset] = useState<CropPreset | "custom">("custom");
  const [linkTarget, setLinkTarget] = useState(doc.slides[1]?.id ?? doc.slides[0]?.id ?? "s1");
  const [tableR, setTableR] = useState(0);
  const [tableC, setTableC] = useState(0);
  const [tableR2, setTableR2] = useState(0);
  const [tableC2, setTableC2] = useState(1);
  const [categories, setCategories] = useState("Q1,Q2,Q3");
  const [seriesData, setSeriesData] = useState("1,2,3");
  const [selectedLayoutId, setSelectedLayoutId] = useState<string | null>(null);
  const [guideOn, setGuideOn] = useState(false);
  const [rulerOn, setRulerOn] = useState(false);
  const [gridOn, setGridOn] = useState(false);

  const deck = api.getDocument();
  const slide = doc.slides.find((s) => s.id === currentSlideId) ?? doc.slides[0];
  const slideIndex = Math.max(0, doc.slides.findIndex((s) => s.id === slide?.id));
  const selId = selectedDeckIds[0];
  const deckEl = selId ? (deck.slides[slideIndex]?.elements as Array<Record<string, unknown>>)?.find((e) => String(e.id) === selId) : undefined;
  const ppjsEl = (slide?.elements as Array<Record<string, unknown>> | undefined)?.find((e) => String(e.id) === (deckEl?.ppjsId ?? selId));
  const masters = mastersOf(doc);
  const activeLayout = slide ? layoutOf(doc, slide).layout : undefined;
  const footer = (doc.footer ?? {}) as Record<string, unknown>;
  const playback = (doc.playback ?? {}) as Record<string, unknown>;
  const advance = (slide?.advance ?? {}) as Record<string, unknown>;
  const commit = (msg: string) => { onStatus(msg); onRefresh(); };

  const section = (key: string, title: string, body: React.ReactNode) => (
    <details key={key} data-sp-v070={key} style={{ borderBottom: "1px solid var(--sp-border)", padding: "6px 4px" }}>
      <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{title}</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "6px 2px", fontSize: 12 }}>{body}</div>
    </details>
  );

  const btn = (label: string, onClick: () => void, title?: string) => (
    <button type="button" title={title ?? label} onClick={onClick} style={{ fontSize: 11, padding: "3px 6px" }}>{label}</button>
  );

  return (
    <div className="sp-panel sp-glass sp-ui sp-basic-panel" style={{ maxHeight: "100%", overflowY: "auto", padding: 8 }}>
      <strong style={{ fontSize: 12 }}>基本功能（v0.7.0）</strong>
      {SECTIONS.map(([key, title]) => section(key, title, (() => {
        // F06 masters/layouts
        if (key === "master") return <>
          <div data-sp-master-thumb style={{ background: masters[0]?.background ?? doc.theme.background,
            color: doc.theme.color, border: "1px solid var(--sp-border)", borderRadius: 4, padding: 8, fontSize: 11 }}>
            母版：{masters[0]?.name ?? "默认母版"}（改动影响全部关联版式）
            <div style={{ display: "flex", gap: 4, marginTop: 6, alignItems: "center" }}>
              背景色 <input type="color" value={masters[0]?.background ?? doc.theme.background}
                onChange={(e) => {
                  const ms = masters.length ? masters.map((m, i) => i === 0 ? { ...m, background: e.target.value } : m)
                    : [{ id: "m1", name: "默认母版", background: e.target.value, layouts: [] }];
                  patchDocExtras(api, { masters: ms });
                  commit("母版背景已更新（反映到关联版式）");
                }} />
            </div>
          </div>
          <div style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>关联版式（仅影响使用该版式的页）：</div>
          {(masters[0]?.layouts ?? []).map((l) => (
            <div key={l.id} data-sp-layout={l.id} style={{ display: "flex", alignItems: "center", gap: 4,
              border: (activeLayout?.id === l.id || selectedLayoutId === l.id) ? "1px solid var(--sp-accent)" : "1px solid var(--sp-border)", borderRadius: 4, padding: 4 }}>
              <span style={{ flex: 1, cursor: "pointer" }} onClick={() => setSelectedLayoutId(l.id)}>{l.name}</span>
              {btn("应用", () => {
                if (!slide) return;
                loadPpjsIntoDeck(api, applyLayoutToSlide(deckToPpjs(api.getDocument()), slide, l.id));
                commit(`已应用版式 ${l.name}`);
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("插入版式", () => {
              const masterId = masters[0]?.id ?? "m1";
              const layout: MasterLayout = { id: `l-${Date.now().toString(36)}`, name: `版式 ${(masters[0]?.layouts?.length ?? 0) + 1}` };
              const list = masters.length ? masters : [{ id: "m1", name: "默认母版", layouts: [] }];
              patchDocExtras(api, { masters: insertLayout({ ...doc, masters: list } as PpjsDoc, masterId, layout).masters });
              commit(`已插入版式 ${layout.name}`);
            })}
            {btn("重置当前页", () => {
              if (!slide) return;
              loadPpjsIntoDeck(api, resetSlideToLayout(deckToPpjs(api.getDocument()), slide));
              commit("已重置当前页到关联版式");
            })}
            {btn("加版式占位符", () => {
              const target = selectedLayoutId ?? activeLayout?.id ?? masters[0]?.layouts?.[0]?.id;
              if (!target) return commit("请先插入或选中一个版式");
              const ms = (masters.length ? masters : [{ id: "m1", name: "默认母版", layouts: [] }]).map((m) => ({
                ...m,
                layouts: m.layouts.map((l) => l.id === target ? {
                  ...l,
                  elements: [...(l.elements ?? []), {
                    id: `ph-${Date.now().toString(36)}`, type: "text",
                    x: 160, y: 160 + (l.elements?.length ?? 0) * 220, w: 2400, h: 160,
                    html: "单击此处编辑占位符", fontSize: 48,
                  }],
                } : l),
              }));
              patchDocExtras(api, { masters: ms });
              commit(`已向版式 ${target} 添加占位符`);
            })}
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>主题色
            <input type="color" value={doc.theme.accent} onChange={(e) => { patchTheme(api, { accent: e.target.value }); commit("主题强调色已更新"); }} />
            <input type="color" value={doc.theme.background} onChange={(e) => { patchTheme(api, { background: e.target.value }); commit("主题背景色已更新"); }} />
            <input type="color" value={doc.theme.color} onChange={(e) => { patchTheme(api, { color: e.target.value }); commit("主题文字色已更新"); }} />
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>主题字体
            <input value={doc.theme.fontFamily ?? ""} onChange={(e) => { patchTheme(api, { fontFamily: e.target.value }); commit("主题字体已更新"); }}
              style={{ flex: 1, minWidth: 0 }} />
          </div>
        </>;

        // F07 / F09 / F50
        if (key === "page") return <>
          <label><input type="checkbox" checked={slide?.hidden === true} onChange={(e) => {
            if (slide) { patchSlideMeta(api, slide.id, { hidden: e.target.checked || undefined }); commit(e.target.checked ? "当前页已隐藏（放映跳过）" : "当前页取消隐藏"); }
          }} /> 隐藏 / 跳过此页</label>
          <label><input type="checkbox" checked={footer.showNumber === true} onChange={(e) => {
            patchDocExtras(api, { footer: { ...footer, showNumber: e.target.checked } }); commit("自动幻灯片编号已更新");
          }} /> 自动幻灯片编号</label>
          <label><input type="checkbox" checked={footer.showDate === true} onChange={(e) => {
            patchDocExtras(api, { footer: { ...footer, showDate: e.target.checked } }); commit("日期显示已更新");
          }} /> 日期</label>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>页脚文本
            <input value={String(footer.text ?? "")} onChange={(e) => {
              patchDocExtras(api, { footer: { ...footer, text: e.target.value } });
            }} style={{ flex: 1, minWidth: 0 }} />
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>本页自动换页(ms)
            <input type="number" min={0} step={500} value={Number(advance.afterMs ?? 0)} onChange={(e) => {
              const ms = Math.max(0, Number(e.target.value) || 0);
              if (slide) { patchSlideMeta(api, slide.id, { advance: ms > 0 ? { afterMs: ms } : undefined }); commit(`本页定时 ${ms} ms`); }
            }} style={{ width: 80 }} />
          </div>
          <label><input type="checkbox" checked={playback.loop === true} onChange={(e) => {
            patchDocExtras(api, { playback: { ...playback, loop: e.target.checked } }); commit("循环放映已更新");
          }} /> 循环放映</label>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
            本页背景
            <input type="color" value={slide?.background ?? doc.theme.background} onChange={(e) => {
              if (slide) { patchSlideMeta(api, slide.id, { background: e.target.value, backgroundImage: undefined, backgroundGradient: undefined }); commit("本页纯色背景已更新"); }
            }} />
            {btn("背景渐变", () => {
              if (slide) {
                patchSlideMeta(api, slide.id, { background: undefined, backgroundImage: undefined,
                  backgroundGradient: { stops: [{ at: 0, color: doc.theme.accent }, { at: 1, color: doc.theme.background }], angle: 135 } });
                commit("本页渐变背景已应用");
              }
            })}
            <label style={{ fontSize: 11 }}>背景图
              <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => {
                pickDataUri(e.target.files?.[0], (uri) => {
                  if (slide) { patchSlideMeta(api, slide.id, { backgroundImage: { src: uri, fit: "cover" }, backgroundGradient: undefined }); commit("本页背景图已应用"); }
                });
              }} />
            </label>
            {btn("清除", () => {
              if (slide) { patchSlideMeta(api, slide.id, { backgroundImage: undefined, backgroundGradient: undefined }); commit("已清除本页图片/渐变背景"); }
            })}
          </div>
        </>;

        // F13 format painter
        if (key === "format") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("取当前元素样式", () => { if (selId) { setFormatSource(selId); commit("已复制源样式，请选中目标元素后点应用"); } }, "格式刷：取样式")}
            {btn("应用到选中元素", () => {
              if (formatSource && selId) { applyFormatPainter(api, formatSource, selId); commit("格式刷已应用"); }
            }, "格式刷：应用")}
          </div>
          <span style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>源：{formatSource ?? "未取样式"} → 目标：{selId ?? "未选中"}</span>
        </>;

        // F14
        if (key === "find") return <>
          <div style={{ display: "flex", gap: 4 }}>
            <input aria-label="查找文本" placeholder="查找" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            {btn("查找", () => {
              const c = findAndReplace(api, query, query, false);
              commit(`命中 ${c} 处（替换 0 处）`);
            })}
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <input aria-label="替换文本" placeholder="替换为" value={replacement} onChange={(e) => setReplacement(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            {btn("替换全部", () => {
              const c = findAndReplace(api, query, replacement, true);
              commit(`已替换 ${c} 处`);
            })}
          </div>
        </>;

        // F15
        if (key === "spell") return <>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            {btn("检查英文拼写", () => {
              const issues = spellCheckIssues(doc);
              commit(issues.length ? `发现 ${issues.length} 处拼写问题，建议见下方` : "英文拼写检查通过（中文跳过）");
            })}
            <span style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>本地词典，零网络</span>
          </div>
          {spellCheckIssues(doc).slice(0, 5).map((it, i) => (
            <div key={i} style={{ fontSize: 11 }}>
              {it.issue.word} → {(it.issue.suggestions ?? []).slice(0, 3).join(", ") || "无建议"}
            </div>
          ))}
        </>;

        // F19
        if (key === "image") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <label style={{ fontSize: 11 }}>插入图片
              <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => {
                pickDataUri(e.target.files?.[0], (uri) => {
                  const keyName = `img-${Date.now().toString(36)}`;
                  const assetId = `ppjsAsset-${keyName}`;
                  const d = api.getDocument();
                  const next = { ...d, assets: { ...d.assets, [assetId]: { data: uri, width: 0, height: 0, name: keyName } } };
                  api.setDocument(next);
                  api.addElement("image", { assetId, fit: "cover" });
                  commit("已插入图片（data URI 写入 assets）");
                });
              }} />
            </label>
            <label style={{ fontSize: 11 }}>替换选中图片
              <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => {
                pickDataUri(e.target.files?.[0], (uri) => {
                  if (!deckEl || typeof deckEl.assetId !== "string") return commit("请先选中图片元素");
                  const d = api.getDocument();
                  const old = d.assets[deckEl.assetId];
                  api.setDocument({ ...d, assets: { ...d.assets, [deckEl.assetId]: { ...(old ?? { width: 0, height: 0, name: "img" }), data: uri } } });
                  commit("图片已替换");
                });
              }} />
            </label>
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
            <select aria-label="裁剪预设" value={cropPreset} onChange={(e) => setCropPreset(e.target.value as CropPreset | "custom")}>
              {(["custom", "circle", "rounded", "triangle", "diamond", "1:1", "4:3", "16:9"] as const).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            {btn("应用裁剪", () => {
              if (!selId) return commit("请先选中图片元素");
              applyCrop(api, selId, cropPreset, {
                left: Number((ppjsEl?.crop as Record<string, unknown> | undefined)?.left ?? 0),
                right: Number((ppjsEl?.crop as Record<string, unknown> | undefined)?.right ?? 0),
                top: Number((ppjsEl?.crop as Record<string, unknown> | undefined)?.top ?? 0),
                bottom: Number((ppjsEl?.crop as Record<string, unknown> | undefined)?.bottom ?? 0),
              });
              commit(`已应用裁剪：${cropPreset}`);
            })}
          </div>
          {cropPreset === "custom" && <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {(["top", "right", "bottom", "left"] as const).map((side) => (
              <label key={side} style={{ fontSize: 11 }}>{side}
                <input type="number" min={0} max={1} step={0.05} style={{ width: 52 }}
                  value={Number(((ppjsEl?.crop as Record<string, unknown> | undefined) ?? {})[side] ?? 0)}
                  onChange={(e) => {
                    if (!selId) return;
                    const crop = { ...((ppjsEl?.crop as Record<string, unknown> | undefined) ?? {}), [side]: Math.min(1, Math.max(0, Number(e.target.value) || 0)) };
                    patchElementExtras(api, selId, { cropPreset: "custom", crop });
                    commit("自定义裁剪已更新");
                  }} />
              </label>
            ))}
          </div>}
        </>;

        // F11 / F12 / F17
        if (key === "text") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
            {(["indent", "spaceBefore", "spaceAfter"] as const).map((k) => (
              <label key={k} style={{ fontSize: 11 }}>{k}
                <input type="number" step={5} style={{ width: 56 }} value={Number(ppjsEl?.[k] ?? 0)}
                  onChange={(e) => { if (selId) { patchElementExtras(api, selId, { [k]: Number(e.target.value) || 0 }); commit(`${k} 已更新`); } }} />
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            列表
            <select aria-label="列表类型" value={String((ppjsEl?.list as Record<string, unknown> | undefined)?.type ?? "")}
              onChange={(e) => {
                if (!selId) return;
                const t = e.target.value;
                patchElementExtras(api, selId, { list: t ? { type: t, ...(t === "number" ? { start: 1 } : {}) } : undefined });
                commit(t ? `已设置 ${t} 列表` : "已取消列表");
              }}>
              <option value="">无</option><option value="bullet">项目符号</option><option value="number">编号列表</option>
            </select>
            自动适应
            <select aria-label="自动适应" value={String(ppjsEl?.autofit ?? "none")}
              onChange={(e) => { if (selId) { patchElementExtras(api, selId, { autofit: e.target.value }); commit(`自动适应：${e.target.value}`); } }}>
              <option value="none">none</option><option value="shrink">shrink</option><option value="overflow">overflow</option>
            </select>
          </div>
        </>;

        // F22 / F23 / F25
        if (key === "shape") return <>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
            虚线
            <select aria-label="虚线样式" value={String(ppjsEl?.strokeDash ?? "solid")}
              onChange={(e) => { if (selId) { patchElementExtras(api, selId, { strokeDash: e.target.value }); commit("虚线已更新"); } }}>
              {(["solid", "dash", "dot", "longDash"] as const).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            箭头
            <select aria-label="箭头样式" value={String(ppjsEl?.arrowHead ?? (ppjsEl?.arrow ?? "none"))}
              onChange={(e) => { if (selId) { patchElementExtras(api, selId, { arrowHead: e.target.value, arrow: e.target.value }); commit("箭头已更新"); } }}>
              {(["none", "end", "both"] as const).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            渐变起止
            <input type="color" value="#ED7D31" onChange={(e) => {
              if (!selId) return;
              patchElementExtras(api, selId, { fillGradient: { stops: [
                { at: 0, color: e.target.value },
                { at: 1, color: String((ppjsEl?.fillGradient as { stops?: Array<{ color: string }> } | undefined)?.stops?.[1]?.color ?? "#7EA8D8") },
              ], angle: 135 } });
              commit("形状渐变已更新");
            }} />
            <input type="color" value="#7EA8D8" onChange={(e) => {
              if (!selId) return;
              patchElementExtras(api, selId, { fillGradient: { stops: [
                { at: 0, color: String((ppjsEl?.fillGradient as { stops?: Array<{ color: string }> } | undefined)?.stops?.[0]?.color ?? "#ED7D31") },
                { at: 1, color: e.target.value },
              ], angle: 135 } });
              commit("形状渐变已更新");
            }} />
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("插入连接线", () => { insertConnector(api, { x: 100, y: 100 }, { x: 900, y: 500 }); commit("已插入连接线"); })}
            {btn("组合选中元素", () => {
              const members = selectedDeckIds.map((id) => (deck.slides[slideIndex]?.elements as Array<Record<string, unknown>>)
                ?.find((e) => String(e.id) === id)).filter(Boolean) as Array<Record<string, unknown>>;
              if (members.length < 2) return commit("请至少选中 2 个元素再组合");
              insertGroup(api, members);
              commit(`已组合 ${members.length} 个元素`);
            })}
            {btn("取消组合", () => {
              if (!selId) return commit("请先选中组合");
              const target = findDeckEl(deck, selId);
              const data = target?.ppjsData as Record<string, unknown> | undefined;
              if (!target || target.ppjsType !== "group" || !Array.isArray(data?.elements)) return commit("选中元素不是组合");
              const members = data!.elements as Array<Record<string, unknown>>;
              const nextSlides = deck.slides.map((s, si) => {
                if (si !== slideIndex) return s;
                const els = [...(s.elements as unknown as Array<Record<string, unknown>>)];
                const idx = els.findIndex((e) => String(e.id) === selId);
                if (idx < 0) return s;
                const restored = members.map((m, k) => {
                  const nid = `${String(m.id ?? "m")}-${k}`;
                  return {
                    id: nid, type: m.type ?? "text",
                    x: Number(m.x ?? 0), y: Number(m.y ?? 0), width: Number(m.w ?? 100), height: Number(m.h ?? 100),
                    ...(m.type === "text" ? { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: String(m.html ?? "") }] }] } } : {}),
                    ppjsExtras: { ...m, id: nid },
                  };
                });
                els.splice(idx, 1, ...restored);
                return { ...s, elements: els as never };
              });
              api.setDocument({ ...deck, slides: nextSlides });
              commit(`已取消组合，恢复 ${members.length} 个元素`);
            })}
          </div>
        </>;

        // F29–F32
        if (key === "table") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {([["增行", "insertRow"], ["删行", "deleteRow"], ["增列", "insertCol"], ["删列", "deleteCol"], ["合并", "merge"], ["拆分", "split"]] as const)
              .map(([label, op]) => btn(label, () => {
                if (!selId) return commit("请先选中表格/图表元素");
                tableOp(api, selId, op, { r: tableR, c: tableC, r2: tableR2, c2: tableC2 });
                commit(`表格：${label}`);
              }))}
          </div>
          <div style={{ display: "flex", gap: 3, alignItems: "center", flexWrap: "wrap" }}>
            {([["r", tableR, setTableR], ["c", tableC, setTableC], ["r2", tableR2, setTableR2], ["c2", tableC2, setTableC2]] as const)
              .map(([label, val, setter]) => (
                <label key={label} style={{ fontSize: 11 }}>{label}
                  <input type="number" min={0} style={{ width: 40 }} value={val} onChange={(e) => setter(Math.max(0, Number(e.target.value) || 0))} />
                </label>
              ))}
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>图表类别
            <input aria-label="图表类别" value={categories} onChange={(e) => setCategories(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            {btn("更新", () => {
              if (!selId) return commit("请先选中图表元素");
              chartOp(api, selId, "categories", categories.split(",").map((s) => s.trim()).filter(Boolean));
              commit("图表类别已更新");
            })}
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            {(["bar", "line", "pie"] as const).map((t) => btn(t, () => {
              if (!selId) return commit("请先选中图表元素");
              chartOp(api, selId, "type", t);
              commit(`图表类型：${t}`);
            }))}
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
            单元格底色
            <input type="color" value="#1B2229" onChange={(e) => {
              if (!selId) return;
              patchExtendedData(api, selId, (d) => {
                const rows = d.rows as Array<{ cells: Array<Record<string, unknown>> }>;
                if (rows[tableR]?.cells[tableC]) rows[tableR].cells[tableC].bg = e.target.value;
              });
              commit("单元格底纹已更新");
            }} />
            边框色
            <input type="color" value="#8CC7B5" onChange={(e) => {
              if (!selId) return;
              patchExtendedData(api, selId, (d) => {
                const rows = d.rows as Array<{ cells: Array<Record<string, unknown>> }>;
                if (rows[tableR]?.cells[tableC]) rows[tableR].cells[tableC].border = `1px solid ${e.target.value}`;
              });
              commit("单元格边框已更新");
            }} />
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>系列数据
            <input aria-label="图表系列数据" value={seriesData} onChange={(e) => setSeriesData(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            {btn("更新", () => {
              if (!selId) return commit("请先选中图表元素");
              chartOp(api, selId, "series", { index: 0, series: { name: "系列 1", data: seriesData.split(",").map((s) => Number(s) || 0) } });
              commit("图表系列数据已更新");
            })}
          </div>
        </>;

        // F36 / F42 / F43
        if (key === "link") return <>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            跳转到
            <select aria-label="超链接目标页" value={linkTarget} onChange={(e) => setLinkTarget(e.target.value)}>
              {doc.slides.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.name || s.id}</option>)}
            </select>
            {btn("设置链接", () => {
              if (!selId) return commit("请先选中元素");
              setLink(api, selId, linkTarget);
              commit(`已设置跳转到 ${linkTarget}`);
            })}
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {(["audio", "video"] as const).map((kind) => (
              <label key={kind} style={{ fontSize: 11 }}>插入{kind === "audio" ? "音频" : "视频"}
                <input type="file" accept={kind === "audio" ? "audio/*" : "video/*"} style={{ display: "none" }} onChange={(e) => {
                  pickDataUri(e.target.files?.[0], (uri) => {
                    const keyName = `med-${Date.now().toString(36)}`;
                    const assetId = `ppjsAsset-${keyName}`;
                    const d = api.getDocument();
                    api.setDocument({ ...d, assets: { ...d.assets, [assetId]: { data: uri, width: 0, height: 0, name: keyName } } });
                    api.addElement("shape", { ppjsType: "media", ppjsData: { id: keyName, type: "media", kind, src: uri,
                      poster: "", fit: "contain", controls: true, autoplay: false, loop: false, muted: false,
                      x: 200, y: 200, w: 600, h: 340 } });
                    commit(`已插入${kind === "audio" ? "音频" : "视频"}`);
                  });
                }} />
              </label>
            ))}
          </div>
        </>;

        // F47
        if (key === "notes") return <>
          <textarea aria-label="演讲者备注" rows={3} placeholder="本页演讲者备注…"
            value={String(slide?.notes ?? "")}
            onChange={(e) => { if (slide) { patchSlideMeta(api, slide.id, { notes: e.target.value }); commit("备注已更新"); } }}
            style={{ width: "100%", fontSize: 12 }} />
        </>;

        // F24 / G4 selection pane + guides/ruler/grid
        if (key === "selection") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("参考线", () => { setGuideOn(!guideOn); document.documentElement.dataset.spGuides = (!guideOn).toString(); commit(`参考线：${!guideOn ? "开" : "关"}`); })}
            {btn("标尺", () => { setRulerOn(!rulerOn); document.documentElement.dataset.spRuler = (!rulerOn).toString(); commit(`标尺：${!rulerOn ? "开" : "关"}`); })}
            {btn("网格线", () => { setGridOn(!gridOn); document.documentElement.dataset.spGrid = (!gridOn).toString(); commit(`网格线：${!gridOn ? "开" : "关"}`); })}
          </div>
          <div data-sp-selection-list style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {(deck.slides[slideIndex]?.elements ?? []).map((el, i) => (
              <div key={String(el.id)} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 11 }}>
                <input type="text" value={String(el.name ?? el.id)} style={{ flex: 1, minWidth: 0 }}
                  onChange={(e) => api.updateElement(String(el.id), { name: e.target.value })} />
                {btn("显/隐", () => {
                  const ex = { ...((el.ppjsExtras ?? {}) as Record<string, unknown>) };
                  ex.hidden = !(ex.hidden === true || el.hidden === true);
                  api.updateElement(String(el.id), { ppjsExtras: ex, hidden: ex.hidden === true });
                  commit("元素可见性已切换");
                })}
                {i > 0 && btn("↑", () => {
                  const els = [...(deck.slides[slideIndex]?.elements ?? [])];
                  [els[i - 1], els[i]] = [els[i], els[i - 1]];
                  api.setDocument({ ...deck, slides: deck.slides.map((s, si) => si === slideIndex ? { ...s, elements: els as never } : s) });
                  commit("层级已上移");
                })}
              </div>
            ))}
          </div>
        </>;
        // F61 / F64 export: same settled-frame renderer as CLI export
        if (key === "export") return <>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("讲义（4 页/张，打印为 PDF）", () => {
              const ok = openHandoutExport(doc, 4);
              commit(ok ? "已打开讲义打印视图（可选择另存为 PDF）" : "弹窗被浏览器拦截，请允许弹窗后重试");
            })}
            {btn("备注页（打印为 PDF）", () => {
              const ok = openNotesPagesExport(doc);
              commit(ok ? "已打开备注页打印视图（可选择另存为 PDF）" : "弹窗被浏览器拦截，请允许弹窗后重试");
            })}
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {btn("导出当前页 JPEG", () => {
              void exportSlideJpeg(doc, slideIndex)
                .then((name) => commit(`已导出 JPEG：${name}`))
                .catch((e) => commit(`JPEG 导出失败：${(e as Error).message}`));
            })}
          </div>
        </>;
        return null;
      })()))}
    </div>
  );
}
