# spower

**SPower = 一份格式 + 两个一等公民入口（Agent Skill / 人类编辑器）+ 两条交付出口（自包含 HTML / PPTX）。**

`.ppjs` = Powerful Point + JSON，明文 JSON 单文件真源，模型与人共同读写。本仓库当前处于 **v0.5.0：Tauri 2 薄壳 + 软件本体更新入口**（v0.3.0 动画时间轴、v0.3.6 主题外观、v0.4.0 JSON 差异化动画层已落地）。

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
| 自包含分发 | `.ppjs.html`（单文件自包含 HTML，内含明文 `#spower-doc` JSON 数据块） |
| 交付出口 | `.pptx`（静态几何/元素级双向互转 + `<p:timing>` 动画注入） |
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

## 当前边界（v0.5.0）

- **桌面壳（Tauri 2）**：TS 内核零 Tauri import，同一份 `dist` 既可在纯浏览器 dev server 运行，也可在 Tauri WebView 运行；`.ppjs` 文件关联 + 单实例双击直达；三段保存链（校验 → 渲染校验 → 临时文件原子替换 + 写后读回比对）、草稿 / 最近文件 / 版本快照 / 关闭三选一；系统真实字体枚举、显式内嵌、不存在字体回退写回。
- **软件本体更新入口**：六态状态机 + 标题栏徽标 + 6 小时轮询；裸 GET 静态 `latest.json`，不上传文档或用户信息；离线硬阻断；便携版显示 Releases 链接。详见「安装与更新」。

### 上一轮边界（v0.4.0）

- 主题与外观（v0.3.6）：两皮肤 × 四模式——皮肤 `PowerPoint 橙`（官方 Office accent2 #ED7D31，默认）/ `液态玻璃`（材质叠加）；模式 `浅色` / `深色` / `跟随系统` / `跟随时间`（默认 20:00–07:00 深色，含跨午夜分支）共 8 组合，设置即保存即生效，偏好只存 `localStorage`（`spower.theme.v1`），**绝不写进 `.ppjs`**。
- 玻璃材质只用于工具栏 / 属性面板 / 弹窗与菜单 / Toast，**主编辑画布保持实色**；`prefers-reduced-transparency`、`forced-colors`、低配/省电（`hardwareConcurrency ≤ 2` / `deviceMemory ≤ 2` / 电池 ≤20% 且未充电）与「实色面板」开关一律回退同色调实色；最多两层玻璃；不动画 blur 半径。
- 首帧不闪：`index.html` `<head>` 内联 ES5 脚本先算 `data-sp-*` 属性（纯属性计算，无监听无请求），无存储记录时按浅色。
- 已落地：table/chart/media/svg 四类扩展元素（路径 B 占位注入）、属性面板、缩略图同源渲染、撤销重做、PDF / 逐页 PNG / 长图导出、**动画时间轴**——PPTX-safe 效果词表（12 个）、三种触发、动画窗格（增删重排 / 计时 / 拖拽时间条 / 单步预览 / 逐页显式开关 / 语义预设）、独立撤销栈、页级 transition（none/fade/morph）。
- **JSON 差异化动画层（v0.4.0）**：任意层嵌套 parallel/sequence 组（稳定 id + 组级触发，json-only）、motionTokens（一处改全 deck，kernel 展开）、纯数据 when 条件分支（motionFacts + motionSeed，可复现）、跨页 morph（稳定 id 自动配对）、配方库（token 定价展开）、任意 seek(t)（确定性求帧 + 像素级 bench 验证）。
- 动画播放为**视觉层覆盖**（inline transform/opacity/visibility/clip-path），不写文档数据 → 结构性绕过 undo 历史，导出 / 缩略图 / 打印一律画终态（settled frame 纪律）。
- charts-lite 只覆盖 bar / line / pie 三类；paragraph 按段落动画只做校验不做 UI；页面停留时长字段不存在，「整页总时长 > 停留」lint 落 v0.4.0；pause 恢复为快进语义（逐帧续播落 v0.4.0）。
- 不实现：PPTX 互转、`.ppjs.html` 打包与分发态签名自更新、Skill 文档包（v0.9.0）、`window.spower.loadDoc`、协作、跨层拖拽进组、exportBehavior 兑现（v0.6.0）。
- 编辑能力直接复用 SlideKit：局部富文本、拖拽缩放旋转吸附、多选对齐分布、图层锁定、撤销重做、缩放、放映。
- 一切渲染与导出线性缩放（动画位移量随 scale 换算，**时长不缩放**），不做响应式重排。

## 仓库内容归属

