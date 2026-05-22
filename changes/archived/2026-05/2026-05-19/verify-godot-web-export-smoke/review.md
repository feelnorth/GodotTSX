---
feature: verify-godot-web-export-smoke
created: 2026-05-19
status: pending_review
---

# Code Review

## Checklist

- [x] export preset 使用 Godot 4.6.2 Web 平台。
- [x] 导出脚本只写入 demo 的 `build/web` 目录。
- [x] 导出产物不会进入源码跟踪。
- [x] 验证失败时能区分缺模板、缺 Godot、导出失败和产物缺失。
- [x] 文档没有声称已经完成微信真机运行。

## Findings

- [x] 未发现阻塞项。真实导出已产出 `index.html`、`index.js`、`index.wasm`、`index.pck`。
- [x] 剩余风险：本 change 只验证 Godot Web/WASM 原始导出，不包含微信小游戏包结构和微信开发者工具运行。

## Decision

- [x] 可以进入验证 / 归档流程。
