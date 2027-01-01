# spower

**SPower = 一份格式 + 两个一等公民入口（Agent Skill / 人类编辑器）+ 两条交付出口（自包含 HTML / PPTX）。**

`.ppjs` = Powerful Point + JSON，明文 JSON 单文件真源，模型与人共同读写。本仓库当前处于 **v0.4.0：JSON 差异化动画层**（v0.3.0 动画时间轴、v0.3.6 主题外观已落地）。

## 格式一句话

`.ppjs` 是明文 JSON 单文件（不是 PowerPoint 系列扩展名，Office 不会抢文件关联），`format` 标识为 `spower/slides`。格式细节见 [docs/format.md](docs/format.md)。

## 两个特色的一句话

> **A 的一句人话**：改一个字，文件里就只多一行改动记录，用眼睛能确认「没碰别的地方」。PPTX 是压缩包，改一个字要整包拆开翻一堆 XML 再重打包；我们是记事本能打开的明文，改哪行写哪行。
>
> **B 的一句人话**：动画是「能算出某一秒长啥样」的数据，不是「必须放一遍才知道」的视频。拖到哪一秒都能立刻定格，而导出 / 打印 / 缩略图永远给动完的完整画面。
>
> **对外话术**：PowerPoint 能调的我们都能调；PowerPoint 说不清的改动，我们一眼看得见。动画随便拖到哪一秒，交出去永远是完整的一页。

它俩各救一件事：

| 原始吐槽 | 由谁解决 |
|---|---|
| 改一个精细处要跟 AI 磨几十轮、疯狂截图验收 | A |
| 动画只能选类型、不能控时长、不能控加与不加 | B + v0.3.0 时间轴 |

场景验收口径见 [docs/COVERAGE.md](docs/COVERAGE.md) 区 4（A1–A3 / B1–B3）。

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

## 当前边界（v0.4.0）

- 主题与外观（v0.3.6）：两皮肤 × 四模式——皮肤 `PowerPoint 橙`（官方 Office accent2 #ED7D31，默认）/ `液态玻璃`（材质叠加）；模式 `浅色` / `深色` / `跟随系统` / `跟随时间`（默认 20:00–07:00 深色，含跨午夜分支）共 8 组合，设置即保存即生效，偏好只存 `localStorage`（`spower.theme.v1`），**绝不写进 `.ppjs`**。
- 玻璃材质只用于工具栏 / 属性面板 / 弹窗与菜单 / Toast，**主编辑画布保持实色**；`prefers-reduced-transparency`、`forced-colors`、低配/省电（`hardwareConcurrency ≤ 2` / `deviceMemory ≤ 2` / 电池 ≤20% 且未充电）与「实色面板」开关一律回退同色调实色；最多两层玻璃；不动画 blur 半径。
- 首帧不闪：`index.html` `<head>` 内联 ES5 脚本先算 `data-sp-*` 属性（纯属性计算，无监听无请求），无存储记录时按浅色。
- 已落地：table/chart/media/svg 四类扩展元素（路径 B 占位注入）、属性面板、缩略图同源渲染、撤销重做、PDF / 逐页 PNG / 长图导出、**动画时间轴**——PPTX-safe 效果词表（12 个）、三种触发、动画窗格（增删重排 / 计时 / 拖拽时间条 / 单步预览 / 逐页显式开关 / 语义预设）、独立撤销栈、页级 transition（none/fade/morph）。
- **JSON 差异化动画层（v0.4.0）**：任意层嵌套 parallel/sequence 组（稳定 id + 组级触发，json-only）、motionTokens（一处改全 deck，kernel 展开）、纯数据 when 条件分支（motionFacts + motionSeed，可复现）、跨页 morph（稳定 id 自动配对）、配方库（token 定价展开）、任意 seek(t)（确定性求帧 + 像素级 bench 验证）。
- 动画播放为**视觉层覆盖**（inline transform/opacity/visibility/clip-path），不写文档数据 → 结构性绕过 undo 历史，导出 / 缩略图 / 打印一律画终态（settled frame 纪律）。
- charts-lite 只覆盖 bar / line / pie 三类；paragraph 按段落动画只做校验不做 UI；页面停留时长字段不存在，「整页总时长 > 停留」lint 落 v0.4.0；pause 恢复为快进语义（逐帧续播落 v0.4.0）。
- 不实现：PPTX 互转、`.ppjs.html` 打包、Tauri 壳、Skill 文档包、`window.spower.loadDoc`、协作、JSON 差异化动画层（嵌套组 / motionTokens 参数化 / 条件分支 / 配方库）、跨页 morph tween。
- 编辑能力直接复用 SlideKit：局部富文本、拖拽缩放旋转吸附、多选对齐分布、图层锁定、撤销重做、缩放、放映。
- 一切渲染与导出线性缩放（动画位移量随 scale 换算，**时长不缩放**），不做响应式重排。

## 仓库内容归属

- `evidence.html`、`src/app/evidence.ts`、`scripts/ui-evidence.ts` 是 **v0.2.0 一次性实机留证产物**（浏览器端验证路径 B 注入），不是应用运行时代码。
- `evidence-anim.html`、`src/app/evidence-anim.ts`、`scripts/anim-evidence.ts` 是 **v0.3.0 一次性实机留证产物**（加载 → 单步预览 → 调时长 → 保存重开 → 演示推进），不是应用运行时代码。
- `scripts/export.ts`（导出）、`scripts/close-loop.ts`（v0.1.0 闭环验证）、`scripts/sk-check*.ts`（SlideKit 收货验证）、`scripts/anim-evidence.ts`（v0.3.0 留证驱动）是**可复现脚本**。
- 根目录这两个 HTML / 证据入口均为验证用途，可随时重跑，不参与构建产物。

## 已知 warning

- **远端默认分支仍指向 `refs/heads/v0.2.0`（v0.3.6 复核：`git ls-remote --heads origin` 仍见 `refs/heads/v0.2.0` = 3dccb54，本环境仍无法修改）**：`api.github.com` SSL 直连失败、无 `gh` CLI，需在 GitHub Web 设置中切换默认分支后删除；所有 push 一律用显式 ref 消歧（`refs/heads/master` / `refs/tags/…`）。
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

## 性能（结构性开销）

- 结构性开销更少：`.ppjs` 是明文单文件——打开 = 读一个 JSON；改一处 = 改一行写回同一文件；导出 / 缩略图 / 打印永远读文档终态（settled frame），不播动画、不逐帧截图。对照 OOXML（PPTX）是 ZIP 封装的多 XML 部件集合：打开要解包解析，改一处要整包重序列化。
- 实测数据：`node scripts/bench.mjs` → [docs/reports/bench.json](docs/reports/bench.json)（v0.3.5 报告内附解读）。

## 总验收（v1 完整目标，当前轮不要求通过）

> 给模型 `agents.md` + 一份 `.ppjs`，要求「把第 3 页副标题的入场从 600ms 改到 300ms，且只改这一页」。
> **结果 diff 只有一处，无截图验收，无对话往返；人再在时间轴上把同一条拖到 250ms，导出 PPTX 后该动画仍在 `<p:timing>` 里可验证。**

## 许可证

MIT，见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。
