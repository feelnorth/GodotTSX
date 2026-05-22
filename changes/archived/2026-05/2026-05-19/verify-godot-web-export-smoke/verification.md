---
feature: verify-godot-web-export-smoke
created: 2026-05-19
status: verifying
optional_steps:
  - code_review
  - design_doc
passed_optional_steps:
  - code_review
  - design_doc
---

# 验证记录

## 自动验证

- [x] `npm run test:godot-web-export` 通过。
- [x] `npm run test:godot-demo` 通过。
- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-godot-web-export-smoke` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-godot-web-export-smoke --check` 通过。

## 覆盖边界

- [x] Web export preset 存在。
- [x] Godot 4.6.2 export templates 存在。
- [x] Web/WASM 导出产物存在且非空：`index.html`、`index.js`、`index.wasm`、`index.pck`。
- [x] 明确未覆盖微信开发者工具真机运行。

## 结果

- [x] 可以归档。
