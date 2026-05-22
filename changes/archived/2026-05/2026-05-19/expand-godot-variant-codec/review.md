---
feature: expand-godot-variant-codec
created: 2026-05-19
status: pending_review
---

# Code Review

## Checklist

- [x] JS `GodotVariant` 与 `GodotVariantInput` 不引入 Node/DOM 依赖。
- [x] 递归数组/字典不会丢失对象句柄和 builtin variant 标记。
- [x] GDScript 编码能返回 JSON 可序列化结构。
- [x] 新增 builtin variant 在 Node 和 Godot headless 测试中都有覆盖。
- [x] 文档没有把未覆盖的 Transform/RID/Callable 描述成已完成。

## Findings

- [x] 未发现阻塞项。Node 与 Godot headless 都覆盖了新增 Variant，真实 Godot demo 通过。
- [x] 剩余风险：Transform/Basis/RID/Callable/PackedArray 仍未实现完整运行时语义，已在文档边界中说明。

## Decision

- [x] 可以进入验证 / 归档流程。
