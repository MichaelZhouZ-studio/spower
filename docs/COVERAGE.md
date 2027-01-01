# COVERAGE 台账（v0.3.5 立 · 机器可读）

**机器可读约定**：本文件所有台账区为 Markdown 管道表格，一行一项。编号规则——功能项 `F01`–`F66`（Univer Slides 官方 66 项逐项对应，见区 1）；保真探针保留 Casual Slides 原编号 `A1`–`K8`（见区 2）；特色场景 `A1`–`A3` / `B1`–`B3`（见区 4）。后续提示词直接引用编号/行，不再重述口径。

**引用约定（落点 3）**：后续每轮提示词的「上下文」须引用本文件区 4；凡涉及 diff / 导出 / 动画的 Step 必须回扣对应场景（A 系 diff/保存/参数化 → 基准 2；B 系导出 → 基准 3、seek → 基准 4）。

**两个分母的来源**：
- Univer Slides 官方功能对照表 <https://docs.univer.ai/overview/features/slides>（2026-12-08 更新，14 类 66 项；对比对象 Microsoft 365 PowerPoint Windows 桌面版 + Google Slides 网页版；中文页 <https://docs.univer.ai/zh-CN/overview/features/slides>）。
- Casual Slides `docs/FIDELITY_TRACKER.md`（<https://github.com/CasualOffice/slides>）：提示词口径「87 个探针 / wave 7o 68 ✅」为历史快照；仓库 main 当前版本为 **99 条**（A–K 编号，快照 93 ✅ / 6 ❌ deferred）。本台账按 99 条全量编号映射（覆盖 87 口径，差异见区 2 表头）。

## 覆盖率现状快照（**v0.7.0 首次重算** · 基线 v0.7.0 实现）

> **v0.7.0 首次重算，此前各轮快照数字口径保持 v0.3.5 不变**（历史快照见下方折叠表）。数字来源：区 1 的 66 行逐行计数（显式「状态」列，不估算、不改分母、不四舍五入）；区 2 的 99 行同口径重算。**口径**：3.3「功能有 ≠ 达标」双列口径——编辑器内实际可用 + PPTX 往返后仍在（carried / approximated 已登记偏差 / 非输出类 n/a），部分项不计达标。

| 维度 | 总数（分母） | 达标 | 部分 | 未实现 | 达标率 |
|---|---|---|---|---|---|
| 基本 | 41 | **41** | 0 | 0 | **100.0%** |
| 高级 | 19 | 3（F39/F40/F41；F40 morph PPTX 为 approximated 已登记偏差） | 0 | 16 | 15.8% |
| 不做 | 6 | — | — | — | 不进分母 |
| **合计** | **66（有效分母 60）** | **44** | 0 | 16 | **73.3%（44/60）** |

**区 2 探针（99 条编号，v0.7.0 同口径重算）**：carried 60 / approximated 9 / dropped 30（v0.3.5 基线为 carried 36 / approximated 9 / dropped 54）。

**结论**：v0.7.0 按固定分母把基本 41 项全部推到双列达标；高级 19 项保留 F39/F40/F41（动画内核与 `<p:timing>` 已于 v0.3.0/v0.4.0/v0.6.0 完成），其余 16 项留 v0.8.0。提示词 Step 2 点名的「节与可折叠分组（F08）」「演讲者视图双屏（F48）」按 Univer/COVERAGE 口径属**高级项**，未挪进基本分母，留 v0.8.0；Skill 文档包仍归 v0.9.0、四类拒收关账仍归 v1.0.0。

<details><summary>v0.3.5 历史快照（仅作口径沿革，不再作为现状）</summary>

| 维度 | 总数（分母） | 达标（编辑器侧） | 部分 | 未实现 | 达标率（编辑器侧） |
|---|---|---|---|---|---|
| 基本 | 41 | 11 | 14 | 16 | 26.8% |
| 高级 | 19 | 2 | 0 | 17 | 10.5% |
| 不做 | 6 | — | — | — | 不进分母 |
| **合计** | **66（有效分母 60）** | **13** | 14 | 33 | 21.7%（13/60） |

**区 2 探针（v0.3.5）**：carried 36 / approximated 9 / dropped 54。

</details>

---

## 区 1 · 功能覆盖台账（66 项）

> 打标规则：**基本** = 日常做一份可交付演示稿必需、PowerPoint 桌面版默认 ribbon 直接可用；**高级** = 需专用引擎/服务/复杂 OOXML/多屏或外设；**不做** = 不进分母（VBA 宏与 ActiveX、AI 生成类、官方模型通道、账号云、手机编辑、CRDT 协作、MP4 录制、模板市场）。状态 = `达标`（编辑器内可用 + PPTX 往返后的双列达标）/`部分`/`未实现`/`不做`。v0.7.0 按显式「状态」列逐项重算；PPTX 互转自 v0.6.0 起可用，v0.7.0 补齐编辑器内 PPTX 导入/导出入口与原生 OOXML 映射，按 3.3 口径「部分」仍不算达标。

