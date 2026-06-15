# 原生 Godot PAPI 一致性门禁

本门禁用于确保 `native-cpp` dispatcher 与 `gd-reference` dispatcher 对同一批 `papi.*` 语义保持一致。

## 分发器

- `native-cpp`：原生/编辑器商业主路径。
- `gd-reference`：GDScript 对照路径，只用于兼容、诊断和 conformance。

## 用例集

- `papi.node.get`
- `papi.node.get_child`
- `papi.node.get_parent`
- `papi.node.get_tree`
- `papi.class.create`
- `papi.object.get`
- `papi.object.set`
- `papi.object.call`
- `papi.object.is_valid`
- `papi.object.release`
- `papi.resource.load`
- `papi.scene.instantiate`
- `papi.scene.change_to_file`
- `papi.scene.reload_current`
- `papi.singleton.get`
- `papi.signal.connect`
- `papi.signal.disconnect`

## 商业边界

`gd-reference` 不能作为原生平台默认 dispatcher。任何新增 PAPI 能力必须先进入 `native-cpp`，再按需要补到 `gd-reference`。
