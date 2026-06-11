# 原生 Godot PAPI 分发器

## 当前阶段

阶段 A 已将原生/编辑器 Godot API 主路径切到 `native-cpp` dispatcher。

```text
TS / JS
  -> Native JS backend
  -> JsBradgeRuntime
  -> NativeGodotPapiDispatcher
  -> Godot Object / ClassDB / Variant / Signal
```

## 边界

- `native-cpp` 是 Windows、Android、Godot 编辑器当前商业主路径。
- `gd-reference` 只用于一致性验证、诊断和兼容。
- 微信/抖音 Web 仍属于阶段 B，不能因阶段 A 完成而声明 Web/WASM dispatcher 闭合。

## 证据

- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
