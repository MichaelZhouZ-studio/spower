# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.0] - 2027-01-01

基本功能冲刺 100%：**首次重算覆盖率快照，基本 41/41 = 100%**（高级 3/19 留 F39/F40/F41，其余 16 项留 v0.8.0；不做 6 不进分母；有效分母 60 达标 44 = 73.3%）。`.ppjs` `version: 1` 与 7 条格式不变量不变、全部能力附加式扩展；主题偏好仍只存 `localStorage`、绝不进 `.ppjs`；**无新增 npm 依赖、无 AGPL/专有 PPTX 解析包**；**Skill 文档包仍压到 v0.9.0、高级项冲刺留 v0.8.0、四类拒收关账留 v1.0.0**。本轮不启动 release、不推远端 tag、不触发 CI。

### Added / Changed

- **Step 1 差距表**：`docs/reports/v0.7.0-step1.md` 按磁盘真实代码重判 v0.6.0 基本 41 项（达标 14 / 部分 17 / 未实现 10），产出基本 41 项逐一状态表、G1–G8 实现路径对照表与许可证核对表；只出表不动功能代码。
- **纯数据附加式功能内核**：`src/features.ts` + `src/validateFeatures.ts` + `src/model.ts` + `src/validate.ts`，覆盖母版/版式/占位符、背景图与渐变、隐藏页、页码/日期/页脚、定时换页与循环、段落缩进段距/列表/自动适应、图片裁剪、形状渐变/虚线/箭头、连接线与组合、表格行列与合并/逐格边框底纹、图表数据编辑、格式刷、查找替换、本地拼写检查（OSA Damerau-Levenshtein）与超链接；`canon` 幂等与单处 diff 不回退。
- **四表面同源渲染与导出**：`src/app/surfaces.ts`、`src/export/staticSlide.ts`、`scripts/export.ts` 支持母版/版式继承、页脚、裁剪、渐变虚线箭头、连接线、组合、合并表格与文本增强；新增 JPEG 格式、`--handout 2|4|6|9` 讲义与 `--notes-pages` 备注页；浏览器侧 `src/app/exportBrowser.ts` 复用同一 settled-frame 渲染器提供讲义/备注页打印与当前页 JPEG 下载。
- **PPTX 原生映射与编辑器内互转**：`src/pptx/ooxml.ts` / `convert.ts` 将段落 extras、列表、autofit、链接、渐变、虚线、箭头、`<a:srcRect>`、合并表格与逐格边框、`<p:cxnSp>` / `<p:grpSp>`、背景渐变/图片、`<p:transition advTm>`、`<p:showPr loop>`、`<p:hf>`、`slideMaster1.xml` / `slideLayoutN.xml` 与 `ppt/notesSlides/notesSlideN.xml` 升为原生 OOXML，叠加 `PPTX_RAW` 零静默丢（含 solid 背景被渐变/图片覆盖时的原样保留）；`src/app/pptxBrowser.ts` + `Backstage.tsx` 通过 Web Streams + stored ZIP + 最小 Buffer 兼容层把同一 OOXML 核心接入浏览器，实现编辑器内一键导入/导出 PPTX（零新增依赖）。
- **编辑器命令桥与基本功能任务面板**：`src/app/basicCommands.ts`、`BasicFeaturesPanel.tsx`、`Ribbon.tsx`、`App.tsx`、`presentController.ts`，13 个基本功能分组全走现有 `DeckApi` 与同一 undo 栈；放映跳过隐藏页、版式元素可见、定时换页与循环；`html[data-sp-*]` 参考线/标尺/网格线仅存视图不进 `.ppjs`。
- **Step 3 双列验收与 C1 无损化**：`scripts/v070-dual-check.ts` 27/27 编辑器入口 + PPTX 往返 `diffPaths=0` / `nativeCarried=33` / `nativeMissing=[]` / `droppedWithoutPreservation=[]`；`src/adapter/slidekitAdapter.ts` 增加 `ppjsNativeDefaults` / `ppjsLinkSegments` / `ppjsSrc` sidecar，修复内联 `<a>` 链接、`data:` 图片与 SlideKit 默认字段规范化差异，`B1_adapterDiff=0`、`C1_saveReopenEqual=true`。

