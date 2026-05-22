---
name: expand-godot-variant-codec
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - js-core
  - godot-js-bridge-demo
  - tests
  - docs/project
flags:
  - cross_module
  - multi_file_change
  - public_api_change
---

# 扩展 Godot Variant 编解码

## 背景

真实 Godot API 绑定能生成并编译只是第一步。商业小游戏逻辑会大量传递数组、字典和常见 Godot builtin variant，例如 `Vector2i`、`Vector3i`、`Vector4`、`Vector4i`、`Rect2i`、`Quaternion`。当前 JS core 和 GDScript dispatcher 只显式覆盖 `Vector2`、`Vector3`、`Rect2`、`Color` 和对象句柄，字典返回也没有递归编码，这会让许多真实 API 调用在运行时丢类型或返回不可 JSON 化对象。

## 目标

- 扩展 JS `GodotVariant` / `GodotVariantInput` 类型和构造函数。
- 扩展 `toGodotVariant()` 对数组和字典的递归处理。
- 扩展 GDScript `_decode_variant()` / `_encode_variant()` 对常见 builtin variant、数组和字典的递归编解码。
- 在真实 Godot headless demo 中验证复杂字典/数组和新增 builtin variant 往返。

## 范围

**涉及：**

- `js-core/godot-api.ts`
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
- `tests/godot-api-binding-regression.mjs`
- `godot-js-bridge-demo/tests/headless_bridge_validation.gd`
- README、API/测试文档

**不涉及：**

- `Transform2D`、`Transform3D`、`Basis`、`Projection`、`RID`、`Callable` 的完整运行时语义。
- 二进制 PackedArray 的高性能传输。
- 原生内存对象生命周期优化。

## 验收标准

- [ ] JS SDK 暴露新增 Variant 构造函数并能递归规范化数组/字典。
- [ ] GDScript dispatcher 能递归解码/编码数组、字典和新增 builtin variant。
- [ ] Node 回归覆盖新增 Variant 的序列化形状。
- [ ] Godot headless 验证覆盖复杂 Variant 往返。
- [ ] 全量现有回归和 OSpec 验证通过。
