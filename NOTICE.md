# NOTICE

本仓库（spower，MIT License）在设计中参考了以下开源项目。除特别注明外，仅学习其格式设计思路与架构组织，不复制其代码。

| 用途 | 项目 | 许可证 | 地址 |
|---|---|---|---|
| 编辑器内核 / 画布 / JSON / PPTX 基础 | SlideKit | MIT | `github.com/SamuelSupe/slidekit` |
| 格式不变量、明文数据块、自保存 | Bento | MIT（除 `server/directory/` AGPL-3.0-only，未使用该目录） | `github.com/nyblnet/bento` |
| canonical 序列化、diff、带路径校验语义 | motionary timeline-editor | 见仓库 | `motionary/components/timeline-editor` |
| 播放引擎与动画 schema（只读参考） | tldraw Present | MIT | `docs/presentation-schema.md`、`src/presentation/engine.ts` |
| PPTX 动画注入（只读参考） | PPTX Animation Primitives Reference | — | `scripts/apply_animations.py` |
| 保真台账、未映射透传（只读参考） | Casual Slides | Apache-2.0 | `docs/FIDELITY_TRACKER.md` |
| 逐页 diff、patch、Skill/MCP（只读参考） | DeckForge | MIT | `deckforge diff`、`packages/schema` |
| 交互参考（仅交互，不引入任何代码） | PPTist | AGPL-3.0 | `github.com/pipipi-pikachu/PPTist` |

声明：

1. PPTist 为 AGPL-3.0 项目，本仓库**仅作交互参考，不引入、不复制其任何代码**，以避免许可证传染。
2. Bento 的 `server/directory/` 目录为 AGPL-3.0-only，本仓库不使用该目录，仅参考其 MIT 部分的格式设计文档。
3. 本仓库不打包任何商业字体文件，仅在配置与文档中引用系统字体名（如 DengXian、SimSun）。

## 本地依赖说明

`@local/slidekit` 通过 MIT 许可的发行 tarball 安装（`third_party/local-slidekit-0.2.0.tgz`，含 LICENSE 随包），不依赖 npm registry。升级方式：`git clone https://github.com/SamuelSupe/slidekit && cd slidekit && npm ci && npm pack`，将新 tgz 放入 third_party/ 并更新 package.json 的 file: 引用。

## 本地依赖说明

`@local/slidekit` 通过 MIT 许可的发行 tarball 安装（`third_party/local-slidekit-0.2.0.tgz`，含 LICENSE 随包），不依赖 npm registry。升级方式：`git clone https://github.com/SamuelSupe/slidekit && cd slidekit && npm ci && npm pack`，将新 tgz 放入 third_party/ 并更新 package.json 的 file: 引用。