### Invariants

- `docs/COVERAGE.md` 区 1 增加显式「状态」列并首次重算；区 2 99 条探针同口径重算为 carried 60 / approximated 9 / dropped 30（v0.3.5 基线 36 / 9 / 54 保留作历史快照）。
- `npm test 199/199`（172 基线 + 27 本轮新增）、`npx tsc --noEmit`、`npm run build`、`cargo test 4/4`、`node scripts/bench.mjs` 四项（`pixelCompared=true`）、`theme-contrast failures:0`、`PPTX_VERIFY_OK`、`TIMING_LEDGER_OK`（10 行，carried 29 / approximated 11 / dropped 42）、`REHEARSAL_OK` 10/10、`DIST_EVIDENCE_OK`、`V070_DUAL_OK`、`V070_EVIDENCE_OK` 与 `WYSIWYG/LAYOUT/SHELL/UPDATE/UPDATE_REJECT/ANIM/THEME` 留证全绿；`spctl validate minimal` = `OK, 0 problems`、canon 幂等、`spctl diff v1 v2` 仅一处。
- 两个 release 阻塞未清：远端默认分支仍指 `refs/heads/v0.2.0`、`TAURI_SIGNING_PRIVATE_KEY` Secret 未确认；桌面 release 链路维持 unsupported。tag `v0.7.0` 仅本地、未推远端、CI 未触发、release 未启动。

## [0.6.0] - 2027-01-01

交付双出口：`.ppjs.html` 自包含打包 + `.pptx` 静态几何/元素级双向互转 + `<p:timing>` 动画注入 + `.ppjs.html` 分发态签名自更新。**无 `.ppjs` schema 变更（`version: 1` 不变，未知字段保留）、主题偏好不进 `.ppjs`、Skill 文档包仍压到 v0.9.0、桌面 Tauri updater 通道与 CI 配置未改。** 本轮不启动 release、不推远端 tag、不触发 CI。

### Added / Changed

- **Step 0 · 单步撤销事务**：`src/app/undoGroup.ts` 指纹守护 `CompoundTx`，合并 SlideKit `addSlide` + 两次 `addElement` 的多笔原子历史为一次 Ctrl+Z / Ctrl+Y；所有撤销重做入口统一走复合事务并升级为 capture-phase 快捷键（`tests/newslide-undo.test.ts`）。
- **Step 1 · `.ppjs.html` 自包含分发**：`src/ppjshtml/contract.ts` / `pack.ts`（pack / unpack / shell / verify）+ `src/app/embeddedDoc.ts` + `vite.single.config.ts`；唯一明文 `#spower-doc` JSON 块、所有 `<` 转义 `\u003c`、`data-shell-contract` 精确保存 chrome/tail 字节、保存只换数据块；零安装零登录零网络可看可改可演示；主题偏好仅存 `localStorage`。
- **Step 2 · PPTX 双向互转**：`src/pptx/zip.ts`（依赖-free ECMA-376 ZIP）、`ooxml.ts`（2160 基准 → EMU `3175` 线性换算，text/shape/image/table/chart/media/svg 7 类元素）、`ledger.ts`（carried / approximated / dropped 三级台账）、`convert.ts`（`docProps/custom.xml` `SPOWER_PPTX_RAW` 原样透传，支持路径精确还原）；路径 B 四类元素与占位符可进可出，导入简化项显示兼容性说明，不静默吞。
- **Step 3 · `<p:timing>` 与 exportBehavior 兑现**：`src/pptx/timing.ts` native 同构注入（trigger 对齐 clickEffect / withEffect / afterEffect，merge-safe），`export-behavior-map.ts` 按 `native → approximated → json-only` 顺序逐条兑现 v0.4.0 §4 十行映射；非 carried 项带稳定 code / source / explanation，json-only 明确 dropped 并进原样保留块；PPTX-safe 12 效果词表与 no-downgrade（`bad-unknown-effect` 继续拒绝）未绕过。
- **Step 4 · `.ppjs.html` 签名自更新通道**：`src/ppjshtml/signing.ts` / `publicKey.ts`、`src/app/DistUpdatePanel.tsx`、`scripts/release-channel.ts`；ECDSA P-256 / SHA-256 验签、裸 GET 静态 manifest、零标识符、`version > APP_VERSION` 防降级重放、sha256 pin、`#spower-doc` 结构门禁（拒绝自我闭合/注入脚本）、splice 进新壳输出新文件而旧文件原样留作回滚、离线硬阻断、按需检查默认关闭自动联网；私钥仅本机 `~/.spower/release-key.json`，不进仓库/CI；五类负例脚本级排练通过（真实四类拒收关账留 v1.0.0）。

