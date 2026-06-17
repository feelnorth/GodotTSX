# Puerts 对齐的微信 Godot Web Runtime 审计

生成日期：2026-06-17  
审计范围：微信小游戏 Godot Web runtime、小游戏 TS 资源加载、Emscripten dlink side module 启动链路。  
参考对象：Puerts Unity WebGL/小游戏实现与当前 JsBradge 微信包实现。

## 当前结论

当前微信报错不应继续通过局部 runtime 补丁处理。根因区域位于 Godot/Emscripten dlink side module 启动链路，当前实现将该链路压在 `patchGodotRuntimeJs()` 的字符串替换上，稳定性低于 Puerts 的固定 ABI + 后处理资源构建方案。

本轮已建立 patch registry、side module ABI 证据和失败符号诊断，并确认两个问题：旧 `patchGodotDlinkImportResolution` 是错误路径；微信 `WXWebAssembly` 抛出的 `WebAssembly.Table.set()` TypeError 可能不满足原始 Emscripten `err instanceof TypeError` 判断，导致 `convertJsFunctionToWasm()` fallback 没执行。当前自动门禁已恢复，微信开发者工具人工运行验收仍待确认；人工通过前不能声明微信最终商业闭合。

## Puerts 参考证据

- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Runtime/WebGL.cs`：Unity WebGL 侧只在 WebGL 平台初始化 Puerts WebGL runtime。
- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Runtime/Plugins/WebGL/puerts.jslib`：通过 Unity 官方 jslib 机制暴露固定 ABI，`InitPuertsWebGL()` 只负责把 Unity wasm 内存和 Puerts WebGL JS runtime 接起来。
- `puerts/puerts_unity_webgl_demo/packages/webgl-jsbuild/upm/Editor/WebGLPostProcessor.cs`：构建后处理收集业务 JS 并生成浏览器资源或小游戏 `puerts_minigame_js_resources`。
- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Javascripts~/PuertsDLLMock/index.ts`：小游戏/WebGL 下业务 JS 执行走宿主 JS 环境，不走 Unity 资源 Loader。

## JsBradge 当前状态

- 已具备 `puerts_minigame_js_resources` 业务 TS 资源目录。
- 已具备 Godot WebGL direct 渲染目标。
- 已要求小游戏侧不重写篮球业务逻辑，业务 TS 资源由 Godot 节点/脚本链路驱动。
- 风险集中在 `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`，其中 dlink、wasm instantiate、EH tag、TLS import、pending dylib 逻辑均通过字符串替换导出的 `index.js` 实现。

## 当前微信错误边界与根因

错误：

```text
TypeError: WebAssembly.Table.set(): Argument 1 must be null or a WebAssembly function
at setWasmTableEntry
at addFunction
at reportUndefinedSymbols
at loadDylibs
```

已确认边界：

- 错误发生在 Emscripten dlink 处理 side module 未解析函数符号阶段。
- 静态解析 `index.side.wasm` 显示 `GOT.func` 包含 `__cxa_pure_virtual`、`snprintf`、`emscripten_longjmp` 和多个 `_ZTH*` TLS 初始化符号。
- `_ZTH*` TLS 初始化符号在 `dylink.0` 中为 weak import；正确语义是 unresolved weak GOT.func 走 0。
- 旧 `patchGodotDlinkImportResolution` 为 `_ZTH*` 注入 JS no-op，导致 `reportUndefinedSymbols()` 调用 `addFunction(value, value.sig)`，微信 `WXWebAssembly` 环境拒绝把普通 JS no-op 写入 wasm table。
- 后续截图仍显示同一 `setWasmTableEntry -> addFunction -> reportUndefinedSymbols` 调用栈，说明除 TLS no-op 外，Emscripten 仍会在动态链接阶段把普通 JS library function 放入 wasm table。
- Emscripten 原本已提供 `convertJsFunctionToWasm()` fallback；微信环境下需要扩展 TypeError 识别，不能只依赖 `err instanceof TypeError`。

## 与 Puerts 的关键差距

Puerts 的小游戏链路把业务 JS 资源构建和 WebGL runtime ABI 连接分开：`puerts.jslib` 提供固定 ABI，`WebGLPostProcessor.cs` 生成小游戏可 require 的 JS 资源。当前 JsBradge 业务资源目录已经对齐，但 Godot Web runtime 兼容仍由导出后的字符串 patch 承担，这会导致 Godot/Emscripten 输出细节变化后微信包重新回归。

因此，当前修复方向不是继续针对 `WebAssembly.Table.set()` 写单点补丁，而是保持 Emscripten weak import 原语义，并让 Emscripten 已有的 JS function to wasm function fallback 在微信环境中正常执行。所有 runtime patch 必须登记到 patch registry，并用 side module ABI 报告和回归测试防止错误 no-op 或单纯吞错回归。中长期仍应把 dlink/ABI 类兼容迁移到模板、构建参数或 side module ABI 规则，而不是继续依赖未登记字符串 patch。

## 不允许的修复方式

- 不允许为了消除报错直接吞掉 `reportUndefinedSymbols()`。
- 不允许为未知签名函数生成无业务语义的通用 noop 当最终方案。
- 不允许继续新增未登记、无测试、无 Puerts/Godot/Emscripten 来源说明的字符串 patch。
- 不允许在 host adapter 中写游戏业务逻辑。

## 下一步任务

执行 `docs/superpowers/plans/2026-06-17-puerts-aligned-wechat-runtime-hardening.md`：

1. Godot Web runtime patch registry 已建立。
2. `WebAssembly.Table.set()` 根因诊断门禁已建立。
3. side module ABI 审计已建立。
4. 已选择单一路径修复：移除错误 TLS weak import JS no-op patch，恢复 weak import 原语义；同时扩展 Emscripten addFunction TypeError 判定以触发既有 `convertJsFunctionToWasm()` fallback。
5. 微信包已重建并通过自动门禁；下一步由用户在微信开发者工具中重新人工验收。
