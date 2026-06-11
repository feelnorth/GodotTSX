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
  "Web release GDExtension must expose the JsBradge runtime side module.",
);

const outputPaths = read("native/jsbradge_runtime/build/scons/output_paths.py");
assert.match(outputPaths, /platform_name\) == "web"/, "SCons output paths must have an explicit web target.");
assert.match(outputPaths, /bin", "web"/, "Web runtime output must live under addons/jsbradge_runtime/bin/web.");

const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
assert.match(runtimeHeader, /prepare_papi_dispatcher/, "Runtime must expose dispatcher-only initialization for mini-games.");
assert.match(runtimeSource, /JsBradgeRuntime::prepare_papi_dispatcher/, "Dispatcher-only initialization must be implemented in C++.");
assert.match(runtimeHeader, /register_external_object/, "Runtime must let Web glue register Godot objects into the C++ object store.");
assert.match(runtimeSource, /JsBradgeRuntime::register_external_object/, "External object registration must enter NativeGodotPapiDispatcher.");

const dispatcherHeader = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.h");
const dispatcherSource = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp");
assert.match(dispatcherHeader, /register_external_object/, "Native dispatcher must expose external object registration.");
assert.match(dispatcherSource, /NativeGodotPapiDispatcher::register_external_object/, "External objects must be stored by the native dispatcher.");
assert.match(dispatcherHeader, /record_input_event/, "Native dispatcher must own mini-game input edge capture.");
for (const token of [
  "get_mouse_button_down",
  "get_mouse_button_up",
  "get_touch_count",
  "Input::get_singleton",
]) {
  assert.match(dispatcherSource, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `Native dispatcher must implement ${token}.`);
}

const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
assert.match(exportPresets, /variant\/extensions_support=true/, "Web export must enable GDExtension support.");
assert.match(
  exportPresets,
  /custom_template\/release="res:\/\/export_templates\/web_dlink_nothreads_release\.zip"/,
  "Web export must use a dlink-capable custom template for Web GDExtension.",
);
assert.doesNotMatch(
  exportPresets,
  /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/,
  "Web export must not exclude the JsBradge GDExtension manifest.",
);

const webScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn");
assert.match(webScene, /type="JsBradgeRuntime"/, "Web basketball scene must include the native C++ runtime node.");
assert.match(webScene, /web_papi_dispatcher\.gd/, "Web basketball scene must install the Web PAPI dispatcher glue.");
assert.match(webScene, /bridge_runtime_path = NodePath\("\.\.\/WebPapiDispatcher"\)/, "TS behaviour host must register objects through the C++ dispatcher glue.");
assert.doesNotMatch(webScene, /name="BridgeRuntime"/, "Web basketball scene must not use BridgeRuntime.gd as its PAPI dispatcher.");
assert.doesNotMatch(webScene, /bridge_runtime\.gd/, "Web basketball scene must not load the GDScript PAPI dispatcher.");

const webGlue = read("godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd");
assert.match(webGlue, /prepare_papi_dispatcher/, "Web glue must prepare C++ dispatcher without starting an embedded JS engine.");
assert.match(webGlue, /__jsbradgeDispatchJson/, "Web glue must expose the JSVM -> Godot dispatch function.");
assert.match(webGlue, /dispatch_api_call/, "Web glue must forward api_call into C++ dispatch_api_call.");
assert.doesNotMatch(webGlue, /initialize_runtime|load_bundle_manifest/, "Web glue must not start embedded QuickJS/V8/JSC for mini-game business TS.");

for (const file of [
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  "mini-game-host/shared-sdk/commercial-manifest.js",
]) {
  const source = read(file);
  assert.match(source, /web-wasm-cpp/, `${file} must record web-wasm-cpp dispatcher evidence.`);
}

console.log("Web WASM C++ dispatcher regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}