### Invariants

- `.ppjs` 格式 7 条不变量、三档比例与线性缩放、PPTX-safe 效果词表与 no-downgrade、settled frame、C1 双源一致性、内核零 Tauri import、9 圆形控制点 + 旋转手柄与真实占位符全部不回退。
- `npm test 172/172`（153 基线 + 19 本轮新增）、`npx tsc --noEmit`、`npm run build`、`cargo test 4/4`、带签名 `tauri build`（产物在 `C:/spower-target`）、`bench` 四项（`pixelCompared=true`）、`theme-contrast failures:0`、`DIST/PPTX/TIMING/RELEASE/WYSIWYG/LAYOUT/SHELL/UPDATE/ANIM/THEME` 留证全绿；`spctl validate minimal` = `OK, 0 problems`、canon 幂等、`spctl diff v1 v2` 仅一处。
- `docs/COVERAGE.md` 回填实现位置 / 版本 / 验证方式 / PPTX 往返状态，快照数字口径保持 v0.3.5 不变、重算留到 v0.7.0 / v0.8.0；远端默认分支仍指 `refs/heads/v0.2.0`、`TAURI_SIGNING_PRIVATE_KEY` Secret 未确认；tag `v0.6.0` 仅本地、未推远端、CI 未触发、release 未启动。

## [0.5.5] - 2027-01-01

WYSIWYG 与直接图形化编辑。**无 `.ppjs` schema 变更、无新依赖（Moveable/Selecto 用 SlideKit 已内置）、主题偏好不进 `.ppjs`、exportBehavior 本轮不兑现、Skill 文档包仍压到 v0.9.0。** 本轮不启动 release、不推远端 tag、不触发 CI。

### Added / Changed

- **直接图形化编辑视觉**：`src/theme/app.css` 将 SlideKit 内置 Moveable 的控制点由 2px 圆角方点改为 PowerPoint 式圆形 8 控制点 + 顶部圆形旋转手柄（主题橙描边，4K fit 缩放下仍清晰），只覆盖 `moveable-` 节点、不加到目标元素；拖移/缩放/旋转、吸附参考线、多选、对齐分布、锁定、双击就地文本编辑沿用 SlideKit 既有能力，不重写、不新引依赖。
- **属性面板 ↔ 直接操作双向同步**：两者写同一 `SlideKit store` 撤销栈；新增 `tests/direct-edit.test.ts` 防 v0.3.0 `AnimHistory.apply` 同类「非手势分支不写回 live state」bug，验证单处精确 diff、canon 幂等、未知字段保留。
- **真实占位符**：新建空白文档与新建页给「单击此处添加标题」+「单击此处添加副标题」两个真实 `.ppjs` 文本元素（`src/model.ts` `placeholderElements`，4K 2160 基准线性缩放，符合 4K 字号 floor）；双击就地编辑前清空提示文本并写入 `.ppjs`，通过 SlideKit 公共 `addSlide` / `addElement` 创建，不重建编辑器、不改 schema。
- **路径 B 可选中性验证**：table/chart/media/svg 注入宿主可被选中并有 9 个控制点，右侧属性面板显示扩展字段，拖移/缩放写回原始 `.ppjs` 元素；双向往返结构 diff = 0、未知字段不丢、`validateDocument` 收货（`tests/path-b-direct.test.ts`）。

