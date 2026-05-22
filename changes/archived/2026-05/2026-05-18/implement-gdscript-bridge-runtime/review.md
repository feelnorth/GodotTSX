---
feature: implement-gdscript-bridge-runtime
created: 2026-05-18
status: reviewed
---

# Review

## 结论

`BridgeRuntime.gd` 已从占位实现升级为窄桥命令执行器，支持五类命令、状态快照和稳定错误返回。实现仍保持窄接口，没有尝试映射完整 Godot API。

## 检查结果

- `dispatch` 对缺失 type、缺失 payload、payload 类型错误、未知命令都有错误返回。
- `dispatch_json` 对非法 JSON 返回 `invalid_json`。
- `spawn_player` 和 `move_player` 更新内部玩家状态，并把位置应用到 `Player` 节点。
- `show_status`、`open_screen`、`set_log` 会同步状态到 label。
- `tests/validate-gdscript-bridge-runtime.cjs` 锁定命令、错误码和场景 NodePath。

## 剩余风险

- 目前仍是静态/结构回归，未调用真实 Godot headless。后续集成 change 应补充运行说明或在本机可用 Godot 时加入 headless 验证。
