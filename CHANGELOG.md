# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