### Invariants

- 测试 `153/153`（139 基线 + 14 新增）、`cargo test 4/4`、`tsc` 干净、`npm run build`、带签名 `tauri build`（产物仍在 `C:/spower-target`）、`bench` 四项（`pixelCompared=true`）、`theme-contrast failures:0`、`LAYOUT_EVIDENCE_OK`、`SHELL/UPDATE/ANIM/WYSIWYG` 留证均通过。
- 远端默认分支仍指 `refs/heads/v0.2.0`、`TAURI_SIGNING_PRIVATE_KEY` Secret 未确认；tag `v0.5.5` 仅本地、未推远端、CI 未触发、release 未启动。

## [0.5.0] - 2027-01-01

Tauri 2 薄壳 + 软件本体更新入口（桌面通道）。**无 `.ppjs` schema 变更、主题偏好不进 `.ppjs`、exportBehavior 本轮不兑现（v0.6.0 按 native → approximated → json-only 顺序）、Skill 文档包仍压到 v0.9.0。**

### Added

- **双目标构建**：`src-tauri/`（Tauri 2.13.1）+ 窄 port `/src/shell/`；TS 内核（model/validate/canon/diff/anim/adapter/export/app 主界面）**零 Tauri import**，Tauri API 只在 `desktopPort.ts` 动态 import，纯 Web dev server / build 与桌面壳共用同一份 `dist`。
- **安装器与便携版**：`installMode: passive`、`bundle.createUpdaterArtifacts: true`、`.ppjs` 文件关联、CSP `connect-src` 含 GitHub release 资产域名；Cargo feature `portable` 不注册 updater 插件并使用独立 capability，前端显示 Releases 链接，不假装可自动更新。
- **文件生命周期与字体**：单实例双击 `take_startup_file`（坏文件回首页提示）、三段保存链（前端校验 → 渲染/编译校验 → 临时文件原子替换 `MoveFileExW` + 写后读回比对，原地覆写优先、降级另存）、草稿 / 最近文件 / 版本快照 / 关闭三选一；真实系统字体枚举（sfnt `name` 表）+ 显式内嵌到 `.ppjs` `assets`（data URI，法律与体积由用户确认）+ 不存在字体回退写回；离线硬阻断更新。
- **软件本体更新入口**：`idle → checking → up-to-date / available → downloading → ready-to-restart → error` 六态；标题栏版本号旁徽标，挂载检查 + 6 小时轮询；`check() → downloadAndInstall() → relaunch()`，进度仅累加 `event.data.chunkLength`，Update 对象存 port 实例避免 stale closure；首版 404 友好提示、错误可重试、默认按需检查可关；裸 GET 静态 `latest.json`，不带任何标识符、绝不上传文档或用户信息；版本只升不降（回滚 = 发更高版本把代码退回去）。
- **CI 发布流水线**：`.github/workflows/release.yml` tag `v*` 触发，`tauri-action@v0` + `TAURI_SIGNING_PRIVATE_KEY` Secret，规范化 `spower-setup.exe` / `spower.msi` 及 `.sig`，`jq -n` 生成 `latest.json` 并 `gh release upload`；公钥在 `tauri.conf.json`，私钥永不进仓库。

### Changed / Invariants

- 批准范围内的 Tauri 依赖：`@tauri-apps/cli`、`@tauri-apps/api`、`plugin-updater`、`plugin-process`、`plugin-dialog`、`plugin-fs` 及对应 Rust 插件；未引入无关依赖。
- 测试不回退：`npm test 139/139`、`cargo test 4/4`、`node scripts/bench.mjs` 四项、`node scripts/theme-contrast.mjs` 全 PASS、v0.3.0 动画留证重跑通过；C1 双源一致性、canon 字节级一致、`spctl diff v1 v2` 单处、settled frame / 导出零播放 / 主题零依赖不回退。
- 远端默认分支仍指 `refs/heads/v0.2.0` → 发布链路验证本地标 unsupported，push 继续用显式 ref。

