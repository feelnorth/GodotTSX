---
feature: validate-real-godot-extension-api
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

## 真实输入

- [x] 已使用 `D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe --headless --dump-extension-api` 生成真实 API dump。
- [x] dump 版本为 Godot Engine v4.6.2.stable.official，single precision。
- [x] dump 规模：38 个 builtin classes、1023 个 classes、39 个 singletons、22 个 global enums、114 个 utility functions。
- [x] 初始失败已确认：真实 API 中存在 `class`、`default`、`interface`、`in`、`function`、`var` 等 TypeScript 关键字参数名。

## 自动验证

- [x] `npm run test:real-godot-api` 通过。
- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `npm run test:godot-demo` 通过，自动使用 `D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe`。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\validate-real-godot-extension-api` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\validate-real-godot-extension-api --check` 通过。

## 覆盖边界

- [x] 真实 Godot 4.6.2 `extension_api.json` 可被生成器完整读取。
- [x] 全量 class/singleton wrapper 生成产物可通过 TypeScript strict 编译。
- [x] 生成器仍然兼容样例 fixture 和现有公开导出。
- [x] 文档明确未完成微信 WASM/小游戏导出链路，不把本 change 描述为最终商业完成。

## 结果

- [x] 可以归档。
