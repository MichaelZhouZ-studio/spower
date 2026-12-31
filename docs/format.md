# `.ppjs` 格式说明（v1）

`.ppjs` = Powerful Point + JSON。明文 JSON 单文件，是模型与人共同读写的唯一真源。`format` 标识 `spower/slides`。它不是 PowerPoint 系列扩展名，Office 不会抢文件关联。

- 顶层字段见 `schema.json`（JSON Schema 2020-12）与 `src/model.ts`，以代码为准。
- 资源不建 ZIP 容器：图片等资源以 `data:` URI 内嵌进顶层 `assets` 映射，字体仅引用系统字体名（`fonts[].family` / `asset` 指向 data URI 时亦为内嵌），本仓库不打包任何商业字体文件。

## 格式不变量（7 条，代码为准）

1. **身份头**：`format: "spower/slides"` + `version: 1` + `docId`（文档创建时铸造的 uuid，永不重生）。
2. **附加式、向前兼容**：未知字段 parse → serialize 原样保留；旧文件必须能在新壳里打开；不复用、不删除既有字段。
3. **纯数据**：文本为消毒内联子集（仅 `b` / `i` / `u` / `s` / `code` / `br` / `span`）；图表 / 动画配置为纯 JSON，无函数、无可执行代码。
4. **id 即身份**：元素 id 稳定且确定性；跨页相同 `id` / `morphId` = morph 连续性；link 指向 slide id；动画 `targetShapeIds` 引用元素 id；生成器必须发确定性 id。
5. **画布固定**：`size` 为唯一坐标空间；每页 `elements` 数组顺序即绘制顺序（z 序）。
6. **序列化不变量**：嵌入 HTML 时每个 `<` 转义为 `\u003c`；自包含壳（`.ppjs.html`）其余字节不变，保存只替换数据块。
7. **可校验**：校验返回带路径的问题列表（如 `slides[2].elements[1].fontSize`），不抛裸异常；拒绝更新 `version`（迁移旧版本另行处理，不在校验器内做）。

## 动画字段

**默认无动画**：只有显式写进该页 `steps` 才有动画。

- **对齐层（PowerPoint 心智模型）**：分类 `kind: entrance|emphasis|exit|path`；触发 `trigger: onClick|withPrevious|afterPrevious`；计时 `durationMs` / `delayMs`（PowerPoint 用秒，本格式存毫秒）；效果 `effect` / `direction` / `paragraph`；顺序 `seq` / `order`；页级 `transition { type, durationMs, easing }`。总占用 = 延迟 + 持续时间。
- **触发语义（v0.3.0 实现，对齐 PowerPoint）**：steps 按触发分区为**点击组**——每个 `onClick` step 开新组，`withPrevious` / `afterPrevious` 并入当前组。组内：`withPrevious` 与前一步同时起，`afterPrevious` 在前一步完成瞬间起；step 时长 = 组内各 action 的 max(delayMs + durationMs)；step 内 actions 并行、各自 delayMs 相对 step 起点。
- **effect 词表（v0.3.0，PPTX-safe 子集，取交集不取并集）**：
  - 入场（type `fadeIn`）：`appear` / `fade` / `flyIn`+direction / `wipe`+direction / `zoomIn` / `floatIn`
  - 强调（type `move`）：`pulse` / `spin`
  - 退场（type `fadeOut`）：`disappear` / `fadeOut` / `flyOut`+direction
  - 路径（type `move`）：`motionPath`+`path`（相对 slide size 0.0–1.0 的折线点列，无量纲、不随比例缩放）
  - **no-downgrade**：未知 effect / easing / direction 一律被 `spctl validate` 拒绝，绝不替换成近似效果。`effect` 缺省时保留 v0.1.0 原语语义（fadeIn→fade、fadeOut→fadeOut、move→dx/dy 位移）。
  - 词表注册表 `src/anim/effects.ts`，每个效果声明 `presetClass` / `direction?` / `needsPath?` / `exportBehavior`（当前全部 native；未来 web-only 效果导出时给声明式损失 warning）。
- **差异化层（JSON 特有，全部为可选附加字段，不得破坏对齐层）**：`parallel` / `sequence` 任意嵌套、`motionTokens` 参数化绑定、条件/状态分支、可复现 seek 标记、跨页 morph 由 `id` / `morphId` 推导、动画配方引用。
- **播放即视觉层**：动画运行时只写渲染表面的视觉覆盖（inline transform/opacity/visibility/clip-path，组合 model rotation），不改文档数据——结构性绕过 undo 历史；导出 / 缩略图 / 打印一律画终态（settled frame）。孤儿动画：删元素**写时级联清理**其动画（读时过滤禁止）；文件中出现孤儿动画 → validate error 带路径。
- PPTX 导出时未映射项进 approximated / dropped 台账（保真台账，后置实现）。

## 比例与尺寸规格

```jsonc
"ratio": "16:9" | "4:3" | "custom"
```

