---
name: implement-gdscript-bridge-runtime
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - godot-js-bridge-demo/scripts
  - godot-js-bridge-demo/scenes
  - tests
flags:
  - multi_file_change
---

## 背景

JS core 已经能产生窄桥命令。现在需要在 Godot 侧实现 `BridgeRuntime.gd`，把命令协议落到 GDScript 状态和基础场景表现上。

## 目标

- 支持 `show_status`、`open_screen`、`spawn_player`、`move_player`、`set_log`。
- 为非法 JSON、未知命令、缺失 payload 提供稳定错误返回。
- 在主场景里增加玩家表现节点，并让桥接运行时可更新 label 和玩家位置。
- 增加 GDScript 静态回归测试，确认命令处理函数和状态快照完整。

## 范围

**涉及：**

- `BridgeRuntime.gd`
- `main_scene.gd`
- `main.tscn`
- `tests/validate-gdscript-bridge-runtime.cjs`
- `package.json`

**不涉及：**

- 不实现微信宿主真实调用。
- 不做 Godot Web 导出模板。
- 不做完整 Godot API 映射。

## 验收标准

- [ ] BridgeRuntime 支持全部五类命令。
- [ ] BridgeRuntime 有稳定错误返回。
- [ ] 主场景包含可移动玩家节点。
- [ ] 回归测试通过。
- [ ] OSpec verify 通过。
