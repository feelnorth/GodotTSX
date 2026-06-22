# 原生 Godot 分发器与 typed 主路径

## 当前阶段

当前商业热路径已从旧 PAPI 字符串分发迁移到 typed binding / typed ABI。

- 原生/编辑器 Godot API 商业热路径：`native-typed-binding`。
- 微信/抖音 Web Godot API 商业热路径：`web-wasm-typed-abi`。
- `native-cpp` / `web-wasm-cpp` 只作为历史 PAPI baseline、语义对照和兼容回归，不作为最终商业热路径。

```text
TS / JS
  -> Native JS backend 或小游戏宿主 JSVM
  -> JsBradge typed runtime
  -> native-typed-binding 或 web-wasm-typed-abi
  -> Godot MethodBind / Object / ClassDB / Signal
```

## 边界

- `native-typed-binding` 是 Windows、Android、Godot 编辑器当前商业主路径。
- `web-wasm-typed-abi` 是微信、抖音小游戏 Godot Web/WASM 当前商业主路径。
- `gd-reference` 只用于一致性验证、诊断和兼容。
- 旧 PAPI dispatcher 只用于 baseline、诊断和兼容，不承载最终商业热路径。
- 商业路径禁止隐藏 GDScript 语义 fallback；新增高频 Godot API 能力必须优先进入 typed binding / typed ABI 与对应门禁。

## 证据

- `npm run test:native-typed-binding-runtime`
- `npm run test:godot-typed-api`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
- `npm run test:minigame-typed-abi`
- `npm run test:minigame-commercial-manifest-contract`
- `npm run test:wechat-minigame-package`
- `npm run test:douyin-minigame-package`