| ratio | 默认 size（4K 基准，高度 2160） | 1080 档 |
|---|---|---|
| `16:9` | `3840 × 2160` | `1920 × 1080` |
| `4:3` | `2880 × 2160` | `1440 × 1080` |
| `custom` | 用户显式给 `size { width, height }` | — |

- 默认档位即 4K 基准；`size` 缺省时按 `ratio` 派生；显式声明 `size` 时以声明值为准。
- `custom`：宽高须为正有限整数；校验时报告 `scale = height / 2160`；只保证数值合法与缩放一致，不做审美判断。
- **线性缩放铁律**：坐标 / 字号 / 描边宽 / 圆角 / 阴影统一在声明 `size` 坐标系内，一切渲染与导出线性缩放，不做响应式重排。
- ⚠️ **4K 量级**：数值相对 1280 基准 ×3（`fontSize: 84` → `252`，`x: 96` → `288`）。`spctl validate` 做「数值量级合理性」检查：标题字号低于 4K 基准阶梯下限时给 **warning 而非 error**。

### 4K 基准阶梯（warning 阈值参考，scale 按声明 `size` 高度线性折算）

| 角色 | 建议字号（4K 基准） | warning 下限 |
|---|---|---|
| 封面标题 | 252 | ≥ 168 |
| 页标题 | 120 | ≥ 84 |
| 正文 | 60 | ≥ 42 |
| 注释 | 42 | ≥ 30 |

## `.ppjs` ↔ `.ppjs.html` 数据块替换规则（自包含分发，后置实现，仅说明）

- `.ppjs.html` = 固定壳（HTML/CSS/JS 渲染内核）+ 单个 `<script type="application/json" id="spower-doc">` 数据块，数据块内容即 `.ppjs` 全文。
- 保存 `.ppjs.html` 时只替换该数据块字节，壳其余字节逐位不变（利于 diff 与缓存）。
- 数据块内每个 `<` 转义为 `\u003c`，从根本上杜绝 `</script>` 提前闭合与标签注入；校验器对 `.ppjs` 中的 `</script>` 序列同样按此转义规则检查。

## canonical 序列化（`spctl canon`）

- 固定键序、keyframes / steps / actions 按稳定键排序、省略等于默认值的字段。
- `canon(canon(x)) === canon(x)`（幂等）且 parse(canon(x)) 与 parse(x) 语义等价，保证 **lossless round trip**。

## 已知近似（登记，不静默）

- **rect 圆角 radius**：SlideKit 不参数化逐角圆角，适配层把 `rect + radius>0` 近似渲染为 `roundRect` 预设（固定圆角曲率）。round-trip 无损——原始 `radius` 数值经 `ppjsRadius` / `radius` 字段原样保留，仅画布预览的圆角曲率与声明的数值不严格对应。适配层 `slidekitAdapter.ts` 的 shape 分支有同源注释，warning 提示为已知降级而非 bug。
- **charts-lite 覆盖边界**：`renderChartSvg`（`src/app/surfaces.ts`）只实现 bar / line / pie 三类 series；其余 ECharts series 类型不渲染（画布显示占位框），validate 不拒绝（ECharts-shaped option 仍是合法纯 JSON）。v0.3.0 不扩展图表类型。
- **present 首帧注入时序**（v0.2.0 登记 → v0.3.0 处理结论）：v0.2.0 演示中扩展元素表面注入靠 `change` 事件兜底，可能首帧晚一拍；v0.3.0 动画引擎上线时改为**present 启动时对当前页做首帧同步注入**（依据见 docs/reports/v0.3.0.md）。

## 扩展元素（v0.2.0 附加式新增）

- **table**：`columns[{w}]`（w 为画布坐标单位，随 size 线性换算）、`rows[{cells[{html,align?,color?,bg?,bold?}]}]`、`header?`（默认 true，canon 省略）、`style?{headerBg,zebra?,borderColor,cellPad?,radius?}`（zebra 默认 false，canon 省略）。单元格 html 与 text 元素同一消毒白名单（b/i/u/s/code/br/span），validate 校验行列数一致、列权为正、style 字段类型。
- **chart**：`option` 为 ECharts-shaped 纯 JSON（无函数、无可执行串——validate 拒绝 `function(`、`=>`、`new Function`、`eval(`、`javascript:`、`onXxx=`）；`preset?`；`source?` 指向同页 table 元素 id（validate 校验目标存在且类型为 table）。比例换算时 option 内全部 `fontSize` 叶子按 factor 线性缩放。
- **media**：`kind(video|audio)`、`src`（data URI 或 asset:key）、`poster?`、`fit?`（默认 cover，同 image）、`controls?`（默认 true）、`autoplay?`（默认 false）、`loop?`（默认 false）、`muted?`（默认 true）。canon 省略以上默认值。
- **svg**：`asset?`（asset:key）/ `markup?`（消毒 SVG 串，禁止 `<script>` 与内联事件）/ `css?`，至少提供 asset 或 markup 之一。
- 未知字段原样保留不变量对以上新类型同样生效（含 table 顶层、chart option 内部、单元格级）。