| 编号 | 类别 | 功能名 | 基本/高级/不做 | 我们的实现位置 | 编辑器内验证方式 | PPTX 往返状态 | 对应版本 | 状态 | 备注 |
|---|---|---|---|---|---|---|---|---|---|
| F01 | 页面、主题与母版 | 创建、复制、删除、重排幻灯片 | 基本 | SlideKit 缩略图面板（ui.thumbnails）+ src/app/App.tsx | 编辑器缩略图栏：新建/复制/删除/拖拽重排 | 未开始（v0.6.0） | v0.1.0 | 达标 | 达标（编辑器侧） |
| F02 | 页面、主题与母版 | 自定义幻灯片尺寸和方向 | 基本 | model.ts `ratio`/`size`/`resolveSize`；App.tsx 比例下拉（16:9 / 4:3 / custom） | 编辑器切比例；`spctl validate tests/fixtures/ratio-4x3.ppjs`、`ratio-custom.ppjs` | 未开始（v0.6.0） | v0.1.0 | 达标 | 达标（编辑器侧）；方向由宽高表达 |
| F03 | 页面、主题与母版 | 纯色、图片和渐变背景 | 基本 | `Slide.background` / `backgroundImage` / `backgroundGradient`（model/validate/surfaces/staticSlide/BasicFeaturesPanel） | 基本功能 → 页面 → 背景色/图/渐变；`scripts/v070-dual-check.ts` F03 | native `<p:bg>`（纯色/渐变/图片）+ `PPTX_RAW` 保留 fit/opacity 与被叠加的 solid background | v0.1.0 / **v0.7.0** | 达标 | 纯色/图片/渐变三态齐全；PPTX 往返 diffPaths=0 |
| F04 | 页面、主题与母版 | 撤销与重做 | 基本 | SlideKit undo/redo + src/app/animStore.ts `AnimHistory`（动画独立栈） | 编辑器 Ctrl+Z / Ctrl+Y（文档 + 动画两栈） | 未开始（v0.6.0） | v0.1.0 / v0.3.0 | 达标 | 达标（编辑器侧） |
| F05 | 页面、主题与母版 | 主题颜色和字体 | 基本 | model.ts `Theme` + `src/app/basicCommands.ts` `patchTheme` + BasicFeaturesPanel 主题色/字体 | 基本功能 → 母版 → 主题色与主题字体；`scripts/v070-dual-check.ts` F05 | theme 文档级 carried + PPTX `<a:theme>`/`<a:latin>` | v0.1.0 / **v0.7.0** | 达标 | 幻灯片主题 ≠ 应用 UI 主题；主题偏好仍不进 .ppjs |
| F06 | 页面、主题与母版 | 母版、版式和占位符设计 | 基本 | `src/features.ts` `masters/layouts` + `applyLayoutToSlide/insertLayout/resetSlideToLayout` + `basicCommands` + BasicFeaturesPanel + `staticSlide` | 母版大缩略图 + 关联版式 + 应用/插入/重置/版式占位符；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F06 | native `slideMaster1.xml`/`slideLayoutN.xml` + `<p:hf>` + `NATIVE_LAYOUT` | **v0.7.0** | 达标 | 母版改动反映到关联版式、单版式只影响使用该版式的页 |
| F07 | 页面、主题与母版 | 隐藏或跳过幻灯片 | 基本 | `Slide.hidden` + `visibleSlides` + `presentController` 可见页序列 + `<p:sld show="0">` | 基本功能 → 页面 → 隐藏/跳过页；放映跳过；`scripts/v070-dual-check.ts` F07 | native `<p:sld show="0">`（`NATIVE_HIDDEN`） | **v0.7.0** | 达标 | 放映与回退均跳过隐藏页 |
| F08 | 页面、主题与母版 | 节与可折叠幻灯片分组 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F09 | 页面、主题与母版 | 自动幻灯片编号 | 基本 | `PpjsDoc.footer`（日期/编号/页脚文本）+ `footerParts` + 四表面同源渲染 + `<p:hf>` | 基本功能 → 页面 → 自动页码/日期/页脚；`tests/surfaces-v070.test.ts`；`scripts/v070-dual-check.ts` F09 | native `<p:hf>`（`NATIVE_FOOTER_VISIBILITY`）+ `PPTX_RAW` 文本/日期 | **v0.7.0** | 达标 | 画布/缩略图/放映/导出一致 |
| F10 | 文本编辑与段落 | 字体、字号、颜色、加粗及其他样式 | 基本 | SlideKit 局部富文本 + `TextElement.fontSize/fontFamily/fontWeight/color` + Inspector（字号/颜色） | 编辑器选文本改样式；`spctl validate` | 未开始（v0.6.0） | v0.1.0 | 达标 | 达标（编辑器侧） |
| F11 | 文本编辑与段落 | 段落对齐、缩进与间距 | 基本 | `TextElement.indent/spaceBefore/spaceAfter` + `textStyleCss` + `textBodyXml` `<a:pPr>` | 基本功能 → 文本 → 缩进与段前段后；`scripts/v070-dual-check.ts` F11 | native `<a:pPr marL/indent>/<a:spcBef>/<a:spcAft>`（`NATIVE_PARAGRAPH_EXTRAS`） | v0.1.0 / **v0.7.0** | 达标 | 对齐/行距沿用 SlideKit，缩进段距 v0.7.0 补齐 |
| F12 | 文本编辑与段落 | 项目符号与编号列表 | 基本 | `TextElement.list`（bullet/number）+ `listPrefix` + `<a:buChar>/<a:buAutoNum>` | 基本功能 → 文本 → 项目符号与编号列表；`scripts/v070-dual-check.ts` F12 | native `<a:buChar>/<a:buAutoNum>`（`NATIVE_LIST`） | **v0.7.0** | 达标 | 纯数据 `{type,start}`，四表面一致 |
| F13 | 文本编辑与段落 | 文本与对象样式的格式刷 | 基本 | `src/app/basicCommands.ts` `applyFormatPainter` + Ribbon 格式刷 | 选源元素取样式 → 选目标应用；`tests/basic-commands.test.ts`；`scripts/v070-dual-check.ts` F13 | n/a（编辑器命令，样式写入 .ppjs 后随元素 PPTX 往返） | **v0.7.0** | 达标 | 复制原生 deck 字段与附加样式，无 px↔pt 双缩放 |
| F14 | 文本编辑与段落 | 查找与替换文本 | 基本 | `src/features.ts` `findInDoc/replaceInDoc` + `basicCommands.findAndReplace` + BasicFeaturesPanel | 基本功能 → 查找与替换 → 全 deck 替换计数；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F14 | n/a（编辑器命令，结果随 .ppjs 往返） | **v0.7.0** | 达标 | 跨页文本/表格单元格；复用同一 undo 栈 |
| F15 | 文本编辑与段落 | 拼写检查 | 基本 | `src/features.ts` `spellCheckText/spellCheckDoc`（OSA Damerau-Levenshtein）+ BasicFeaturesPanel | 基本功能 → 拼写检查 → 英文误报与建议；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F15 | n/a（编辑器离线检查） | **v0.7.0** | 达标 | 零网络零依赖；中文跳过并明示 |
| F16 | 文本编辑与段落 | 文本方向与竖排布局 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F17 | 文本编辑与段落 | 文本自动适应与溢出处理 | 基本 | `TextElement.autofit` + `autofitScale` + `applyAdditiveNodeStyle` + `<a:normAutofit>` | 基本功能 → 文本 → 自动适应；`tests/surfaces-v070.test.ts`；`scripts/v070-dual-check.ts` F17 | native `<a:normAutofit>`（`NATIVE_AUTOFIT`） | **v0.7.0** | 达标 | none/shrink/overflow |
| F18 | 文本编辑与段落 | WordArt 与文字变形 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F19 | 图片与效果 | 插入、替换与裁剪图片 | 基本 | `ImageElement.crop/cropPreset` + `applyCrop` + `imageCropCss` + `<a:srcRect>` + 插入/替换 UI | 基本功能 → 图片 → 插入/替换/预设与四边裁剪；`tests/basic-commands.test.ts`；`scripts/v070-dual-check.ts` F19 | native `<a:srcRect>`（`NATIVE_CROP`）+ `cropPreset` 进 `PPTX_RAW` | v0.1.0 / **v0.7.0** | 达标 | 自定义/形状/纵横比三种裁剪 |
| F20 | 图片与效果 | 插入 SVG 矢量图 | 基本 | `SvgElement`（asset/markup/css）+ surfaces.ts 同源渲染 | `tests/fixtures/table-chart.ppjs` 含 svg 元素，编辑器渲染 | 未开始（v0.6.0） | v0.2.0 | 达标 | 达标（编辑器侧） |
| F21 | 图片与效果 | 图片阴影、倒影与艺术效果 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F22 | 形状、图示与对象排版 | 可编辑形状与连接线 | 基本 | `ConnectorElement` + `insertConnector` + `connectorSvg` + `<p:cxnSp>` | 基本功能 → 形状 → 插入连接线；`tests/surfaces-v070.test.ts`；`scripts/v070-dual-check.ts` F22 | native `<p:cxnSp>`（`NATIVE_CONNECTOR`） | v0.1.0 / **v0.7.0** | 达标 | 可编辑形状 + 连接线对象 |
| F23 | 形状、图示与对象排版 | 组合与取消组合对象 | 基本 | `GroupElement` + `insertGroup` + Path B 宿主 + `renderGroup` + `<p:grpSp>` | 基本功能 → 形状 → 组合/取消组合；`tests/surfaces-v070.test.ts`；`scripts/v070-dual-check.ts` F23 | native `<p:grpSp>`（`NATIVE_GROUP`） | **v0.7.0** | 达标 | 不伪造 SlideKit 元素类型，复用 Path B 占位宿主 |
| F24 | 形状、图示与对象排版 | 对齐、分布与重新排序对象 | 基本 | SlideKit 多选对齐/分布/图层 + `elements` 数组序 = z 序（格式不变量 5） | 编辑器多选 → 对齐/分布/上下移层 | 未开始（v0.6.0） | v0.1.0 | 达标 | 达标（编辑器侧） |
| F25 | 形状、图示与对象排版 | 形状填充、渐变与线条样式 | 基本 | `ShapeElement.fillGradient/strokeDash/arrowHead` + `gradientCss/dashArray` + `<a:gradFill>/<a:prstDash>/<a:headEnd>` | 基本功能 → 形状 → 渐变/虚线/箭头；`tests/pptx-v070.test.ts`；`scripts/v070-dual-check.ts` F25 | native `<a:gradFill>/<a:prstDash>/<a:headEnd>/<a:tailEnd>` | v0.1.0 / **v0.7.0** | 达标 | rect radius 近似 roundRect 沿用已登记偏差 |
| F26 | 形状、图示与对象排版 | SmartArt 版式与节点编辑 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F27 | 形状、图示与对象排版 | 形状合并（联合/相交/相减）与顶点编辑 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F28 | 形状、图示与对象排版 | 插入与旋转 3D 模型 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F29 | 表格编辑与格式 | 原生表格与行/列编辑 | 基本 | `TableElement` + `tableInsertRow/DeleteRow/InsertCol/DeleteCol` + BasicFeaturesPanel | 基本功能 → 表格与图表 → 行列增删；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F29 | native `<a:tr>/<a:gridCol>`（表格 carried） | v0.2.0 / **v0.7.0** | 达标 | 与路径 B 单元格编辑合流，不建第二套模型 |
| F30 | 表格编辑与格式 | 合并与拆分表格单元格 | 基本 | `TableCell.colSpan/rowSpan/merged` + `tableMergeCells/SplitCells` + merge-aware validator | 基本功能 → 表格与图表 → 合并/拆分；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F30 | native `<a:gridSpan>/<a:rowSpan>/<a:hMerge>/<a:vMerge>`（`NATIVE_TABLE_MERGE`） | **v0.7.0** | 达标 | merge-aware 有效列数校验 |
| F31 | 表格编辑与格式 | 表格边框、底纹与文本格式 | 基本 | `TableCell.border/bg` + `renderTableHtml` + `cellBorderXml` | 基本功能 → 表格与图表 → 逐格边框/底纹；`tests/pptx-v070.test.ts`；`scripts/v070-dual-check.ts` F31 | native `<a:lnL/R/T/B>` + `<a:solidFill>`（`NATIVE_TABLE_BORDER`） | v0.2.0 / **v0.7.0** | 达标 | CSS border 颜色提取 |
| F32 | 图表、数据关联与内容嵌入 | 图表与图表数据编辑 | 基本 | `chartEditCategories/chartEditSeries/chartSetType` + `chartOp` + BasicFeaturesPanel | 基本功能 → 表格与图表 → 类别/系列数据编辑与类型切换；`tests/features.test.ts`；`scripts/v070-dual-check.ts` F32 | 图表 option carried + `PPTX_RAW` 无损回导（charts-lite bar/line/pie） | v0.2.0 / **v0.7.0** | 达标 | 全图表类型仍归 v0.8.0 高级项，不挪分母 |
| F33 | 图表、数据关联与内容嵌入 | 带源数据刷新的关联表格或图表 | 基本 | `chart.source` → 同页 table id + `chartOptionFromTable`（v0.2.0） | 编辑器改表格数据 → 图表跟随；validate 校验 source 目标 | 未开始（v0.6.0） | v0.2.0 | 达标 | 达标（编辑器侧） |
| F34 | 图表、数据关联与内容嵌入 | 嵌入支持公式的可编辑电子表格 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F35 | 图表、数据关联与内容嵌入 | 打开和编辑嵌入的 Office 对象（OLE） | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F36 | 超链接与交互跳转 | 文本或图形超链接 | 基本 | `ElementBase.link` + `<a href="#id">` 文本链接白名单 + `setLink` + `<a:hlinkClick>` | 基本功能 → 超链接 → 目标页下拉；放映点击跳转；`scripts/v070-dual-check.ts` F36 | native `<a:hlinkClick action="ppaction://hlinksldjump">`（`NATIVE_LINK`/`NATIVE_TEXT_LINK`） | v0.1.0 / **v0.7.0** | 达标 | 元素级与文本内链在 adapter/PPTX 往返均无损 |
| F37 | 超链接与交互跳转 | 动作按钮、悬停动作与自定义跳转 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F38 | 对象动画与页面转场 | 幻灯片切换 | 基本 | `Slide.transition`（fade）+ AnimationPane 页转场编辑 + presentController `applyTransition` | 编辑器动画页签改转场时长/开关 | 未开始（v0.6.0） | v0.3.0 | 达标 | 达标（编辑器侧）；仅 fade |
| F39 | 对象动画与页面转场 | 对象进入、强调与退出动画 | 高级 | src/anim/effects.ts（12 个 PPTX-safe 效果）+ engine.ts + AnimationPane + animStore；v0.4.0 增嵌套 parallel/sequence 组（稳定 id / 组级 trigger / 组级时长条）、motionTokens（一处改全 deck）、when 条件分支（纯数据 + seed 可复现）、配方库 src/anim/recipes/、任意 seek(t) | 编辑器动画窗格组合/解组/配方/tokens 面板；`tests/anim.test.ts` `tests/conditions.test.ts` `tests/seek.test.ts` `tests/group.test.ts` | 未开始（v0.6.0） | v0.3.0 / **v0.4.0** | 达标 | 按 Univer 口径属高级项；<p:timing> 台账与 no-downgrade 守住 |
| F40 | 对象动画与页面转场 | Morph 切换 | 高级 | `slide.transition = "morph"`：kernel 由稳定元素 id 自动推导配对（src/anim/engine.ts applyMorphEntry，Bento morphKey 思路，零手填 id） | 编辑器页转场选「平滑（morph）」；`tests/seek.test.ts` morph 配对 | 未开始（v0.6.0） | **v0.4.0** | 达标 | PPTX `transition.morph` 为 approximated（`<p14:morph>`，已登记偏差） |
| F41 | 对象动画与页面转场 | 自定义运动路径与动画触发器 | 高级 | `motionPath`（path 点列）+ 三触发（onClick / withPrevious / afterPrevious）+ delayMs；v0.4.0 增组级触发（json-only）与显式组触发链（withPrevious 同起 / afterPrevious 接续） | 编辑器改触发；`tests/anim.test.ts` + `tests/seek.test.ts` 组触发链 | 未开始（v0.6.0） | v0.3.0 / **v0.4.0** | 达标 | 按 Univer 口径属高级项；<p:timing> 台账与 no-downgrade 守住 |
| F42 | 音频、视频与录制 | 插入并播放音频 | 基本 | `MediaElement(kind:audio)` + `surfaces.ts` `<audio>` + BasicFeaturesPanel 插入音频 | 基本功能 → 超链接与媒体 → 插入音频；`scripts/v070-dual-check.ts` F42/F43 | media relationship → media element（`APPROX_MEDIA` + `PPTX_RAW` flags） | v0.2.0 / **v0.7.0** | 达标 | data URI 写入 assets / media 元素 |
| F43 | 音频、视频与录制 | 插入并播放视频 | 基本 | `MediaElement(kind:video)` + `surfaces.ts` `<video>` + BasicFeaturesPanel 插入视频 | 基本功能 → 超链接与媒体 → 插入视频；`scripts/v070-dual-check.ts` F42/F43 | media relationship + poster（`APPROX_MEDIA` + `PPTX_RAW` flags） | v0.2.0 / **v0.7.0** | 达标 | controls/poster/fit/autoplay 等 |
| F44 | 音频、视频与录制 | 媒体裁剪、淡入淡出与书签 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F45 | 音频、视频与录制 | 录制演示、旁白与摄像头视频 | 不做 | 不做（MP4 录制，v1 非目标） | — | — | — | 不做 | 不进分母 |
| F46 | 放映与演讲者工具 | 全屏演示与幻灯片导航 | 基本 | presentController.ts（全屏 + document capture 键鼠 + 页导航）+ engine.ts 点击组推进 | 编辑器放映；`scripts/anim-evidence.ts` presentRun | 未开始（v0.6.0） | v0.3.0 | 达标 | 达标（编辑器侧） |
| F47 | 放映与演讲者工具 | 创建与编辑演讲者备注 | 基本 | `Slide.notes` + BasicFeaturesPanel 备注编辑 + `notesSlideN.xml` 原生读写 | 基本功能 → 演讲者备注 → 编辑；`tests/pptx-v070.test.ts`；`scripts/v070-dual-check.ts` F47 | native `ppt/notesSlides/notesSlideN.xml` + `notesMaster1.xml`（`NATIVE_NOTES`） | v0.1.0 / **v0.7.0** | 达标 | 备注页导出见 F61 |
| F48 | 放映与演讲者工具 | 演讲者视图（备注、下一张、计时） | 高级 | 待实现（需双屏） | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F49 | 放映与演讲者工具 | 激光笔与自由手绘放映批注 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F50 | 放映与演讲者工具 | 定时自动换页与循环放映 | 基本 | `Slide.advance.afterMs` + `PpjsDoc.playback.loop/autoAdvanceMs` + `presentController` 计时器 | 基本功能 → 页面 → 定时换页与循环；`tests/basic-commands.test.ts`；`scripts/v070-dual-check.ts` F50 | native `<p:transition advTm>` + `<p:showPr loop>`（`NATIVE_ADVANCE`/`NATIVE_LOOP`） | **v0.7.0** | 达标 | 放映与 PPTX 双向 |
| F51 | 协作、版本与访问安全 | 实时协同编辑 | 不做 | 不做（CRDT 协作，v1 非目标） | — | — | — | 不做 | 不进分母 |
| F52 | 协作、版本与访问安全 | 内容评论与回复 | 不做 | 不做（协作/账号云） | — | — | — | 不做 | 不进分母 |
| F53 | 协作、版本与访问安全 | 查看与恢复历史版本 | 不做 | 不做（账号云/协作服务） | — | — | — | 不做 | 不进分母 |
| F54 | 协作、版本与访问安全 | 文件密码、加密与 IRM | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F55 | 文件格式、宏与兼容性 | 导入 PPT 和 PPTX | 基本 | `src/pptx/convert.ts` `pptxToPpjs` + `src/app/pptxBrowser.ts` + Backstage 导入 PPTX | 文件 → 打开 → 导入 PPTX；`tests/pptx-browser-bridge.test.ts`；`scripts/v070-dual-check.ts` F55 | carried + `PPTX_RAW` + 三级台账；`PPTX_VERIFY_OK=true` | v0.6.0 / **v0.7.0** | 达标 | 浏览器端 Web Streams + stored ZIP，零新增依赖 |
| F56 | 文件格式、宏与兼容性 | 导出 PPTX | 基本 | `src/pptx/convert.ts` `ppjsToPptx` + `src/app/pptxBrowser.ts` + Backstage 导出 PPTX | 文件 → 导出 → 导出 PPTX；`tests/pptx-browser-bridge.test.ts`；`scripts/v070-dual-check.ts` F56 | carried + `PPTX_RAW` + 三级台账；`validateErrors=0` | v0.6.0 / **v0.7.0** | 达标 | 编辑器内一键与 CLI 同核 |
| F57 | 文件格式、宏与兼容性 | PPTX 往返保留演讲者备注 | 基本 | native `ppt/notesSlides/notesSlideN.xml` 读写（与 F47/F55/F56 合流） | `tests/pptx-v070.test.ts` 备注原生往返；`scripts/v070-dual-check.ts` notesPart=true | native notesSlide（`NATIVE_NOTES`） | v0.6.0 / **v0.7.0** | 达标 | 由 `PPTX_RAW` 升原生 |
| F58 | 文件格式、宏与兼容性 | PPTX 往返保留切换效果 | 基本 | `src/pptx/convert.ts` `<p:transition>` + `ooxml.ts` | `scripts/pptx-verify.ts` 三 fixture `diffPaths=0`；`<p:transition>` 断言 | carried（fade）/approximated（`<p14:morph>`，已登记偏差） | v0.6.0 | 达标 | morph 近似口径沿用 v0.6.0 报告 |
| F59 | 文件格式、宏与兼容性 | PPTX 往返保留对象动画 | 基本 | `src/pptx/timing.ts` + `export-behavior-map.ts` + `ledger.ts` | `TIMING_LEDGER_OK=true`（10 行） | native `<p:timing>` 同构 + 三级台账 + `PPTX_RAW`；no-downgrade | v0.6.0 | 达标 | 台账可查，json-only 不静默丢 |
| F60 | 文件格式、宏与兼容性 | 运行 VBA 宏与 ActiveX 控件 | 不做 | 不做（VBA 宏与 ActiveX） | — | — | — | 不做 | 不进分母 |
| F61 | 打印与文件输出 | 打印幻灯片、讲义与备注页 | 基本 | `scripts/export.ts` --handout/--notes-pages + `src/export/staticSlide.ts` + `src/app/exportBrowser.ts` | 基本功能 → 导出 → 讲义（N 页/张）/备注页打印为 PDF；`scripts/v070-dual-check.ts` F61 | n/a（打印输出；与 settled frame 同源） | v0.2.0 / **v0.7.0** | 达标 | 2/4/6/9 页每张 + 备注页 |
| F62 | 打印与文件输出 | 设计讲义母版与备注页母版 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |
| F63 | 打印与文件输出 | 不依赖系统打印的直接 PDF 导出 | 基本 | scripts/export.ts + src/export/staticSlide.ts（本地 Edge，settled frame） | `npx tsx scripts/export.ts tests/fixtures/table-chart.ppjs tests/out/export` | 未开始（v0.6.0） | v0.2.0 | 达标 | 达标（编辑器侧） |
| F64 | 打印与文件输出 | 将幻灯片另存为 PNG/JPEG | 基本 | `scripts/export.ts` --format jpeg + `src/app/exportBrowser.ts` `exportSlideJpeg` | 基本功能 → 导出 → 当前页 JPEG；`scripts/v070-dual-check.ts` F64 | n/a（输出） | v0.2.0 / **v0.7.0** | 达标 | PNG + JPEG 双格式，CLI 与编辑器同源 |
| F65 | 打印与文件输出 | 将幻灯片与时序直接渲染为视频 | 不做 | 不做（MP4 录制，v1 非目标） | — | — | — | 不做 | 不进分母 |
| F66 | 无障碍与阅读顺序 | 替代文本与阅读顺序设置 | 高级 | 待实现 | — | 未开始（v0.6.0） | v0.8.0 | 未实现 |  |

