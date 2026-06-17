# 微信 Godot Web Runtime Patch Registry

生成日期：2026-06-17  
适用范围：`tools/godot-web-minigame-template/godot-web-minigame-template.cjs` 对 Godot 4.6.2 Web 导出 runtime 的小游戏兼容处理。

## 分类规则

- `platform-required`：小游戏环境缺少浏览器 API，必须由 host/template 提供兼容。
- `godot-template-candidate`：应迁移到 Godot Web template 源码或模板文件，短期可保留但必须有版本锁和测试。
- `side-module-abi-candidate`：应通过 GDExtension/side module 构建参数、wasm ABI 检查或显式 import/export 解决。
- `diagnostic-only`：仅用于定位和验收证据，不改变业务语义。
- `forbidden-temporary`：禁止作为最终方案的补丁类型。

## 当前登记

| Patch | 当前函数 | 分类 | 允许保留条件 | 迁移目标 |
| --- | --- | --- | --- | --- |
| 路径化 wasm 实例化 | `patchGodotInstantiateWasm` | `platform-required` | 仅代理到 host 的 `__jsbradgeInstantiateWasm`，不得改变 wasm import 语义 | 固化到 Godot 小游戏模板 |
| WebAssembly bridge | `createGodotWebAssemblyPatch` | `platform-required` | 只绑定 `WXWebAssembly` 路径加载所需能力 | host adapter + 模板入口 |
| wasm table TypeError 判定 | `patchGodotWasmTableSetTypeErrorDetection` | `platform-required` | 只扩展 Emscripten `addFunction()` 对跨 realm/native bridge TypeError 的识别，让既有 `convertJsFunctionToWasm()` fallback 执行；不得吞错或生成业务 noop | Godot 小游戏模板 |
| navigator/window/document 兼容 | `createGodotNavigatorPatch` 等 | `platform-required` | 只补小游戏缺失 DOM 能力，不承载业务逻辑 | host adapter |
| audio worklet/IME/PWA/alert 禁用 | `patchGodotAudioWorklet` 等 | `platform-required` | 明确平台不支持原因并输出诊断 | Godot 小游戏模板 |
| WebGL probe/context/shader profile | `patchGodotWebGLProbe` 等 | `godot-template-candidate` | 必须保持 Godot WebGL direct，禁止 host 视觉 fallback | Godot 小游戏模板或渲染 profile |
| dlink dylib 名称解析 | `patchGodotDylibNameResolution` | `side-module-abi-candidate` | 只允许诊断和版本锁，最终要由 side module 路径/metadata 解决 | side module ABI 规则 |
| pending dylib 合并 | `patchGodotDylibPendingLoadCoalescing` | `side-module-abi-candidate` | 必须证明 Godot/Emscripten 重入加载原因 | side module loader 规则 |
| EH tag/longjmp alias | `patchGodotWasmEhTags` | `side-module-abi-candidate` | 必须与 Emscripten 版本和 wasm exports 对齐 | 构建参数或模板源码 |
| dlink 启动日志 | `patchGodotDylibLoadDiagnostics` | `diagnostic-only` | 不改变加载语义，只输出证据 | 模板诊断层 |
| dlink 未解析符号失败诊断 | `patchGodotDlinkUndefinedSymbolDiagnostics` | `diagnostic-only` | 只能记录符号名、签名、库名和原始错误，并重新抛出 | 模板诊断层 |

## 已移除的错误 patch

| Patch | 原函数 | 移除原因 | 替代规则 |
| --- | --- | --- | --- |
| TLS `_ZTH*` no-op | `patchGodotDlinkImportResolution` | `index.side.wasm` 的 `dylink.0` 显示 `_ZTH*` 为 weak import；注入 JS no-op 会污染 `wasmImports`，导致 `reportUndefinedSymbols()` 把 weak TLS no-op 当作函数塞入 wasm table，微信下触发 `WebAssembly.Table.set()` | 保持 Emscripten 原始 weak import 语义，让 GOT.func unresolved weak 走 0 |

## 禁止项

- 禁止新增未登记的 `source.replace(...)` patch。
- 禁止新增直接吞错的 `catch`。
- 禁止新增未知符号通用 noop。
- 禁止在 host adapter 中写游戏业务逻辑。

## 当前状态

微信包当前自动门禁已恢复：旧 `patchGodotDlinkImportResolution` 未登记、未生成、未进入包产物。该 registry 的作用是持续约束 Godot Web runtime patch 边界；后续新增或迁移任何 patch，都必须先登记分类、写明迁移目标并补充回归测试。人工侧仍需在微信开发者工具中确认无 `WebAssembly.Table.set()`、`reportUndefinedSymbols`、`loadDylibs` 红色启动错误。
