---
feature: expand-godot-variant-codec
created: 2026-05-19
status: verifying
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
passed_optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 验证记录

## 自动验证

- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `npm run test:real-godot-api` 通过。
- [x] `npm run test:godot-demo` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\expand-godot-variant-codec` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\expand-godot-variant-codec --check` 通过。

## 覆盖边界

- [x] JS Variant 构造函数和递归序列化。
- [x] GDScript 数组/字典递归编解码。
- [x] GDScript 新增 builtin variant 编解码。
- [x] 真实 Godot headless Variant 往返。

## 结果

- [x] 可以归档。