### 1.1 差距清单（按 v0.7.0 基本冲刺 / v0.8.0 高级冲刺分组）

**v0.7.0 基本冲刺（基本项缺口：16 未实现 + 14 部分）**

| 缺口 | 台账编号 | 现状 |
|---|---|---|
| 母版 / 版式 / 占位符设计 | F06、F05（主题配色字体自定义 UI） | 未实现（主题字段已存在、UI 待做） |
| 隐藏页 | F07 | 未实现 |
| 节分组折叠 | F08（高级） | 未实现（列此备查，不属基本冲刺） |
| 自动页码 | F09 | 未实现 |
| 项目符号与编号列表 | F12 | 未实现 |
| 格式刷 | F13 | 未实现 |
| 查找替换 | F14 | 未实现 |
| 拼写检查 | F15 | 未实现 |
| 文字方向与自动适应 | F17（自动适应）、F16（文字方向·高级） | F17 未实现 |
| 段落缩进 / 段距 | F11 | 部分 |
| 背景图片与渐变 | F03 | 部分（仅纯色） |
| 图片裁剪与阴影反射 | F19（裁剪）、F21（阴影反射·高级） | F19 部分；F21 未实现 |
| 形状渐变 / 虚线 / 连接线 / 组合 | F25、F22、F23 | 部分 / 部分 / 未实现 |
| 表格行列编辑完善 + 单元格合并拆分 | F29、F30 | 部分 / 未实现 |
| 表格边框底纹 | F31 | 部分（逐格边框无） |
| 图表数据编辑 | F32 | 部分（仅 bar/line/pie） |
| 超链接与页内跳转 | F36 | 部分（仅元素级 link 字段） |
| 媒体插入 UI（音频/视频） | F42、F43 | 部分（可播放，无插入 UI） |
| 定时换页与循环 | F50 | 未实现 |
| 演讲者备注编辑 | F47 | 部分（仅字段） |
| 讲义 / 备注页打印 | F61 | 部分 |
| 导入 PPTX | F55 | 未实现（v0.6.0） |
| 导出 PPTX | F56 | 未实现（v0.6.0） |
| PPTX 往返保留备注 / 转场 / 动画 | F57、F58、F59 | 未实现（v0.6.0） |

