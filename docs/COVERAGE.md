# COVERAGE 台账（v0.3.5 立 · 机器可读）

**机器可读约定**：本文件所有台账区为 Markdown 管道表格，一行一项。编号规则——功能项 `F01`–`F66`（Univer Slides 官方 66 项逐项对应，见区 1）；保真探针保留 Casual Slides 原编号 `A1`–`K8`（见区 2）；特色场景 `A1`–`A3` / `B1`–`B3`（见区 4）。后续提示词直接引用编号/行，不再重述口径。

**引用约定（落点 3）**：后续每轮提示词的「上下文」须引用本文件区 4；凡涉及 diff / 导出 / 动画的 Step 必须回扣对应场景（A 系 diff/保存/参数化 → 基准 2；B 系导出 → 基准 3、seek → 基准 4）。

**两个分母的来源**：
- Univer Slides 官方功能对照表 <https://docs.univer.ai/overview/features/slides>（2026-12-08 更新，14 类 66 项；对比对象 Microsoft 365 PowerPoint Windows 桌面版 + Google Slides 网页版；中文页 <https://docs.univer.ai/zh-CN/overview/features/slides>）。
- Casual Slides `docs/FIDELITY_TRACKER.md`（<https://github.com/CasualOffice/slides>）：提示词口径「87 个探针 / wave 7o 68 ✅」为历史快照；仓库 main 当前版本为 **99 条**（A–K 编号，快照 93 ✅ / 6 ❌ deferred）。本台账按 99 条全量编号映射（覆盖 87 口径，差异见区 2 表头）。

---

## 区 1 · 功能覆盖台账（66 项）

> 打标规则：**基本** = 日常做一份可交付演示稿必需、PowerPoint 桌面版默认 ribbon 直接可用；**高级** = 需专用引擎/服务/复杂 OOXML/多屏或外设；**不做** = 不进分母（VBA 宏与 ActiveX、AI 生成类、官方模型通道、账号云、手机编辑、CRDT 协作、MP4 录制、模板市场）。状态 = `达标`（编辑器内已验证可用）/`部分`（有实现但有明确缺口）/`未实现`/`不做`。**PPTX 往返状态**一律「未开始（v0.6.0）」——v0.3.5 时点无 PPTX 互转，凡「部分」按 3.3 口径不算达标。

（Step 1 填充）

## 区 2 · 保真探针台账（99 条）

（Step 1 填充）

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

## 区 4 · 特色功能区

（Step 1 填充）
