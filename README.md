# spower

**SPower = 一份格式 + 两个一等公民入口（Agent Skill / 人类编辑器）+ 两条交付出口（自包含 HTML / PPTX）。**

`.ppjs` = Powerful Point + JSON，明文 JSON 单文件真源，模型与人共同读写。本仓库当前处于 **v0.2.0：编辑完备**（动画时间轴将在 v0.3.0 落地）。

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
| SlideKit 适配 | `@local/slidekit` 0.2.0，MIT，tarball 再分发于 `third_party/`（不在 npm registry） |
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

## 当前边界（v0.2.0）

- 已落地：table/chart/media/svg 四类扩展元素（schema 附加式扩展）、属性面板（Inspector）、缩略图同源渲染、撤销重做、Esc 演示、PDF / 逐页 PNG / 长图导出（playwright-core + 本机 Edge）。
- SlideKit 扩展采用**路径 B**：SlideKit 类型封闭（只收 text/shape/image），扩展元素以透明 rect 占位（`ppjsType` / `ppjsData`）承载，宿主对画布 / 缩略图 / 放映的 `[data-element-id]` 节点注入同源渲染输出。
- 不实现：动画运行时 / 时间轴 UI（v0.3.0）、PPTX 互转、`.ppjs.html` 打包、Tauri 壳、Skill 文档包、`window.spower.loadDoc`、协作。
- charts-lite 只覆盖 bar / line / pie 三类，为已知边界，不在 v0.3.0 扩展（详见 docs/format.md）。
- 编辑能力直接复用 SlideKit：局部富文本、拖拽缩放旋转吸附、多选对齐分布、图层锁定、撤销重做、缩放、放映。
- 一切渲染与导出线性缩放，不做响应式重排。

## 仓库内容归属

- `evidence.html`、`src/app/evidence.ts`、`scripts/ui-evidence.ts` 是 **v0.2.0 一次性实机留证产物**（浏览器端验证路径 B 注入），不是应用运行时代码。
- `scripts/export.ts`（导出）、`scripts/close-loop.ts`（v0.1.0 闭环验证）、`scripts/sk-check*.ts`（SlideKit 收货验证）是**可复现脚本**。
- 根目录这两个 HTML / 证据入口均为验证用途，可随时重跑，不参与构建产物。

## 已知 warning

- **tag/分支同名（v0.1.0 / v0.2.0）**：本地同名分支已删除，tag 保留（指向同一 commit，无历史丢失）。远端 `refs/heads/v0.2.0` 因是 GitHub 仓库默认分支暂无法删除（本环境 api.github.com SSL 直连失败，无 gh CLI），需在 GitHub Web 设置中把默认分支切到 master 后删除，或保留登记为 warning。
- **radius 已知近似**：SlideKit shape 无原生圆角，`shape.radius` 渲染为 roundRect 近似（详见 docs/format.md）。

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