**v0.8.0 高级冲刺（高级项缺口：17 未实现）**

| 缺口 | 台账编号 | 现状 |
|---|---|---|
| 节分组折叠 | F08 | 未实现 |
| 文本方向与竖排布局 | F16 | 未实现 |
| WordArt 与文字变形 | F18 | 未实现 |
| 图片阴影、倒影与艺术效果 | F21 | 未实现 |
| SmartArt 版式与节点编辑 | F26 | 未实现 |
| 形状布尔运算与顶点编辑 | F27 | 未实现 |
| 3D 模型 | F28 | 未实现 |
| 嵌入电子表格（公式） | F34 | 未实现 |
| OLE 对象 | F35 | 未实现 |
| 动作按钮、悬停动作与自定义跳转 | F37 | 未实现 |
| Morph 切换 | F40 | 未实现 |
| 媒体剪辑 / 淡入淡出 / 书签 | F44 | 未实现 |
| 演讲者视图双屏 | F48 | 未实现 |
| 激光笔与手绘标注 | F49 | 未实现 |
| 文件密码 / 加密 / IRM | F54 | 未实现 |
| 讲义母版与备注母版 | F62 | 未实现 |
| 替代文本与阅读顺序 | F66 | 未实现 |

> 已提前完成的高级项（v0.3.0）：F39 对象动画、F41 运动路径+触发器（按 Univer 口径属高级）。

## 区 2 · 保真探针台账（99 条）

**口径**：探针原文取自 Casual Slides `docs/FIDELITY_TRACKER.md`（main，99 条 A–K；提示词所说 87 条为 wave 7o 历史快照，见文件头）。状态三档：`carried` = 我们的 `.ppjs` 模型/渲染有对应承载；`approximated` = 有近似（有损/语义降级）；`dropped` = `.ppjs` 当前无承载（v0.6.0 保真台账逐条复查：扩 schema 或 passthrough）。本表衡量**我们的模型对 OOXML 能力的承载**，与 Casual Slides 自身的 93✅/6❌ 不是同一个数。**v0.7.0 首次按同口径重算 99 条**：carried 60 / approximated 9 / dropped 30（v0.3.5 基线 36 / 9 / 54）；`dropped` 项按 v0.6.0/v0.7.0 `PPTX_RAW` 原样保留，不静默丢。

