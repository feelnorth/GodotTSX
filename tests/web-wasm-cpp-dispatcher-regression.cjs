#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const packageJson = readJson("package.json");
assert.equal(
  packageJson.scripts["test:web-wasm-cpp-dispatcher"],
  "node tests/web-wasm-cpp-dispatcher-regression.cjs",
);

const gdextension = read("godot-js-bridge-demo/addons/jsbradge_runtime/jsbradge_runtime.gdextension");
assert.match(
  gdextension,
  /web\.release\.wasm32\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/web\/release\/jsbradge_runtime\.wasm"/,
  "Web release GDExtension 必须暴露 JsBradge runtime side module。",
);

const outputPaths = read("native/jsbradge_runtime/build/scons/output_paths.py");
assert.match(outputPaths, /platform_name\) == "web"/, "SCons output paths 必须包含明确的 Web 目标。");
assert.match(outputPaths, /bin", "web"/, "Web runtime 输出必须位于 addons/jsbradge_runtime/bin/web。");

const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
assert.match(runtimeHeader, /prepare_papi_dispatcher/, "Runtime 必须为小游戏暴露 dispatcher-only 初始化。");
assert.match(runtimeSource, /JsBradgeRuntime::prepare_papi_dispatcher/, "dispatcher-only 初始化必须在 C++ 实现。");
assert.match(runtimeHeader, /register_external_object/, "Runtime 必须允许 Web glue 把 Godot 对象注册到 C++ object store。");
assert.match(runtimeSource, /JsBradgeRuntime::register_external_object/, "外部对象注册必须进入 NativeGodotPapiDispatcher。");

const dispatcherHeader = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.h");
const dispatcherSource = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp");
assert.match(dispatcherHeader, /register_external_object/, "Native dispatcher 必须暴露外部对象注册。");
assert.match(dispatcherSource, /NativeGodotPapiDispatcher::register_external_object/, "外部对象必须由 native dispatcher 保存。");
assert.match(dispatcherHeader, /record_input_event/, "Native dispatcher 必须承接小游戏输入边沿采集。");
for (const token of [
  "get_mouse_button_down",
  "get_mouse_button_up",
  "get_touch_count",
  "Input::get_singleton",
]) {
  assert.match(dispatcherSource, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `Native dispatcher 必须实现 ${token}。`);
}

const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
assert.match(exportPresets, /variant\/extensions_support=true/, "Web 导出必须启用 GDExtension support。");
assert.match(
  exportPresets,
  /custom_template\/release="res:\/\/export_templates\/web_dlink_nothreads_release\.zip"/,
  "Web 导出必须使用支持 dlink 的 Web GDExtension 自定义模板。",
);
assert.doesNotMatch(
  exportPresets,
  /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/,
  "Web 导出不能排除 JsBradge GDExtension manifest。",
);

const webScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn");
assert.match(webScene, /type="JsBradgeRuntime"/, "Web 篮球场景必须包含原生 C++ runtime 节点。");
assert.match(webScene, /web_papi_dispatcher\.gd/, "Web 篮球场景必须安装 Web PAPI dispatcher glue。");
assert.match(webScene, /bridge_runtime_path = NodePath\("\.\.\/WebPapiDispatcher"\)/, "TS behaviour host 必须通过 C++ dispatcher glue 注册对象。");
assert.doesNotMatch(webScene, /name="BridgeRuntime"/, "Web 篮球场景不能使用 BridgeRuntime.gd 作为 PAPI dispatcher。");
assert.doesNotMatch(webScene, /bridge_runtime\.gd/, "Web 篮球场景不能加载 GDScript PAPI dispatcher。");

const webGlue = read("godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd");
assert.match(webGlue, /prepare_papi_dispatcher/, "Web glue 必须只准备 C++ dispatcher，不启动内嵌 JS 引擎。");
assert.match(webGlue, /__jsbradgeDispatchJson/, "Web glue 必须暴露 JSVM -> Godot dispatch 函数。");
assert.match(webGlue, /dispatch_api_call/, "Web glue 必须把 api_call 转发到 C++ dispatch_api_call。");
assert.doesNotMatch(webGlue, /initialize_runtime|load_bundle_manifest/, "Web glue 不能为小游戏业务 TS 启动内嵌 QuickJS/V8/JSC。");

for (const file of [
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  "mini-game-host/shared-sdk/commercial-manifest.js",
]) {
  const source = read(file);
  assert.match(source, /web-wasm-cpp/, `${file} 必须记录 web-wasm-cpp dispatcher 证据。`);
}

console.log("Web/WASM C++ dispatcher 回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}
