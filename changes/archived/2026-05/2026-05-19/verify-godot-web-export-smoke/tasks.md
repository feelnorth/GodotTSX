---
feature: verify-godot-web-export-smoke
created: 2026-05-19
optional_steps:
  - code_review
  - design_doc
---

# 任务清单

## 实现

- [x] 新增 Godot Web export preset。
- [x] 新增 Godot Web 导出自动化脚本。
- [x] 新增 `npm run test:godot-web-export`。
- [x] 忽略 Web 导出产物。

## 文档

- [x] 更新 README 和测试说明。
- [x] 更新相关 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:godot-web-export`。
- [x] 执行 `npm run test:godot-demo`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查 export preset 和脚本边界。
- [x] `design_doc`：同步 Web/WASM 导出验证边界。