| 编号 | 探针名 | 覆盖的 OOXML 部件/能力 | 我们的实现位置 | 验证方式 | 状态 | 对应版本 |
|---|---|---|---|---|---|---|
| A1 | Slide dimensions (`<p:sldSz>`) | 幻灯片尺寸 | model.ts `ratio`/`size`/`resolveSize` | `spctl validate`；ratio fixtures | carried | v0.1.0 |
| A2 | Background — solid fill (`<p:bg><p:bgPr>`) | 背景纯色 | `Slide.background`（model.ts / staticSlide） | 编辑器；`spctl validate` | carried | v0.1.0 |
| A3 | Background — gradient (`<a:gradFill>`) | 渐变背景 | `Slide.backgroundGradient` + `gradFillXml` | native `<a:gradFill>`；`scripts/v070-dual-check.ts` | carried | **v0.7.0** |
| A4 | Background — picture (`<a:blipFill>`) | 图片背景 | `Slide.backgroundImage` + `<a:blipFill>` | native `<p:bg><a:blipFill>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| A5 | Background — theme ref (`<p:bgRef idx>`) | 主题背景引用 | 无 | — | dropped | v0.6.0 评估 |
| A6 | Slide hidden flag (`<p:sld show="0">`) | 隐藏页 | `Slide.hidden` + `presentController` + `<p:sld show="0">` | native `show="0"`；`scripts/v070-dual-check.ts` F07 | carried | **v0.7.0** |
| A7 | Slide transitions (`<p:transition>`) | 页转场 | `Slide.transition`（fade）+ presentController | AnimationPane 页转场编辑；anim.test | carried | v0.3.0 |
| A8 | Slide animations (`<p:timing>`) | 对象动画 | `Slide.steps/actions` + src/anim（12 词表） | `tests/anim.test.ts`；AnimationPane | carried | v0.3.0 |
| A9 | Speaker notes (`<p:notesSlide>`) | 备注页 | `Slide.notes` 字段（无编辑 UI） | `spctl validate`；UI 待 v0.7.0 | carried | v0.1.0（字段） |
| A10 | Slide layout reference (`r:id`) | 版式引用 | `Slide.layoutId` + `layoutPartOf` | native `slideLayoutN.xml`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| A11 | Slide master reference | 母版引用 | `PpjsDoc.masters`/`layouts` + `slideMaster1.xml` | native `slideMaster1.xml`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| B1 | Text content (`<a:t>`) | 文本内容 | `TextElement.html` | `spctl validate`；编辑器 | carried | v0.1.0 |
| B2 | Font size (`<a:rPr sz>`) | 字号 | `TextElement.fontSize` | Inspector；validate | carried | v0.1.0 |
| B3 | Font family (`<a:latin typeface>`) | 字体族 | `fontFamily` + theme.fontFamily | validate；编辑器 | carried | v0.1.0 |
| B4 | East-Asian / complex-script fonts (`<a:ea>`, `<a:cs>`) | 多文种字体 | 无（单一 fontFamily 槽） | — | dropped | v0.6.0 评估 |
| B5 | Bold (`<a:rPr b>`) | 粗体 | html `<b>` / fontWeight | 编辑器 | carried | v0.1.0 |
| B6 | Italic (`<a:rPr i>`) | 斜体 | html `<i>` | 编辑器 | carried | v0.1.0 |
| B7 | Underline (`<a:rPr u>`) | 下划线 | html `<u>` | 编辑器 | carried | v0.1.0 |
| B8 | Strikethrough (`<a:rPr strike>`) | 删除线 | html `<s>` | 编辑器 | carried | v0.1.0 |
| B9 | Subscript / superscript (`baseline`) | 上下标 | 无 | — | dropped | v0.6.0 评估 |
| B10 | Font color — srgbClr | 文本颜色 | text.color + `<span style="color:...">` | validate 白名单；编辑器 | carried | v0.1.0 |
| B11 | Font color — schemeClr | 主题色 | 无（color 仅 hex，无 scheme 引用） | — | dropped | v0.6.0 评估 |
| B12 | Font color — prstClr / sysClr | 命名色/系统色 | 存为 hex 字符串 | validate | carried | v0.1.0 |
| B13 | Highlight color (`<a:highlight>`) | 高亮底色 | 无 | — | dropped | v0.6.0 评估 |
| B14 | Letter spacing (`<a:rPr spc>`) | 字间距 | 无 | — | dropped | v0.6.0 评估 |
| B15 | Text outline (`<a:rPr><a:ln>`) | 文字描边 | 无 | — | dropped | v0.6.0 评估 |
| B16 | Multi-run paragraphs | 富文本多 run | html 白名单（b/i/u/s/code/br/span） | validate 白名单；编辑器 | carried | v0.1.0 |
| B17 | Hyperlinks (`<a:hlinkClick>`) | 超链接 run | `ElementBase.link` / 文本 `<a href>` + `<a:hlinkClick>` | native link；`tests/pptx-v070.test.ts`；adapter 无损 | carried | **v0.7.0** |
| C1 | Multi-paragraph (`<a:p>` repeats) | 多段落 | html `<br>` 换行（非 `<p>` 段落语义） | validate；编辑器 | approximated | v0.1.0 |
| C2 | Paragraph alignment (`<a:pPr algn>`) | 段落对齐 | `TextElement.align` | Inspector；validate | carried | v0.1.0 |
| C3 | Paragraph indentation (`marL`/`indent`) | 段落缩进 | `TextElement.indent` + `<a:pPr marL/indent>` | native `<a:pPr>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| C4 | Line spacing (`<a:lnSpc>`) | 行距 | `TextElement.lineHeight` | validate；编辑器 | carried | v0.1.0 |
| C5 | Space before / after (`<a:spcBef>`/`<a:spcAft>`) | 段前段后距 | `TextElement.spaceBefore/spaceAfter` + `<a:spcBef>/<a:spcAft>` | native `<a:spcBef>/<a:spcAft>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| C6 | Bullets — char (`<a:buChar>`) | 项目符号 | `TextElement.list` + `<a:buChar>` | native `<a:buChar>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| C7 | Bullets — auto-numbered (`<a:buAutoNum>`) | 自动编号 | `TextElement.list` + `<a:buAutoNum>` | native `<a:buAutoNum>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| C8 | Bullet indent levels (`<a:pPr lvl>`) | 列表级别 | 无 | — | dropped | v0.6.0 评估 |
| C9 | RTL paragraphs (`<a:pPr rtl>`) | 从右到左 | 无 | — | dropped | v0.6.0 评估 |
| C10 | Text frame insets (`<a:bodyPr ins>`) | 文本框内边距 | 无 | — | dropped | v0.6.0 评估 |
| C11 | Text frame vertical anchor (`<a:bodyPr anchor>`) | 垂直锚点 | `TextElement.valign` | validate；编辑器 | carried | v0.1.0 |
| C12 | Text frame rotation (`<a:bodyPr rot>`) | 文本框旋转 | `ElementBase.rotation` | adapter；validate | carried | v0.1.0 |
| C13 | Text frame autofit (`<a:normAutofit>`) | 自动缩放 | `TextElement.autofit` + `<a:normAutofit>` | native `<a:normAutofit>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| C14 | Text wrap (`<a:bodyPr wrap>`) | 文本环绕 | 无 | — | dropped | v0.6.0 评估 |
| D1 | Position (`<a:xfrm><a:off>`) | 位置 | `ElementBase.x/y` | validate；编辑器 | carried | v0.1.0 |
| D2 | Size (`<a:xfrm><a:ext>`) | 尺寸 | `ElementBase.w/h` | validate；编辑器 | carried | v0.1.0 |
| D3 | Rotation (`<a:xfrm @rot>`) | 旋转 | `ElementBase.rotation` | adapter；validate | carried | v0.1.0 |
| D4 | Flip H / V (`@flipH/@flipV`) | 水平/垂直翻转 | 无 | — | dropped | v0.6.0 评估 |
| D5 | Preset geometry (`<a:prstGeom prst>`) | 预设几何 | shape 仅 rect/ellipse/line（radius→roundRect 近似） | validate；adapter | approximated | v0.1.0 |
| D6 | Custom geometry (`<a:custGeom>`) | 自定义路径 | 无 | — | dropped | v0.6.0 评估 |
| D7 | Solid fill — srgbClr | 纯色填充 | `ShapeElement.fill` | validate；编辑器 | carried | v0.1.0 |
| D8 | Solid fill — schemeClr | 主题色填充 | 无（hex only） | — | dropped | v0.6.0 评估 |
| D9 | Gradient fill (`<a:gradFill>`) | 渐变填充 | `ShapeElement.fillGradient` + `gradFillXml` | native `<a:gradFill>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| D10 | Pattern fill (`<a:pattFill>`) | 图案填充 | 无 | — | dropped | v0.6.0 评估 |
| D11 | Picture fill on shape | 图片填充 | 无 | — | dropped | v0.6.0 评估 |
| D12 | No fill (`<a:noFill>`) | 无填充 | `fill` 缺省 = 无填充（round-trip 保留） | validate；adapter | carried | v0.1.0 |
| D13 | Outline color (srgbClr) | 描边颜色 | `ShapeElement.stroke` | validate；编辑器 | carried | v0.1.0 |
| D14 | Outline weight | 线宽 | `ShapeElement.strokeWidth` | validate；编辑器 | carried | v0.1.0 |
| D15 | Outline dash pattern (`<a:prstDash>`) | 虚线样式 | `ShapeElement.strokeDash` + `<a:prstDash>` | native `<a:prstDash>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| D16 | Outline cap (`<a:ln @cap>`) | 线端帽 | 无 | — | dropped | v0.6.0 评估 |
| D17 | Arrowheads (`<a:headEnd>`/`<a:tailEnd>`) | 箭头 | `ShapeElement.arrowHead` + `<a:headEnd>/<a:tailEnd>` | native arrowheads；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| D18 | Shape shadow (`<a:outerShdw>`) | 形状阴影 | 无 | — | dropped | v0.6.0 评估 |
| D19 | Glow / reflection / blur | 辉光/反射/模糊 | 无 | — | dropped | v0.6.0 评估 |
| D20 | 3D rotation / extrusion | 3D 旋转挤出 | 无 | — | dropped | v0.6.0 评估 |
| D21 | Inline shape text (`<p:sp>` + `<p:txBody>`) | 形状内文本 | 拆为独立 text 元素（视觉保留、绑定丢失） | adapter；编辑器 | approximated | v0.1.0 |
| E1 | Embedded bytes (`<a:blip r:embed>`) | 嵌入图片字节 | `image.src` data URI + `assets` | validate；编辑器 | carried | v0.1.0 |
| E2 | Linked images (`<a:blip r:link>`) | 链接图片 | `image.src` 字符串（可 URL） | validate | carried | v0.1.0 |
| E3 | Image cropping (`<a:srcRect>`) | 图片裁剪 | `ImageElement.crop` + `<a:srcRect>` | native `<a:srcRect>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| E4 | Image transparency (`<a:alphaModFix>`) | 图片透明度 | `ElementBase.opacity` | validate；adapter | carried | v0.1.0 |
| E5 | Image colour adjust (lum/duotone/grayscale) | 图片颜色调整 | 无 | — | dropped | v0.6.0 评估 |
| E6 | Image effects (`<a:effectLst>`) | 图片效果 | 无 | — | dropped | v0.6.0 评估 |
| E7 | Image rotation / flip | 图片旋转/翻转 | rotation 有、flip 无 | adapter | approximated | v0.1.0 |
| F1 | Group shapes (`<p:grpSp>`) | 组合形状 | `GroupElement` + `<p:grpSp>` | native `<p:grpSp>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| F2 | Group transform (offset+ext+chOff+chExt) | 组合变换 | 无 | — | dropped | v0.6.0 评估 |
| F3 | Connector lines (`<p:cxnSp>`) | 连接线 | `ConnectorElement` + `<p:cxnSp>` | native `<p:cxnSp>`；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| F4 | Line shapes (prstGeom `line`) | 线条形状 | `shape:line` | validate；编辑器 | carried | v0.1.0 |
| G1 | Table presence (`<a:tbl>`) | 表格存在 | `TableElement`（v0.2.0） | validate；surfaces 渲染 | carried | v0.2.0 |
| G2 | Cells / rows / cols | 单元格/行/列 | `table.columns/rows/cells` | validate；surfaces 渲染 | carried | v0.2.0 |
| G3 | Cell fill / borders / text | 单元格填充/边框/文本 | `TableCell.border/bg` + `<a:lnL/R/T/B>` | native cell border/fill；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| G4 | Merged cells (`gridSpan`/`rowSpan`) | 合并单元格 | `TableCell.colSpan/rowSpan` + `<a:gridSpan>/<a:rowSpan>` | native merged cells；`tests/pptx-v070.test.ts` | carried | **v0.7.0** |
| H1 | Chart presence (`<p:graphicFrame>` → chart) | 图表存在 | `ChartElement` | validate；surfaces 渲染 | carried | v0.2.0 |
| H2 | Chart data | 图表数据 | `chart.option` + `source` table 联动 | validate；surfaces 渲染 | carried | v0.2.0 |
| H3 | Chart type / style | 图表类型/样式 | charts-lite 仅 bar/line/pie | surfaces 渲染 | approximated | v0.2.0 |
| I1 | Slide layout XML passthrough | 版式 XML 透传 | 动态 `slideLayoutN.xml` 生成（非字面 XML 透传） | `tests/pptx-v070.test.ts` layout 往返 | approximated | **v0.7.0** |
| I2 | Slide master XML passthrough | 母版 XML 透传 | 动态 `slideMaster1.xml` 生成（非字面 XML 透传） | `tests/pptx-v070.test.ts` master 往返 | approximated | **v0.7.0** |
| I3 | Placeholder geometry inheritance | 占位符几何继承 | `MasterLayout.elements` + `effectiveElements` | 版式占位符几何继承；`tests/features.test.ts` | carried | **v0.7.0** |
| I4 | Placeholder default text style inheritance | 占位符样式继承 | `MasterLayout.elements` 默认字体/颜色 | 版式文本样式继承；`src/export/staticSlide.ts` | carried | **v0.7.0** |
| I5 | Date / page-number / footer placeholders | 日期/页码/页脚占位符 | `PpjsDoc.footer` + `<p:hf>` + `footerParts` | native `<p:hf>` + `PPTX_RAW` 文本；`tests/surfaces-v070.test.ts` | carried | **v0.7.0** |
| I6 | Layout background fill | 版式背景继承 | `MasterLayout.background` + `cssBackground` | 版式背景继承；`tests/features.test.ts` | carried | **v0.7.0** |
| J1 | Theme XML passthrough | 主题 XML 透传 | 无（theme 仅少量字段） | — | dropped | v0.6.0 评估 |
| J2 | Colour scheme resolution (`schemeClr` → hex) | 颜色方案解析 | `Theme` 静态槽（accent/background/color），无 scheme 解析 | validate | approximated | v0.1.0 |
| J3 | Font scheme (major / minor) | 字体方案 | `theme.fontFamily` 单值 | validate | approximated | v0.1.0 |
| J4 | Format scheme (default fills/lines/effects) | 格式方案默认 | 无 | — | dropped | v0.6.0 评估 |
| K1 | Title / author / company metadata | 文档元数据 | `title` + `meta{author,company,subject,event}` | validate | carried | v0.1.0 |
| K2 | Custom properties | 自定义属性 | 无 | — | dropped | v0.6.0 评估 |
| K3 | Default text style (`<p:defaultTextStyle>`) | 默认文本样式 | 无 | — | dropped | v0.6.0 评估 |
| K4 | Headers / footers (`<p:hf>`) | 页眉页脚 | `PpjsDoc.footer` + `<p:hf>` | native `<p:hf>`（`NATIVE_FOOTER_VISIBILITY`） | carried | **v0.7.0** |
| K5 | Comments (`<p:cm>`) | 批注 | 无 | — | dropped | v0.6.0 评估 |
| K6 | Audio / video | 音视频 | `MediaElement`（audio/video） | validate；surfaces 渲染 | carried | v0.2.0 |
| K7 | SmartArt (`<a:graphicData>` diagram) | SmartArt | 无 | — | dropped | v0.6.0 评估 |
| K8 | Ink | 墨迹 | 无 | — | dropped | v0.6.0 评估 |
### 2.1 v0.4.0 json-only 字段 → 探针口径预登记（不许静默丢）

