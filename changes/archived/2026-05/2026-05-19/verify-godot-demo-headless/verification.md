---
feature: verify-godot-demo-headless
created: 2026-05-19
status: verifying
optional_steps: []
passed_optional_steps: []
---

# 验证记录

## 自动验证

- [x] `GODOT_BIN=D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe npm run test:godot-demo` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-godot-demo-headless` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-godot-demo-headless --check` 通过。

## Godot Headless 覆盖

- [x] 主场景加载。
- [x] `BridgeRuntime` 存在并初始化。
- [x] `show_status` 业务命令。
- [x] `node.get`、`node.create`、`node.add_child`、`node.remove_child`、`node.queue_free`。
- [x] `object.set`、`object.get`、`object.call`、`object.is_valid`、`object.release`。
- [x] `resource.load`、`scene.instantiate`、`singleton.get`。
- [x] `signal.connect`、`signal.disconnect`。
- [x] `api_batch`。

## 结果

- [x] 可以归档。
