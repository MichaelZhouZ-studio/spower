/**
 * v0.5.0-patch · PowerPoint-style tab row + Ribbon groups.
 * Only real, verified commands are enabled. Unimplemented features are
 * rendered disabled with a "尚未实现" tooltip — never placeholder actions.
 */
import type { Ratio } from "../model";

export type TaskTab = "props" | "anim" | "basic";

export interface RibbonCtx {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onPresent: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onNewSlide: () => boolean;
  hasSk: (label: string, scope?: string) => boolean;
  hasSkMenu: (menu: string, item: string) => boolean;
  onSk: (label: string, scope?: string) => boolean;
  onSkMenu: (menu: string, item: string) => boolean;
  onRatio: (ratio: Ratio) => void;
  onBackstage: () => void;
  onOpenTask: (tab: TaskTab) => void;
  /** v0.7.0: open the basic-features pane at a specific group. */
  onBasic: (section: string) => void;
  onPreviewAnim: () => void;
  onFit: () => boolean;
  onTheme: () => void;
  onToggleThumbnails: () => boolean;
  onHelp: () => void;
  canUndo: boolean;
  canRedo: boolean;
  canNewSlide: boolean;
  canFit: boolean;
  canToggleThumbnails: boolean;
  capsDesktop: boolean;
}

export interface RibbonCmd {
  id: string;
  label: string;
  title: string;
  disabled?: boolean;
  run: () => void;
}

export interface RibbonGroup {
  name: string;
  commands: RibbonCmd[];
}

export interface RibbonTab {
  id: string;
  label: string;
  /** "file" opens Backstage instead of rendering a Ribbon strip. */
  backstage?: boolean;
  groups: RibbonGroup[];
}

const NYI = "尚未实现";

export const RIBBON_TABS: Array<{ id: string; label: string; backstage?: boolean }> = [
  { id: "file", label: "文件", backstage: true },
  { id: "home", label: "开始" },
  { id: "insert", label: "插入" },
  { id: "design", label: "设计" },
  { id: "transition", label: "切换" },
  { id: "animations", label: "动画" },
  { id: "slideshow", label: "幻灯片放映" },
  { id: "view", label: "视图" },
  { id: "help", label: "帮助" },
];