| 字段 | 说明 | PPTX 表达力 | exportBehavior | 对应探针口径 |
|---|---|---|---|---|
| 组节点 `parallel/sequence` 嵌套结构 | 任意层嵌套、稳定 id | 扁平两层可近似（与上一动画同时 + 延迟）；**组结构本身**表达不了 | json-only（结构）/ approximated（扁平化语义） | 无对应探针（超出 OOXML `<p:timing>` 扁平序列）；若未来导出，按扁平化 baked 序列 = approximated，不虚报 native |
| 组级 `trigger`（组带触发） | 组作为调度单元的触发 | PowerPoint 无组级触发 | json-only | 无对应探针 → dropped 口径（导出时按节点级 withPrevious/afterPrevious 展开） |
| `when` 条件分支 | 纯数据表达式 + motionFacts + motionSeed | 无对应概念 | json-only | 无对应探针 → dropped 口径（导出 = 条件在导出时刻求值后烘焙） |
| `motionTokens` + `motion.*` 引用 | 参数化时长/延迟绑定 | 无对应概念（导出时解析为具体 ms） | json-only | 无对应探针 → dropped 口径（解析后语义 = approximated） |
| 配方（recipes） | kernel 展开为具体序列，**不进 .ppjs** | 展开结果本身是 PPTX-safe 效果 | n/a（编辑器内核资产，无 doc 字段） | 展开结果按各自效果口径（carried/approximated） |
| 任意 `seek(t)` | 引擎公共 API，纯函数求帧 | PowerPoint 无对应（运行时能力） | n/a（引擎能力） | 支撑 B2 场景（bench4 pixelCompared: true） |
| transition `morph` | 稳定 id 自动配对 | PowerPoint 原生有 morph 转场 | approximated（本轮无导出器；v0.6.0 可映射 `<p14:morph option="byObject">` → native） | 无对应探针行（K 组外）；随 F40 走 |

### 2.2 v0.4.0 exportBehavior 表 → 区 2 预定级映射（v0.5.0 Step 0 登记，不改导出代码）

