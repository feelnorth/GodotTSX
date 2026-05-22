---
feature: expand-godot-variant-codec
created: 2026-05-19
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 任务清单

## 实现

- [x] 扩展 JS Variant 类型和构造函数。
- [x] 扩展生成器 `tsType()` 对新增 builtin variant 的类型映射。
- [x] 扩展 GDScript dispatcher 的 `_decode_variant()`。
- [x] 扩展 GDScript dispatcher 的 `_encode_variant()`。
- [x] 补充 Node API binding 回归测试。
- [x] 补充真实 Godot headless Variant 往返验证。

## 文档

- [x] 更新 README/API/测试说明。
- [x] 更新相关 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `npm run test:real-godot-api`。
- [x] 执行 `npm run test:godot-demo`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查 Variant 递归和类型边界。
- [x] `design_doc`：同步架构中的 Variant codec 能力。
- [x] `api_change_doc`：同步公开 API 文档。
