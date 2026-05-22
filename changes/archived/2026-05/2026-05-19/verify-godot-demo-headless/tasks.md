---
feature: verify-godot-demo-headless
created: 2026-05-19
optional_steps: []
---

# 任务清单

## 实现

- [x] 新增 Godot headless 验证脚本。
- [x] 新增 Node runner 和 `npm run test:godot-demo`。
- [x] 使用 `D:\soft\Godot_v4.6.2` 中的 Godot 4.6.2 console 执行真实工程验证。
- [x] 修复 `bridge_runtime.gd` 在 Godot 4.x 中的 `class_name` 局部变量解析问题。
- [x] 修复 `main_scene.gd` 对全局类加载顺序敏感的强类型标注。
- [x] 补充清理路径，避免 headless 验证退出时出现泄漏警告。
- [x] 增加 `.gitignore`，避免 `.tools/` 和 `.godot/` 进入源码跟踪。

## 文档

- [x] 更新 README 验证命令。
- [x] 更新 API 概览。
- [x] 更新测试说明。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:godot-demo`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-godot-demo-headless`。
- [x] 执行 `ospec archive ... --check`。