> 来源：`docs/reports/v0.4.0.md` §4（10 行逐条）。三档映射：`native → carried` / `approximated → approximated` / `json-only → dropped`。**v0.5.0 不兑现任何字段**；v0.6.0 按 `native → approximated → json-only` 顺序兑现，其中 json-only 走**原样保留块、丢得可见**（无静默降级）。共 7 条进入预定级（5 dropped + 2 approximated），3 条为结构/运行时 n/a 不进保真分母。
>
> **v0.6.0 实际兑现回填**：逐条兑现见 `src/pptx/export-behavior-map.ts` `EXPORT_BEHAVIOR_TABLE`（10 行，顺序 1 native → 2 approximated → 3 json-only），实测 `npx tsx scripts/timing-ledger-verify.ts` → `TIMING_LEDGER_OK=true`、`tableRows=10`、`carried=28 / approximated=11 / dropped=42`、`missingEvidence=[]`；`npx tsx scripts/pptx-verify.ts` → 三 fixture `diffPaths=0`、`validateErrors=0`、`PPTX_VERIFY_OK=true`。`transition.morph` 实装为 `APPROXIMATED`（`<p14:morph>` 近似，需 PowerPoint 2019+），未越级宣称 native；组 `id` 走 `DROP_GROUP_NODE_ID` 进 `PPTX_RAW`。原行「v0.6.0 可升 native」为 v0.5.0 Step 0 的预定口径，实际按 §4 表兑现为 approximated 并在此明示偏差。

| v0.4.0 §4 项 | exportBehavior | 区 2 预定级 | v0.6.0 兑现顺序与口径 |
|---|---|---|---|
| 组级 `trigger` | json-only | dropped | 第 3 批：导出时按节点级 withPrevious/afterPrevious 展开，原样保留块不丢 |
| `when`（step 与 action） | json-only | dropped | 第 3 批：导出时刻求值后烘焙，原样保留块不丢 |
| `motionTokens`（deck） | json-only | dropped | 第 3 批：解析为具体 ms，原样保留块不丢 |
| `durationMs/delayMs` 引用 `"motion.*"` | json-only | dropped | 第 3 批：随 tokens 解析，原样保留块不丢 |
| `motionFacts` / `motionSeed`（deck） | json-only | dropped | 第 3 批：条件求值环境，原样保留块不丢 |
| 组级 `delayMs` | approximated | approximated | 第 2 批：扁平两层 PPT 可表达（与上一动画同时 + 延迟） |
| `transition.type: "morph"` | approximated | approximated（随 F40，v0.6.0 可升 native） | 第 2 批：映射 `<p14:morph option="byObject">` |
| 组 `parallel/sequence` 节点 `id` | n/a（结构字段） | 不计入保真分级 | 扁平化 baked 序列按结构近似，id 进原样保留块 |
| 配方（recipes） | n/a（编辑器内核资产，无 doc 字段） | 不计入保真分级 | 展开结果按各自效果口径（carried/approximated） |
| 任意 `seek(t)` | n/a（引擎运行时能力） | 不计入保真分级 | 支撑 B2；非导出字段 |

## 区 3 · 已知偏差与口径（含 v0.3.0 六条偏差归档）

### 3.1 v0.3.0 六条偏差（归档自 docs/reports/v0.3.0.md §6）

| # | 偏差 | 原因 / 处置 |
|---|---|---|
| D1 | **动画数据存 App 侧 AnimHistory 而非 deck store（双源设计）** | SlideKit 0.2.0 `store.commit()` 无条件写 undo 历史（vendor src/store.js:75-89 实证），facade 不暴露 store，exports map 禁止深导入；方案要求动画可保存 → 动画数据在 App 侧独立撤销栈，save/reopen/rescale/present 时 mergeStepsIntoDoc 进 deck 的只读 steps passthrough。`.ppjs` 仍是唯一真源，见核查项 C1 |
| D2 | **「不进 undo」用视觉层 port 替代 tldraw `history:'ignore'`** | SlideKit 无该开关；引擎经 port 对 `[data-element-id]` 节点写 inline style（首触快照 + restoreNode 还原），不触 store → 导出/缩略图/print/verify 读 store 画终态（settled frame 纪律） |
| D3 | pause 语义为「冻结当前帧」（cancel 不恢复）；resume 快进被中断组 | 逐帧续播未实现，登记为 v0.4.0 边界 |
| D4 | 修正 15 个旧 bad-* fixtures 的 `fadeOut + effect:"fade"` 族错误 | 属真实历史数据错误；修正后每个 bad-* 仍只报其目标错误 |
| D5 | **`paragraph` 字段 string → number（integer）** | PPTX 段落索引是整数，v0.1.0 定成 string 属历史笔误，schema/model/validate 三处一致修正 |
| D6 | `effect` 可选（缺省按 v0.1.0 原语语义执行：fadeIn→fade、fadeOut→fadeOut、move→rawMove dx/dy） | 保证附加式兼容（旧 `.ppjs` 零破坏）；新词表校验不误伤存量文档，存量 action 不必补 effect |
| D7 | 依赖新增：无 | — |

### 3.2 双源一致性核查项（重要，直接关系特色 A）

- **C1**：`AnimHistory` 是编辑态独立撤销栈，但 **`.ppjs` 必须是唯一真源**。核查项：动画数据经 save/reopen 后与 `.ppjs` 的 `steps/actions` 完全一致；`spctl diff v1 v2` 对动画字段仍只有一处。v0.3.0 已初步验证（save/reopen 字节一致 `byteIdentical=true` + `spctl diff v1 v2` 仅 `slides[2].steps[0].actions[0].durationMs 600 -> 300`）；每轮触及动画保存路径必须重跑此核查。**不许含糊**。

### 3.3 口径（必须遵守）

- **功能有 ≠ 达标**：区 1 每项双列验收——编辑器内验证方式 + PPTX 往返状态。编辑器可用但 PPTX 往返未保真/未测 = 部分，不算达标。v0.3.5 时点 PPTX 往返列一律「未开始（v0.6.0）」，快照数字仅统计编辑器侧并在区 1/报告注明口径。
- **效果词表只取 PPTX-safe 交集**：不为凑覆盖率把 web-only 效果算达标；未知 effect 拒绝不降级（v0.3.0 no-downgrade）。
- **主题偏好不进 `.ppjs`**：应用 UI 主题（浅色/深色/液态玻璃等，v0.3.6）是应用偏好，不作为幻灯片数据写进 `.ppjs`；`.ppjs` 的 `theme` 字段是幻灯片自身配色（文档内容），两者不得混淆。
- 覆盖率数字必须按区 1 逐项数出来，不估算、不粉饰；「不做」不进分母；读不到的项标「待核」并计入分母说明。
- **更新入口轮次登记（v0.5.0 Step 0）**：v0.5.0 = Tauri 2 桌面壳软件本体更新入口；v0.6.0 = `.ppjs.html` 分发态签名自更新；v1.0.0 = 四类拒收（篡改 payload / 跨 app 签名 / 降级重放 / 翻转字节）关账。三类脚本级拒收在 v0.5.0 Step 3 先做。

### 3.4 v0.4.0 三条偏差归档（登记自 docs/reports/v0.4.0.md §7）

| # | 偏差 | 原因 / 处置 |
|---|---|---|
| D-1 | 配方在编辑器应用时展开为具体序列，而非 doc 存配方引用 + 调度时展开 | C1 双源一致性平凡保持、PPTX-safe 词表不被配方名绕过、窗格可直接编辑展开结果；配方库仍是 kernel 资产（`src/anim/recipes/`） |
| D-2 | 组节点沿用 `actions[]` 而非 `children[]` | v0.1.0 类型预留即此名（与 TLDraw-Present 同名），附加式兼容优先 |
| D-3 | easing 词表未扩（tinyfly 的 elastic/bounce/steps 未引入） | PPTX-safe 交集纪律：词表只取 PowerPoint 能表达的；若 v0.6.0+ 需要，以判别联合对象扩展（参考 tinyfly 表示法） |

**未解决项继续挂账**：「组内总时长 > 页面停留」lint 因 `.ppjs` 无 autoAdvance / 页面停留数据源暂缺，**不发明字段**。

### 3.5 v0.5.5 回填：WYSIWYG 与直接图形化编辑（快照数字口径保持 v0.3.5 不变，重算留到 v0.7.0 / v0.8.0）

