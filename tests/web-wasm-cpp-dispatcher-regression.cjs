#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  auditSideModuleAbi,
} = require("../tools/web-wasm-side-module-abi/audit-side-module-abi.cjs");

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

const sconstruct = read("native/jsbradge_runtime/SConstruct");
assert.match(sconstruct, /requested_platform\s*=\s*str\(ARGUMENTS\.get\("platform", "windows"\)\)/);
assert.match(sconstruct, /requested_platform\s*==\s*"web"[\s\S]*ARGUMENTS\["threads"\]\s*=\s*"no"/);
assert.match(sconstruct, /replace_flags\(env, flag_key, \["-sSIDE_MODULE=1"\], \["-sSIDE_MODULE=2"\]\)/);
assert.match(sconstruct, /jsbradge_runtime_library_init/, "Web side module 构建必须显式导出 GDExtension 入口。");
assert.match(sconstruct, /-sSUPPORT_LONGJMP='emscripten'/);
assert.match(sconstruct, /canonicalize-side-module-wasm\.cjs/);

const webRuntimeWasmPath = "godot-js-bridge-demo/addons/jsbradge_runtime/bin/web/release/jsbradge_runtime.wasm";
const webRuntimeWasm = fs.readFileSync(path.join(root, webRuntimeWasmPath));
const webRuntimeAbi = auditSideModuleAbi(webRuntimeWasm, webRuntimeWasmPath);
assert.ok(
  webRuntimeAbi.exports.includes("jsbradge_runtime_library_init"),
  "Web runtime wasm 必须导出 jsbradge_runtime_library_init，否则 Godot 无法加载 JsBradgeRuntime GDExtension。",
);
const webRuntimeStrings = webRuntimeWasm.toString("latin1");
for (const token of ["JsBradgeRuntime", "prepare_papi_dispatcher", "dispatch_api_call"]) {
  assert.ok(
    webRuntimeStrings.includes(token),
    `Web runtime wasm 必须包含 ${token} 注册/调度证据，避免入口空壳或类注册代码被裁剪。`,
  );
}

const canonicalizeTool = read("tools/web-wasm-side-module-abi/canonicalize-side-module-wasm.cjs");
assert.match(canonicalizeTool, /wasm-dis/);
assert.match(canonicalizeTool, /wasm-as/);
assert.match(canonicalizeTool, /--enable-bulk-memory/);

const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const registerTypesSource = read("native/jsbradge_runtime/godot/register_types.cpp");
assert.match(runtimeHeader, /prepare_papi_dispatcher/, "Runtime 必须为小游戏暴露 dispatcher-only 初始化。");
assert.match(runtimeSource, /JsBradgeRuntime::prepare_papi_dispatcher/, "dispatcher-only 初始化必须在 C++ 实现。");
assert.match(runtimeHeader, /register_external_object/, "Runtime 必须允许 Web glue 把 Godot 对象注册到 C++ object store。");
assert.match(runtimeSource, /JsBradgeRuntime::register_external_object/, "外部对象注册必须进入 NativeGodotPapiDispatcher。");

assert.match(
  registerTypesSource,
  /bool\s+jsbradge_runtime_supports_editor_script_services\(\)[\s\S]*#if\s+defined\(WEB_ENABLED\)[\s\S]*return\s+false;[\s\S]*#else[\s\S]*return\s+true;[\s\S]*#endif/,
  "Web side module must disable editor script services.",
);
assert.match(
  registerTypesSource,
  /ClassDB::register_class<JsBradgeRuntime>\(\);[\s\S]*if\s*\(jsbradge_runtime_supports_editor_script_services\(\)\)\s*\{/,
  "Web side module must gate script-language class registration.",
);
assert.match(
  registerTypesSource,
  /if\s*\(!jsbradge_runtime_supports_editor_script_services\(\)\)\s*\{[\s\S]*initialize_module:web-runtime-only[\s\S]*return;[\s\S]*\}/,
  "Web side module must not instantiate script language or resource services.",
);
assert.match(
  registerTypesSource,
  /if\s*\(!jsbradge_runtime_supports_editor_script_services\(\)\)\s*\{[\s\S]*uninitialize_module:web-runtime-only[\s\S]*return;[\s\S]*\}/,
  "Web side module must not unregister editor script services.",
);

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
assertZipEntryExists(
  "godot-js-bridge-demo/export_templates/web_dlink_nothreads_release.zip",
  "godot.side.wasm",
  "Web dlink 自定义模板必须包含 Godot 官方 side module，缺失会导致 _Z14godot_web_mainiPPc 运行时符号错误。",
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
assert.match(
  webGlue,
  /window\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/,
  "Web glue must expose the Godot callback directly on window; the custom Web template forwards callback return values.",
);
assert.match(
  webGlue,
  /global_this\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/,
  "Web glue must also expose the dispatcher on globalThis for minigame business scripts.",
);
assert.match(
  webGlue,
  /game_global\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/,
  "Web glue must also expose the dispatcher on GameGlobal when the host provides it.",
);
assert.doesNotMatch(
  webGlue,
  /window\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_wrapper/,
  "Web glue must not expose JavaScriptBridge.eval's return value as the dispatcher; functions are not reliably marshalled back to GDScript.",
);
assert.doesNotMatch(
  webGlue,
  /JavaScriptBridge\.eval/,
  "Web glue must not depend on eval-installed wrappers for the commercial minigame PAPI dispatcher.",
);
assert.doesNotMatch(
  webGlue,
  /__jsbradgeDispatchJsonResult/,
  "Web glue must not depend on a side-channel result slot when the template supports callback returns.",
);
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

function assertZipEntryExists(relativePath, entryName, message) {
  const filePath = path.join(root, relativePath);
  const bytes = fs.readFileSync(filePath);
  const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let offset = 0;
  while ((offset = bytes.indexOf(signature, offset)) !== -1) {
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const fileNameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const fileName = bytes.slice(offset + 46, offset + 46 + fileNameLength).toString("utf8");
    if (fileName === entryName) {
      assert.ok(compressedSize > 0, `${message} ${entryName} compressed size is empty.`);
      assert.ok(uncompressedSize > 0, `${message} ${entryName} uncompressed size is empty.`);
      return;
    }
    offset += 46 + fileNameLength + extraLength + commentLength;
  }
  assert.fail(`${message} Missing zip entry: ${entryName}`);
}