## [0.4.0] - 2027-01-01

### Added（JSON 差异化动画层 · 全部附加式，version 1 不变）

- **嵌套组**：`parallel` / `sequence` 组节点可任意层嵌套（≤8 层），组带稳定节点 id（`grp-N`）、可选组级 `trigger` 与 `delayMs`（组级触发为 json-only——PowerPoint 无组级触发）。调度语义：parallel 组完成时刻 = 子项最大值，sequence 组 = 子项依次接续；显式组触发 `withPrevious` 同前兄弟同起、`afterPrevious` 在前兄弟完成瞬间起。
- **motionTokens**：deck 级参数绑定（`fast` / `normal` / `slow` / `stagger` + 自定义键），时长/延迟字段可引用 `"motion.fast"`；**展开在 kernel，不复制进每个 action**——一处改全 deck 生效。窗格新增 tokens 编辑区。
- **条件分支**：纯数据 `when` 条件表达式（eq/ne/gt/gte/lt/lte/exists/random/all/any/not，闭联合取，禁止函数与可执行代码），deck 级 `motionFacts` + `motionSeed`；`random` 分支 mulberry32+FNV 按**节点路径**散列，与求值顺序无关，同 doc 同 seed 必同结果（motionary 纪律）。`when=false` 的 step 在点击分组前整步跳过，不消耗点击。
- **跨页 morph**：`slide.transition = "morph"`，kernel 由**稳定元素 id** 在上一页与当前页间自动推导配对（Bento morphKey 思路，零手填 id）；新元素淡入、孤立元素淡出。
- **动画配方**：`src/anim/recipes/` 纯数据配方库（逐条错峰浮入 / 标题先行·内容跟进 / 聚焦脉冲），kernel 按 motionTokens 定价展开为**具体**合法序列（不存引用，C1 双源一致性平凡保持）。
- **任意 seek(t)**：引擎公共 API（src/anim/schedule.ts 纯调度 + src/anim/frameAt.ts 纯帧求值）——同一 t 两次求帧逐字节一致，t≥组跨度时与 settled frame 完全对齐。
- 动画窗格：递归行模型（深度缩进、组行聚合时长条）、组合/解组（一个 undo 步）、组时长条按比例缩放子树、配方选择器；lint 扩嵌套组（深度上限 8、组 id 唯一、单元素动画数硬上限 32）。

### Changed

- bench4 升级：真实 `engine.seek(0, 250)` 两次 + 真实 Edge 浏览器像素级比对（`.sk-world` 截图 PNG 字节比对 + t+200 sanity），`pixelCompared: true`。
- 修复 v0.3.0 潜伏 bug：`AnimHistory.apply` 非手势路径从不写回 live state（手势 begin/commit 路径正常，故此前拖拽测试未暴露）。

### Invariants

- **无新依赖**；主题不进 `.ppjs`；Skill 文档包仍压到 v0.9.0；PPTX-safe 效果词表与 no-downgrade 未被绕过；未知字段 / effect 可选语义双重往返不丢；spctl diff v1 v2 仍只有一处。

## [0.3.6] - 2027-01-01

UI 主题轮，**无 schema 变更、无新依赖，主题偏好不进 .ppjs**（只存 localStorage `spower.theme.v1`）。