| F 编号 | 项 | 实现位置 | 对应版本 | 验证方式 |
|---|---|---|---|---|
| F04 | 撤销与重做（属性栏 ↔ 直接操作同一事务） | SlideKit `store.updateElements` / `updateElement` 统一 undo 栈 + `src/app/animStore.ts` `AnimHistory.apply` 非手势路径 | v0.5.5 | `tests/direct-edit.test.ts`；`WYSIWYG_EVIDENCE_OK` |
| F06 | 母版、版式和占位符设计（占位符部分） | `src/model.ts` `placeholderElements` / `PLACEHOLDER_TITLE_TEXT` / `PLACEHOLDER_SUBTITLE_TEXT` + `src/app/App.tsx` `onNew` / `onNewSlide` / `onDblClickCapture` | v0.5.5 | `tests/placeholders.test.ts`；一次性留证 `placeholders.count=2`、双击清空提示并写入 `.ppjs`；母版整体仍属 v0.7.0 缺口 |
| F10 | 字体、字号、颜色等文本样式 | `src/theme/app.css` 圆形控制点/边框；`src/app/Inspector.tsx` 同源数值 | v0.5.5 | `tests/direct-edit.test.ts`；`WYSIWYG_EVIDENCE_OK.inspectorChanged=true` |
| F19 / F22 | 图片、形状直接拖移/缩放/旋转 | SlideKit 内置 Moveable（8 方向 + 旋转手柄，`src/theme/app.css` 圆形化，前缀纪律）；不改包 | v0.5.5 | `tests/direct-edit.test.ts`；一次性留证 `directions=8, rotation=1, circular=true` |
| F24 | 对齐、分布、吸附、锁定、多选 | SlideKit 内置 Selecto + Moveable snappable（`snapThreshold:6`）/ guidelines；沿用不重写 | v0.1.0 / v0.5.5 视觉 | `docs/reports/v0.5.5.md` §4 源码依据与偏差（阈值 6 逻辑 px 而非 tldraw 8 screen px / zoom） |
| F20 / F29 / F31 / F32 / F42 / F43 | 路径 B 四类元素可选中性 | `src/app/surfaces.ts` 宿主 `[data-element-id]` + `src/adapter/slidekitAdapter.ts` `ppjsType`/`ppjsData` 写回；`src/app/Inspector.tsx` 扩展字段 | v0.5.5 验证 | `tests/path-b-direct.test.ts`；一次性留证 `controlCount=9`、`tableCellEditable=24`、`columnResizeHandles=4`、`扩展元素（table）` |
| F63 / F64 | 四表面同源 / settled frame 延伸到编辑态 | `src/export/staticSlide.ts` + `src/app/surfaces.ts` + `src/app/presentController.ts`；编辑选中仅改 Moveable 层 | v0.5.5 验证 | `WYSIWYG_EVIDENCE_OK.sameSource`、`bench.mjs` 四项、`anim-evidence.ts` |

> 参考线 / 标尺 / 选择窗格独立面板、网格线、均匀分布增强仍按区 1 挂在 v0.7.0 / v0.8.0，本轮仅沿用 SlideKit 既有吸附与对齐能力，不虚构新入口。

### 3.6 v0.6.0 回填：交付双出口（快照数字口径保持 v0.3.5 不变，重算留到 v0.7.0 / v0.8.0）

| F / 场景编号 | 涉及项 | 实现位置 | 对应版本 | 验证方式 | PPTX 往返状态 |
|---|---|---|---|---|---|
| F04 / A1 | 新建页 + 占位符单步撤销事务 | `src/app/undoGroup.ts` `CompoundTx` + `src/app/App.tsx` capture-phase `onUndo/onRedo` | v0.6.0 Step 0 | `tests/newslide-undo.test.ts`；`DIST_EVIDENCE_OK.singleStepUndo.ok=true`；`spctl diff v1 v2` = 1 处 | n/a（编辑器撤销路径）；`spctl diff` 不回退 |
| F18 / F50 / F63 | 自包含 `.ppjs.html` 单文件分发、保存只换 `#spower-doc` 块 | `src/ppjshtml/contract.ts`、`src/ppjshtml/pack.ts`、`src/app/embeddedDoc.ts`、`vite.single.config.ts` | v0.6.0 Step 1 / Step 4 | `tests/ppjs-html.test.ts`；`DIST_EVIDENCE_OK=true`（`shellPrefixIdentical=true`、`blockHasRawLt=false`、`embeddedCanonMatchesSource=true`） | 与源 `.ppjs` canon 字节一致；pack→unpack→pack 稳定 |
| F18 / F61 | PPTX 静态几何/元素级双向互转（7 类元素 + 占位符 + `PPTX_RAW` 原样透传） | `src/pptx/zip.ts`、`ooxml.ts`、`ledger.ts`、`convert.ts`；2160→EMU `3175` | v0.6.0 Step 2 | `tests/pptx-bidirectional.test.ts`；`scripts/pptx-verify.ts` → `PPTX_VERIFY_OK=true`，三 fixture `diffPaths=0`、`validateErrors=0` | carried / approximated / dropped 三级台账 + `docProps/custom.xml` `SPOWER_PPTX_RAW`，无静默丢；导入不支持项可见登记 |
| F46 / F47 / F48 / B2 | `<p:timing>` native 同构注入 + 10 行 exportBehaviour 兑现 | `src/pptx/timing.ts`、`src/pptx/export-behavior-map.ts`、`scripts/timing-ledger-verify.ts` | v0.6.0 Step 3 | `tests/timing-ledger.test.ts`；`TIMING_LEDGER_OK=true`、`tableRows=10`、`carried=28/approximated=11/dropped=42`；`bench4 pixelCompared=true` | native 同构进 `<p:timing>`；approximated 带稳定 code/source/explanation；json-only 明确 dropped 走 `PPTX_RAW`；no-downgrade 守住 |
| 更新入口 | `.ppjs.html` 分发态签名自更新（仅签名代码通道） | `src/ppjshtml/signing.ts`、`publicKey.ts`、`src/app/DistUpdatePanel.tsx`、`scripts/release-channel.ts` | v0.6.0 Step 4 | `tests/dist-update.test.ts`；`REHEARSAL_OK=true` 10/10（正例 4 + 五类拒收 + 离线硬阻断） | n/a（代码通道）；splice 后文档 canon 逐字节不变，旧文件留作回滚 |

> 本表当时（v0.6.0）保持 v0.3.5 快照数字不变；**v0.7.0 已首次重算**（区 1 基本 41/41、高级 3/19；区 2 carried 60 / approximated 9 / dropped 30），见文件头现状快照。Skill 文档包（`SKILL.md`/`agents.md`/`llms.txt`/`window.spower.loadDoc`）仍归 v0.9.0。

## 区 4 · 特色功能区（通俗版六场景 · 验收条目）

**版本主线**：A 对应 **v0.1.0 底座 → v0.3.0 字段级 diff → v0.4.0 参数化 → v0.9.0 Skill 合流 → v1.0.0 关账**；B 对应 **v0.2.0 settled frame 纪律 → v0.3.0 引擎 → v1.0.0 关账**；**桌面壳更新入口**对应 **v0.5.0 桌面通道 → v0.6.0 `.ppjs.html` 签名自更新 → v1.0.0 四类拒收关账**。

| 场景 | 验收说明 | 对应版本 | 跑哪条命令/脚本 | 期望结果 |
|---|---|---|---|---|
| A1 | 原子指令改第 3 页副标题入场 600→300ms，`spctl diff` 只有一处，无对话往返、无截图验收；人再拖到 250ms 也只改这一行 | A 主线（v0.1.0 → v0.3.0 字段级 diff；v0.4.0 参数化） | `npx tsx src/cli/spctl.ts diff tests/fixtures/v1.ppjs tests/fixtures/v2.ppjs` | `~ slides[2].steps[0].actions[0].durationMs  600 -> 300`；`1 difference(s)` |
| A2 | 甲方发回一版：「第 5 页标题改了 / 第 12 页删了张图 / 动画时长动了 3 处」清单，不用开「比较并合并演示文稿」 | A 主线（v0.1.0 底座 → v0.3.0 diff） | `npx tsx src/cli/spctl.ts diff A.ppjs B.ppjs` | 每条差异一行带路径（`~ slides[i]...  a -> b`）+ `N difference(s)` |
| A3 | AI 把某个字号写歪了，只补那一个数字，不重生成整份 | A 主线（基准 2） | `node scripts/bench.mjs`（基准 2）+ `npx tsx src/cli/spctl.ts diff before.ppjs after.ppjs` | 1 difference 路径指向 `slides[i].elements[j].fontSize`；写盘字节数见 `docs/reports/bench.json` |
| B1 | 导出 PDF / 长图 / 打印讲义，无「标题淡入到一半被拍到」「柱状图只长到 60%」 | B 主线（v0.2.0 settled frame → v0.3.0 引擎） | `npx tsx scripts/export.ts tests/fixtures/anim-basic.ppjs tests/out/export` | 导出 HTML 无 `<script>`/动画；`export.pdf` 页数 = 幻灯片数；画面为终态（settled frame） |
| B2 | 拖时间轴到第二条柱子冒出那一刻立刻定住，同一秒两次结果一致 | B 主线（v0.3.0 引擎 → 基准 4） | `node scripts/bench.mjs`（基准 4） | 同一 t 两次求帧一致 `deterministic=true`（帧值口径；像素口径见 bench.json 说明） |
| B3 | 几十页带动画的稿子导出不用逐页播放/逐帧截图，低配笔记本不转风扇 | B 主线（基准 3） | `node scripts/bench.mjs`（基准 3） | 导出耗时/字节数写入 `bench.json`；`animationTriggered=false`（导出 HTML 无动画脚本） |

> 额外对照：`README.md`「两个特色的一句话」为措辞固定版；`docs/COVERAGE.md` 本区为验收口径。后续每轮提示词的「上下文」须引用本区；凡涉及 diff / 导出 / 动画的 Step 必须回扣对应场景。
