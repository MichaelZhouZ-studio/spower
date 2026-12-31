# spower

**SPower = 一份格式 + 两个一等公民入口（Agent Skill / 人类编辑器）+ 两条交付出口（自包含 HTML / PPTX）。**

`.ppjs` = Powerful Point + JSON，明文 JSON 单文件真源，模型与人共同读写。本仓库当前处于 **v0.1.0：可存可开的最小闭环**。

## 格式一句话

`.ppjs` 是明文 JSON 单文件（不是 PowerPoint 系列扩展名，Office 不会抢文件关联），`format` 标识为 `spower/slides`。格式细节见 [docs/format.md](docs/format.md)。

## 命名冻结表

| 项 | 值 |
|---|---|
| 项目 / 仓库 | `spower` |
| 主格式扩展名 | `.ppjs` |
| `format` 标识 | `spower/slides` |
| 自包含分发 | `.ppjs.html`（本轮不实现） |
| 交付出口 | `.pptx`（本轮不实现） |
| 校验 CLI | `spctl`（`validate` / `diff` / `canon`） |
| Skill 目录 / 触发词 | `spower-slides`（v0.7.0） |
| 浏览器 API | `window.spower.loadDoc`（本轮不实现） |
| 许可证 | MIT |

## v1 非目标（明确不做）

- 实时协作 / CRDT
- 云端与账号
- 手机编辑
- 自研图表与公式引擎
- AI 生图
- MP4 导出
- 模板市场
- 官方模型通道
- ZIP 容器（`.ppjs` 保持明文单文件 JSON，资源以 `data:` URI 内嵌进 `assets`）

## 当前边界（v0.1.0）

- 不实现：动画运行时 / 时间轴 UI、PPTX 互转、`.ppjs.html` 打包、Tauri 壳、Skill 文档包、`window.spower.loadDoc`、表格/图表编辑器（SlideKit 自身亦不含）、协作。
- 编辑能力直接复用 SlideKit：局部富文本、拖拽缩放旋转吸附、多选对齐分布、图层锁定、撤销重做、缩放、放映。
- 一切渲染与导出线性缩放，不做响应式重排。

## 工具链

```bash
npm install
npm run dev        # 本地编辑器
npm run build      # tsc --noEmit && vite build
npm test
npx tsx src/cli/spctl.ts validate <file.ppjs>
npx tsx src/cli/spctl.ts canon <file.ppjs>
npx tsx src/cli/spctl.ts diff <a.ppjs> <b.ppjs>
```

技术栈：Vite + React + TypeScript，Node 22.13+ 或 24+。

## 总验收（v1 完整目标，当前轮不要求通过）

> 给模型 `agents.md` + 一份 `.ppjs`，要求「把第 3 页副标题的入场从 600ms 改到 300ms，且只改这一页」。
> **结果 diff 只有一处，无截图验收，无对话往返；人再在时间轴上把同一条拖到 250ms，导出 PPTX 后该动画仍在 `<p:timing>` 里可验证。**

## 许可证

MIT，见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。
