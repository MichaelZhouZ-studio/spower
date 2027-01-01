/**
 * v0.5.0-patch · PowerPoint-style Backstage ("文件" 页).
 * Reuses the v0.5.0 file lifecycle (three-stage save, recent, drafts,
 * snapshots, close handshake) — never a second save implementation.
 */
import { useState, type ReactNode } from "react";
import type { RecentEntry } from "../shell/port";

export interface BackstageProps {
  version: string;
  capsDesktop: boolean;
  recent: RecentEntry[];
  exportCommand: string;
  updateBadge?: ReactNode;
  distributionUpdate?: ReactNode;
  onClose: () => void;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onOpenRecent: (path: string) => void;
  onCopy: (text: string) => void;
  /** v0.7.0 F55/F56: real in-editor PPTX import/export through the OOXML bridge. */
  onImportPptx?: (file: File) => void;
  onExportPptx?: () => void;
}

type Page = "home" | "new" | "open" | "save" | "saveas" | "recent" | "export" | "about";

const NAV: Array<{ id: Page; label: string }> = [
  { id: "home", label: "概览" },
  { id: "new", label: "新建" },
  { id: "open", label: "打开" },
  { id: "save", label: "保存" },
  { id: "saveas", label: "另存为" },
  { id: "recent", label: "最近" },
  { id: "export", label: "导出" },
  { id: "about", label: "关于与更新" },
];

export function Backstage({
  version, capsDesktop, recent, exportCommand, updateBadge, distributionUpdate,
  onClose, onNew, onOpen, onSave, onSaveAs, onOpenRecent, onCopy,
  onImportPptx, onExportPptx,
}: BackstageProps) {
  const [page, setPage] = useState<Page>("home");
  const act = (fn: () => void) => () => { fn(); onClose(); };

  return (
    <div className="sp-backstage" role="dialog" aria-modal="true" aria-label="文件">
      <nav className="sp-backstage-nav sp-ui sp-glass" aria-label="文件页导航">
        <button className="sp-backstage-back" onClick={onClose} title="返回编辑器 (Esc)">← 返回</button>
        {NAV.map((n) => (
          <button key={n.id} className={page === n.id ? "sp-active" : ""} onClick={() => setPage(n.id)}>{n.label}</button>
        ))}
      </nav>
      <section className="sp-backstage-body" aria-label={NAV.find((n) => n.id === page)?.label}>
        <h2>{NAV.find((n) => n.id === page)?.label}</h2>
        {page === "home" && (
          <div className="sp-backstage-tiles">
            <button onClick={act(onNew)}><strong>新建文稿</strong><span>空白 .ppjs，16:9 / 4:3 / custom</span></button>
            <button onClick={act(onOpen)}><strong>打开 .ppjs</strong><span>明文 JSON 单文件真源</span></button>
            <button onClick={act(onSave)}><strong>保存</strong><span>校验 → 渲染编译 → 原子替换 + 读回</span></button>
            <button onClick={() => setPage("export")}><strong>导出</strong><span>PDF / 逐页 PNG / 长图（CLI settled frame）</span></button>
          </div>
        )}
        {page === "new" && (
          <div className="sp-backstage-card">
            <p>创建新的空白 `.ppjs` 演示文稿（不修改当前文件）。</p>
            <button className="sp-primary" onClick={act(onNew)}>新建空白文稿</button>
          </div>
        )}
        {page === "open" && (
          <div className="sp-backstage-card">
            <p>打开明文 `.ppjs` 单文件；桌面壳使用原生文件对话框，Web 端使用文件选择器。</p>
            <button className="sp-primary" onClick={act(onOpen)}>选择文件…</button>
            {onImportPptx && (
              <label className="sp-field-label">
                导入 PPTX（原生 OOXML → `.ppjs`，含备注 / 转场 / 动画 / PPTX_RAW）
                <input type="file" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) act(() => onImportPptx(f))(); e.target.value = ""; }} />
              </label>
            )}
            <p className="sp-muted">PDF 导入不在本轮范围；PPTX 导入由 v0.7.0 浏览器端原生 OOXML 桥提供。</p>
          </div>
        )}
        {page === "save" && (
          <div className="sp-backstage-card">
            <p>三段保存链：schema 校验 → 渲染编译检查 → 临时文件原子替换 + 写后读回比对；保存前自动生成版本快照。</p>
            <button className="sp-primary" onClick={act(onSave)}>保存当前文稿</button>
          </div>
        )}
        {page === "saveas" && (
          <div className="sp-backstage-card">
            <p>另存为新的 `.ppjs` 路径（Ctrl+Shift+S）。</p>
            <button className="sp-primary" onClick={act(onSaveAs)}>另存为…</button>
          </div>
        )}
        {page === "recent" && (
          <div className="sp-backstage-card">
            {capsDesktop && recent.length > 0 ? (
              <ul className="sp-recent-list">
                {recent.map((r) => (
                  <li key={r.path}>
                    <button onClick={act(() => onOpenRecent(r.path))}>
                      <strong>{r.title}</strong><span>{r.path}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sp-muted">{capsDesktop ? "暂无最近文件。" : "最近文件与草稿恢复需要桌面壳（Tauri）。"}</p>
            )}
          </div>
        )}
        {page === "export" && (
          <div className="sp-backstage-card">
            <p>导出基于 settled frame（零播放、无脚本、无 keyframes），由本地 CLI 调用本机 Edge 完成。</p>
            <div className="sp-export-grid">
              <div><strong>PDF</strong><span>按页矢量导出</span></div>
              <div><strong>逐页 PNG</strong><span>page-01.png …</span></div>
              <div><strong>长图 PNG</strong><span>export-long.png</span></div>
            </div>
            <label className="sp-field-label" htmlFor="sp-export-cmd">执行命令</label>
            <div className="sp-cmd-row">
              <code id="sp-export-cmd">{exportCommand}</code>
              <button onClick={() => onCopy(exportCommand)}>复制命令</button>
            </div>
            {onExportPptx ? (
              <button className="sp-primary" onClick={act(onExportPptx)}>
                导出 PPTX（编辑器内一键，原生 OOXML + PPTX_RAW）
              </button>
            ) : (
              <button disabled title="尚未实现：编辑器内一键导出；请使用上方已实现的 CLI 命令">
                编辑器内一键导出（尚未实现）
              </button>
            )}
            <p className="sp-muted">讲义 / 备注页 PDF 与当前页 JPEG 在右侧「基本功能 → 导出」中一键生成。</p>
          </div>
        )}
        {page === "about" && (
          <div className="sp-backstage-card">
            <p><strong>SPower v{version}</strong> · `.ppjs`（Powerful Point + JSON）明文单文件 · MIT</p>
            <p className="sp-muted">当前能力边界：.ppjs 编辑 / 动画时间轴 / 参数化与条件 / 双主题 / 桌面壳与文件关联 / 签名自更新入口。PPTX 双向互转与 .ppjs.html 打包在 v0.6.0。</p>
            {capsDesktop && <div className="sp-about-update">{updateBadge}</div>}
            {distributionUpdate}
          </div>
        )}
      </section>
    </div>
  );
}
