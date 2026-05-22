---
feature: implement-gdscript-bridge-runtime
created: 2026-05-18
optional_steps:
  - code_review
---

## 任务清单

- [x] 扩展 `main.tscn`，增加玩家表现节点和 BridgeRuntime NodePath。
- [x] 更新 `main_scene.gd`，对接桥接事件。
- [x] 实现 `BridgeRuntime.gd` 命令处理。
- [x] 创建 `tests/validate-gdscript-bridge-runtime.cjs`。
- [x] 更新 `package.json` 测试入口。
- [x] 执行回归测试。
- [x] 完成代码审查记录。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行 `ospec verify`。