- `evidence.html`、`src/app/evidence.ts`、`scripts/ui-evidence.ts` 是 **v0.2.0 一次性实机留证产物**（浏览器端验证路径 B 注入），不是应用运行时代码。
- `evidence-anim.html`、`src/app/evidence-anim.ts`、`scripts/anim-evidence.ts` 是 **v0.3.0 一次性实机留证产物**（加载 → 单步预览 → 调时长 → 保存重开 → 演示推进），不是应用运行时代码。
- `scripts/export.ts`（导出）、`scripts/close-loop.ts`（v0.1.0 闭环验证）、`scripts/sk-check*.ts`（SlideKit 收货验证）、`scripts/anim-evidence.ts`（v0.3.0 留证驱动）是**可复现脚本**。
- 根目录这两个 HTML / 证据入口均为验证用途，可随时重跑，不参与构建产物。

## 安装与更新（v0.5.0 桌面壳）

- **首版必须手动下载一次**：带更新器的首版尚无 `latest.json`，检查更新收到 404 属正常提示而非故障。从 Releases 下载 `spower-setup.exe`（NSIS）或 `spower.msi` 安装后，后续版本走内置更新入口。
- **更新检查口径**：仅对静态 `https://github.com/MichaelZhouZ-studio/spower/releases/latest/download/latest.json` 发裸 GET，**不带任何标识符，绝不上传文档或用户信息**；挂载检查 + 每 6 小时轮询，默认按需检查且可在徽标面板关闭；离线模式硬阻断并显示原因。版本只升不降，回滚口径为「发一个更高版本把代码退回去」。
- **便携版**：`npm run tauri:portable` 使用 `--no-default-features --features portable`，不注册 updater 插件，标题栏显示「便携版 · Releases ↗」链接，不假装能自动更新。
- **签名密钥分工**：公钥写在 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`；私钥只作为 GitHub Secret `TAURI_SIGNING_PRIVATE_KEY`（可选 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）供 CI 使用，**永不进仓库**。本机可用 `npx tauri signer generate -- -w ~/.tauri/spower.key` 生成并自行保管；**密钥丢失会孤儿化整个更新通道**——已安装用户无法再收到签名更新，只能手动重装新版本。
- **发布链路前提**：远端默认分支需切到 `master`；push tag `v*` 触发 `.github/workflows/release.yml`，云端产出 `spower-setup.exe` / `.exe.sig`、`spower.msi` / `.msi.sig` 与 `latest.json`；本机不强行发布 Release。
- **字体法律与体积**：默认只用系统真实安装字体 + 回退链；「内嵌字体」是用户显式动作，选中 .ttf/.otf 后以 data URI 写入 `.ppjs` 的 `assets`，请确保拥有该字体的分发授权，并注意文件体积增长。

## 单文件分发态 `.ppjs.html` 与签名自更新（v0.6.0）

- `.ppjs.html` 是**自包含单文件 HTML**，零安装、零登录、零网络即可打开查看 / 编辑 / 演示；扩展名与 PowerPoint 系列无关联，Office 不会抢文件关联；内容仍是**明文 JSON**，位于唯一的 `<script id="spower-doc" type="application/json">` 数据块中，所有 `<` 转义为 `\u003c`，因此文档永远不会闭合自己的脚本标签。
- 保存 / 更新**只替换文档块**，外壳其余字节固定（`data-shell-contract` 记录精确 chrome/tail）；`npx tsx src/ppjshtml/pack.ts pack <doc.ppjs> <out.ppjs.html>` / `unpack` / `verify` 往返后 `.ppjs` 与源 canon 字节一致。主题偏好只存 `localStorage`，绝不写进 `.ppjs`。
- 分发态更新在「文件 → 关于与更新」中**按需检查**（默认不自动联网，可显式勾选启动时自动检查）：对静态 `manifest.json` 发裸 GET，**不带任何标识符，绝不上传文档内容 / 文件名 / 用户信息**；ECDSA P-256 / SHA-256 验签（公钥内嵌壳内）、`version > APP_VERSION` 防降级重放、下载后 sha256 比对、校验 `#spower-doc` 结构后把当前文档 splice 进新壳**写出一个新文件**，磁盘上的旧文件原样保留作回滚。离线模式硬阻断；版本只升不降，回滚口径为「发更高版本把代码退回去」。更新通道 = 签名代码，同步通道 = 惰性数据，永不混。
- **密钥分工**：公钥在 `src/ppjshtml/publicKey.ts`，私钥只在本机维护者目录 `~/.spower/release-key.json`（`npx tsx scripts/release-channel.ts keygen` 生成，**永不进仓库 / CI**）；**密钥丢失会孤儿化整个分发态更新通道**，首版仍需手动下载一次。发布者用 `sign --shell ... --version ... --url ... --out <dir>` 生成签名 manifest；`rehearse` 用一次性密钥排练五类拒收。
- **边界**：导入 PPTX 仅支持部分 Office 对象，不支持或简化项通过三级台账（carried / approximated / dropped）与 `PPTX_RAW` 原样保留块可见地登记，不静默吞、不把「只显终态」包装成双向达标；脚本级五类拒收已排练，**真实四类拒收关账留在 v1.0.0**。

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
