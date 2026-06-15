# 原生 Godot PAPI 分发器

## 当前阶段

原生/编辑器 Godot API 主路径已切到 `native-cpp` dispatcher；微信/抖音 Web Godot API 热路径已切到 `web-wasm-cpp` dispatcher。

```text
TS / JS
  -> Native JS backend 或小游戏宿主 JSVM
  -> JsBradgeRuntime
  -> NativeGodotPapiDispatcher
  -> Godot Object / ClassDB / Variant / Signal
```

## 边界

- `native-cpp` 是 Windows、Android、Godot 编辑器当前商业主路径。
- `web-wasm-cpp` 是微信、抖音小游戏 Godot Web/WASM 当前商业主路径。
- `gd-reference` 只用于一致性验证、诊断和兼容。
- `WebPapiDispatcher` 只做小游戏 JSVM 到 Godot Web/WASM C++ dispatcher 的薄胶水，不承载游戏业务语义。
- 商业路径禁止隐藏 GDScript 语义 fallback；新增 PAPI 能力必须先进入 C++ dispatcher 与对应门禁。

## 证据

- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
- `npm run test:web-wasm-cpp-dispatcher`
- `npm run test:minigame-commercial-manifest-contract`
- `npm run test:wechat-minigame-package`
- `npm run test:douyin-minigame-package`