### Added
- 二维主题结构 `src/theme/`：`tokens.css`（语义 token，浅深同名不同值）+ `palette.ts`（官方 Office 12 色 → 主橙 #ED7D31 / 亮阶 #FFC000；OKLCH 13 步 accent 色阶 12 不透明 + alpha 实心步 + a1..a12 alpha 变体 + 自动配对灰阶；暗色可读文字自动抬到 4.5:1）+ `glass.css`（材质配方：blur 22px / saturate 170% / radius 24px / 顶部亮底部暗渐变 rim / inset 顶部高光；最多两层玻璃，第三层退回实色；不动画 blur）+ `themeStore.ts`（皮肤 × 模式设置、localStorage 持久化、30s 定时器 + 跨午夜时间分支、matchMedia 实时跟随、切模式单帧禁过渡、低配/省电检测）
- 两皮肤 × 四模式 8 组合：PowerPoint 橙（默认）/ 液态玻璃 × 浅色 / 深色 / 跟随系统 / 跟随时间（默认 20:00–07:00 深色，默认组合 = 橙 + 跟随时间）
- 设置面板（`ThemePanel.tsx`）：皮肤单选、模式四选、深色起止时间、`实色面板` 无障碍开关、当前状态；改动即保存即生效、无保存按钮；入口在顶栏版本号 v0.3.6 旁（`◐ 外观`），Esc / 点外部关闭
- 首帧防闪：`index.html` `<head>` 内联 ES5 脚本（只算 `data-sp-skin/mode/solid` 落 `<html>`，无监听无请求；无存储记录按浅色）+ `meta color-scheme light dark` + 预绘制关键背景色
- 无障碍与省 CPU：对比度 4.5:1 验收脚本 `scripts/theme-contrast.mjs`（玻璃最亮 / 最繁忙背景两处 + 实色回退 + on-accent，`docs/reports/theme-contrast.json` 全 PASS；浅色玻璃着色密度 0.62→0.78 修复 accent-text 4.41→4.59，不提文字不透明度）；`prefers-reduced-transparency` / `forced-colors` / 低配省电 / 实色开关 → 同色调实色回退
- 桥接层：SlideKit 硬编码色（`--sk-*` 与字面色）在 `app.css` 末尾映射到 `--sp-*`（试验证后置于 vendor CSS 之后加载）；宿主组件（App / Inspector / AnimationPane）硬编码颜色改为语义变量
- 测试 `tests/theme.test.ts`（31 项：模式解析跨午夜、8 组合持久化、系统媒体实时响应、时钟 30s、存储不可用降级、head 脚本文本 + vm 沙箱五场景、palette 13 步/对比度/与 tokens.css 逐值对拍、玻璃守护规则、导出隔离）
- 一次性浏览器留证 `scripts/theme-evidence.ts`：浅/深 × 橙/玻璃 4 张截图 + `tests/out/ui/evidence-theme.json`（head 首帧、8 组合、重载保持、玻璃计算样式与层级、回退、时钟跨午夜、引擎 DOM 不重建）

### Changed
- README 当前边界更新至 v0.3.6；已知 warning 复核（远端默认分支仍指向 `refs/heads/v0.2.0`）
- `src/app/main.tsx` 主题 CSS 在 `@local/slidekit/style.css` 之后加载（保证桥接层同级覆盖生效）
- 顶栏 `z-index: 40`，设置弹窗始终盖过画布内 `.sk-tools`

## [0.3.5] - 2027-01-01

文档 + 基准轮，**无功能变更、无 schema 变更、无新依赖**。

### Added
- `docs/COVERAGE.md` 覆盖率台账四区（机器可读 Markdown 表）：区 1 功能覆盖 66 项（Univer Slides 官方对照表逐项，基本 41 / 高级 19 / 不做 6，逐项双列：编辑器验证 + PPTX 往返状态）、区 2 保真探针 99 条（Casual Slides FIDELITY_TRACKER.md 当前 main 全量编号，carried 36 / approximated 9 / dropped 54）、区 3 已知偏差与口径（v0.3.0 六条偏差 + 双源核查项 C1）、区 4 特色六场景验收（A1–A3 / B1–B3）
- 覆盖率现状快照（v0.3.5 逐项数出）：基本 11/41（26.8%）、高级 2/19（10.5%）、不做 6；差距清单按 v0.7.0 基本冲刺 / v0.8.0 高级冲刺分组
- `scripts/bench.mjs` 四项基准（纯 Node 入口、零新依赖、`node scripts/bench.mjs` 可跑）：打开/解析（100 页 500 元素合成 deck）、改一处并保存、导出 PDF（settled frame）、同一 t 求帧确定性；产物 `docs/reports/bench.json`
- README「两个特色的一句话」（A/B 通俗版 + 对外话术 + 原文吐槽对照表）与「性能（结构性开销）」说明