export function buildRibbonTab(id: string, ctx: RibbonCtx): RibbonTab {
  const cmd = (c: RibbonCmd): RibbonCmd => c;
  switch (id) {
    case "home":
      return {
        id,
        label: "开始",
        groups: [
          {
            name: "撤销",
            commands: [
              cmd({ id: "undo", label: "撤销", title: "撤销 (Ctrl+Z)", disabled: !ctx.canUndo, run: ctx.onUndo }),
              cmd({ id: "redo", label: "重做", title: "重做 (Ctrl+Y)", disabled: !ctx.canRedo, run: ctx.onRedo }),
            ],
          },
          {
            name: "幻灯片",
            commands: [
              cmd({ id: "new-slide", label: "新建页面", title: "插入新幻灯片 (Ctrl+M)", disabled: !ctx.canNewSlide, run: () => { ctx.onNewSlide(); } }),
              cmd({ id: "new-deck", label: "新建文稿", title: "新建空白文稿 (Ctrl+N)", run: ctx.onNew }),
            ],
          },
          {
            name: "字体",
            commands: [
              cmd({ id: "bold", label: "加粗", title: "选中文本后加粗", disabled: !ctx.hasSk("加粗", ".sk-format"), run: () => { ctx.onSk("加粗", ".sk-format"); } }),
              cmd({ id: "italic", label: "斜体", title: "选中文本后斜体", disabled: !ctx.hasSk("斜体", ".sk-format"), run: () => { ctx.onSk("斜体", ".sk-format"); } }),
              cmd({ id: "underline", label: "下划线", title: "选中文本后下划线", disabled: !ctx.hasSk("下划线", ".sk-format"), run: () => { ctx.onSk("下划线", ".sk-format"); } }),
              cmd({ id: "font-props", label: "字体与颜色", title: "在右侧属性面板设置字体、字号与颜色", run: () => ctx.onOpenTask("props") }),
            ],
          },
          {
            name: "段落",
            commands: [
              cmd({ id: "bullet", label: "项目列表", title: "项目列表", disabled: !ctx.hasSk("项目列表", ".sk-format"), run: () => { ctx.onSk("项目列表", ".sk-format"); } }),
              cmd({ id: "ordered", label: "编号列表", title: "编号列表", disabled: !ctx.hasSk("编号列表", ".sk-format"), run: () => { ctx.onSk("编号列表", ".sk-format"); } }),
              cmd({ id: "align-left", label: "左对齐", title: "文字左对齐", disabled: !ctx.hasSk("文字左对齐", ".sk-format"), run: () => { ctx.onSk("文字左对齐", ".sk-format"); } }),
              cmd({ id: "align-center", label: "居中", title: "文字居中", disabled: !ctx.hasSk("文字居中", ".sk-format"), run: () => { ctx.onSk("文字居中", ".sk-format"); } }),
              cmd({ id: "align-right", label: "右对齐", title: "文字右对齐", disabled: !ctx.hasSk("文字右对齐", ".sk-format"), run: () => { ctx.onSk("文字右对齐", ".sk-format"); } }),
            ],
          },
          {
            name: "编辑",
            commands: [
              cmd({ id: "format-painter", label: "格式刷", title: "复制文字与对象样式（v0.7.0）", run: () => ctx.onBasic("format") }),
              cmd({ id: "find-replace", label: "查找替换", title: "跨页查找与替换文本（v0.7.0）", run: () => ctx.onBasic("find") }),
              cmd({ id: "spellcheck", label: "拼写检查", title: "本地英文拼写检查与建议（v0.7.0）", run: () => ctx.onBasic("spell") }),
            ],
          },
          {
            name: "排列",
            commands: [
              ...([
                ["左对齐", "左对齐"], ["水平居中", "水平居中"], ["右对齐", "右对齐"],
                ["顶部对齐", "顶部对齐"], ["垂直居中", "垂直居中"], ["底部对齐", "底部对齐"],
                ["水平等距分布", "水平等距分布"], ["垂直等距分布", "垂直等距分布"],
              ] as const).map(([sk, label]) => cmd({
                id: `arrange-${label}`,
                label,
                title: `选中元素后${label}`,
                disabled: !ctx.hasSkMenu("排列", sk),
                run: () => { ctx.onSkMenu("排列", sk); },
              })),
            ],
          },
        ],
      };
    case "insert":
      return {
        id,
        label: "插入",
        groups: [
          {
            name: "文本与图片",
            commands: [
              cmd({ id: "insert-text", label: "文本框", title: "插入文本框", disabled: !ctx.hasSk("文字", ".sk-tools"), run: () => { ctx.onSk("文字", ".sk-tools"); } }),
              cmd({ id: "insert-image", label: "图片", title: "插入图片", disabled: !ctx.hasSk("图片", ".sk-tools"), run: () => { ctx.onSk("图片", ".sk-tools"); } }),
            ],
          },
          {
            name: "形状",
            commands: ([
              "矩形", "圆角矩形", "椭圆", "直线", "箭头", "块状箭头", "双向块状箭头",
            ] as const).map((shape) => cmd({
              id: `shape-${shape}`,
              label: shape,
              title: `插入${shape}`,
              disabled: !ctx.hasSkMenu("形状", shape),
              run: () => { ctx.onSkMenu("形状", shape); },
            })),
          },
          {
            name: "链接与媒体",
            commands: [
              cmd({ id: "insert-media", label: "音视频", title: "插入音频/视频 data URI（v0.7.0）", run: () => ctx.onBasic("link") }),
              cmd({ id: "insert-link", label: "超链接", title: "设置元素跳转目标页（v0.7.0）", run: () => ctx.onBasic("link") }),
              cmd({ id: "insert-table", label: "表格", title: `${NYI}：表格插入入口（已有数据模型与 Inspector 编辑）`, disabled: true, run: () => {} }),
              cmd({ id: "insert-chart", label: "图表", title: `${NYI}：图表插入入口（已有数据模型与 Inspector 编辑）`, disabled: true, run: () => {} }),
              cmd({ id: "insert-svg", label: "SVG", title: `${NYI}：SVG 插入入口`, disabled: true, run: () => {} }),
            ],
          },
        ],
      };
    case "design":
      return {
        id,
        label: "设计",
        groups: [
          {
            name: "页面设置",
            commands: [
              cmd({ id: "ratio-169", label: "16:9", title: "16:9（4K 基准 3840×2160，线性缩放）", run: () => ctx.onRatio("16:9") }),
              cmd({ id: "ratio-43", label: "4:3", title: "4:3（4K 基准 2880×2160，线性缩放）", run: () => ctx.onRatio("4:3") }),
              cmd({ id: "ratio-custom", label: "custom", title: "自定义宽高（在状态栏/Backstage 输入）", run: () => ctx.onRatio("custom") }),
            ],
          },
          {
            name: "幻灯片主题",
            commands: [
              cmd({ id: "slide-theme", label: "主题色与字体", title: "编辑 .ppjs 文档主题颜色（v0.7.0；应用外观在标题栏「外观」）", run: () => ctx.onBasic("master") }),
              cmd({ id: "master", label: "母版与版式", title: "母版/版式设计、应用与重置（v0.7.0）", run: () => ctx.onBasic("master") }),
            ],
          },
        ],
      };
    case "transition":
      return {
        id,
        label: "切换",
        groups: [
          {
            name: "页面切换",
            commands: [
              cmd({ id: "open-trans", label: "转场设置", title: "在右侧动画窗格设置 fade / morph 转场", run: () => ctx.onOpenTask("anim") }),
              cmd({ id: "trans-more", label: "更多转场", title: `${NYI}：更多转场类型（v0.7.0；当前支持 fade / morph）`, disabled: true, run: () => {} }),
            ],
          },
        ],
      };
    case "animations":
      return {
        id,
        label: "动画",
        groups: [
          {
            name: "动画窗格",
            commands: [
              cmd({ id: "open-anim", label: "动画窗格", title: "打开右侧动画窗格（v0.3.0/0.4.0 全部逻辑）", run: () => ctx.onOpenTask("anim") }),
              cmd({ id: "preview-anim", label: "预览本页", title: "预览当前页动画组", run: ctx.onPreviewAnim }),
              cmd({ id: "quick-anim", label: "一键添加动画", title: `${NYI}：请在动画窗格内添加效果与组`, disabled: true, run: () => {} }),
            ],
          },
        ],
      };
    case "slideshow":
      return {
        id,
        label: "幻灯片放映",
        groups: [
          {
            name: "开始放映",
            commands: [
              cmd({ id: "present", label: "放映 (F5)", title: "从当前页开始演示，Esc 退出", run: ctx.onPresent }),
              cmd({ id: "rehearsal", label: "换页与循环", title: "定时自动换页与循环放映（v0.7.0）", run: () => ctx.onBasic("page") }),
              cmd({ id: "speaker-view", label: "演讲者视图", title: `${NYI}：双屏演讲者视图（v0.8.0）`, disabled: true, run: () => {} }),
            ],
          },
        ],
      };
    case "view":
      return {
        id,
        label: "视图",
        groups: [
          {
            name: "窗格",
            commands: [
              cmd({ id: "toggle-thumbs", label: "缩略图栏", title: "显示/隐藏左侧缩略图栏", disabled: !ctx.canToggleThumbnails, run: () => { ctx.onToggleThumbnails(); } }),
              cmd({ id: "view-props", label: "属性面板", title: "在右侧任务窗格打开属性页签", run: () => ctx.onOpenTask("props") }),
              cmd({ id: "view-anim", label: "动画窗格", title: "在右侧任务窗格打开动画页签", run: () => ctx.onOpenTask("anim") }),
              cmd({ id: "view-basic", label: "基本功能", title: "母版/页脚/格式刷/查找替换/裁剪/表格图表/备注（v0.7.0）", run: () => ctx.onBasic("master") }),
            ],
          },
          {
            name: "缩放与外观",
            commands: [
              cmd({ id: "fit", label: "适应窗口", title: "画布缩放适应窗口", disabled: !ctx.canFit, run: () => { ctx.onFit(); } }),
              cmd({ id: "appearance", label: "外观设置", title: "皮肤 × 浅深模式（仅存 localStorage）", run: ctx.onTheme }),
            ],
          },
        ],
      };
    case "help":
      return {
        id,
        label: "帮助",
        groups: [
          {
            name: "支持",
            commands: [
              cmd({ id: "help", label: "快捷键与说明", title: "查看快捷键与当前边界", run: ctx.onHelp }),
              cmd({ id: "about", label: "关于与更新", title: "打开 Backstage 关于页", run: ctx.onBackstage }),
            ],
          },
        ],
      };
    default:
      return { id: "home", label: "开始", groups: [] };
  }
}

export function Ribbon({ tab, ctx }: { tab: string; ctx: RibbonCtx }) {
  if (tab === "file") return null;
  const spec = buildRibbonTab(tab, ctx);
  return (
    <div className="sp-ribbon-groups" role="region" aria-label={`${spec.label} 选项卡命令`}>
      {spec.groups.map((g) => (
        <div className="sp-ribbon-group" key={g.name}>
          <div className="sp-ribbon-commands">
            {g.commands.map((c) => (
              <button
                key={c.id}
                type="button"
                className="sp-ribbon-cmd"
                title={c.title}
                disabled={c.disabled}
                onClick={c.run}
              >{c.label}</button>
            ))}
          </div>
          <span className="sp-ribbon-group-label">{g.name}</span>
        </div>
      ))}
    </div>
  );
}
