# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-31

### Added
- `.ppjs` 明文 JSON 格式 v1：`format: "spower/slides"`、格式不变量、三档比例与 4K（2160 基准）规格（`docs/format.md`）
- `schema.json`（JSON Schema 2020-12，discriminated union）与 `src/model.ts` 类型、starter deck、工厂与确定性 id
- `spctl` 校验 CLI：`validate`（带路径问题列表）/ `canon`（canonical 序列化，lossless round trip）/ `diff`（结构化差异）
- SlideKit 适配层与最小宿主 UI：新建空白 / 打开 `.ppjs` / 保存 `.ppjs` / 重开
- 三档比例（16:9 / 4:3 / custom）与 4K 量级 warning 校验
- roundtrip 测试与 fixtures（minimal / v1 / v2 / bad-*）