### Changed
- README 已知 warning 复核：远端默认分支仍指向 `refs/heads/v0.2.0`（本环境无法修改），push 继续用显式 ref 消歧
- 提示词归档 `docs/prompts/v0.3.5.md`

## [0.3.0] - 2026-12-31

### Added
- 动画内核 `src/anim/`（分层照 tldraw Present，MIT）：`engine.ts` 纯 TS 状态机（next/previous/goToGroup/rewind/resetSlide/previewStep/pause/resume/endPresentation）、`actionRunner.ts`（RunContext + runAction/applyActionInstant 双分支、起始值运行时捕获、onUpdate(1) 精确终态）、`tween.ts`/`easings.ts`（可注入时钟、skip/cancel handle、cubic-bezier）、`port.ts`/`slidekitPort.ts`（窄 port，视觉层覆盖写入，结构性绕过 undo 历史）
- PPTX-safe effect 词表（12 个：appear/fade/flyIn/wipe/zoomIn/floatIn/pulse/spin/disappear/fadeOut/flyOut/motionPath），`exportBehavior` 标注 + no-downgrade 校验（未知 effect/easing/direction 一律拒绝）
- 三种触发语义对齐 PowerPoint：onClick 点击边界、withPrevious 同时起、afterPrevious 前步完成即起（点击组分区）
- 动画窗格 `AnimationPane.tsx`：效果列表（分类色/触发标识/时间条）、添加动画、计时区（开始/持续时间/延迟/easing）、向前向后移动/删除、拖拽时间条调 delay/duration（一次拖拽一个 undo 步）、播放自单步预览、逐页显式加/不加、语义预设（sequential-fade/title-then-content/none）、页级 transition 编辑
- 独立撤销栈 `animStore.ts`（AnimHistory，动画计时编辑不与画布 undo 混）；演示控制器 `presentController.ts`（document 捕获级接管键盘/指针、官方按钮换页、首帧同步注入表面）
- `spctl validate` 动画校验与 lint：effect↔type 族一致性、direction/path/paragraph 合法性、easing 白名单、单元素动画数 warning；写时级联清理（删元素连带动其动画，含空 step 回收与 order 重排）
- 比例换算回归：dx/dy 线性缩放、durationMs/easing 不缩放、motionPath 点列无量纲不缩放
- fixtures：anim-basic（三触发）/anim-no-anim（显式空 steps）/bad-orphan/bad-unknown-effect/bad-negative-duration
- 一次性浏览器留证：evidence-anim（加载 → 单步预览 → 调时长 → 保存重开 → 演示推进，截图 + 结构化断言）

### Changed
- `paragraph` 字段类型由 string 修正为 integer（v0.1.0 冻结口径与 v0.3.0 提示词冲突，按提示词为准；无存量数据，附加式兼容不破坏）
- v0.2.0 fixtures（table-chart/v1/v2）中 fadeOut 动作的 effect 由 "fade" 修正为 "fadeOut"（词表族一致性校验上线后暴露的 fixture 数据错误）
- README 更新至 v0.3.0 口径；v0.2.0 遗留七项关账（push 收口、README、evidence 归属、tag/分支同名清理、present 首帧决策、charts-lite 边界）

## [0.1.0] - 2026-12-31

### Added
- `.ppjs` 明文 JSON 格式 v1：`format: "spower/slides"`、格式不变量、三档比例与 4K（2160 基准）规格（`docs/format.md`）
- `schema.json`（JSON Schema 2020-12，discriminated union）与 `src/model.ts` 类型、starter deck、工厂与确定性 id
- `spctl` 校验 CLI：`validate`（带路径问题列表）/ `canon`（canonical 序列化，lossless round trip）/ `diff`（结构化差异）
- SlideKit 适配层与最小宿主 UI：新建空白 / 打开 `.ppjs` / 保存 `.ppjs` / 重开
- 三档比例（16:9 / 4:3 / custom）与 4K 量级 warning 校验
- roundtrip 测试与 fixtures（minimal / v1 / v2 / bad-*）
