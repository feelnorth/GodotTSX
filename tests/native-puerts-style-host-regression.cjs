#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const backendHeader = read("native/jsbradge_runtime/include/jsbradge/native_js_runtime_backend.h");
const quickjsSource = read("native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp");
const quickjsHeader = read("native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h");
const v8Source = read("native/jsbradge_runtime/backends/v8/v8_runtime.cpp");
const v8Header = read("native/jsbradge_runtime/backends/v8/v8_runtime.h");
const component = read("godot-js-bridge-demo/addons/jsbradge_runtime/js_script_component.gd");
const scene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
const smoke = read("godot-js-bridge-demo/scripts/bridge/native_target_smoke.gd");

assert.match(backendHeader, /class NativeJsBridgeDispatcher/);
assert.match(backendHeader, /set_bridge_dispatcher\(NativeJsBridgeDispatcher \*dispatcher\)/);
assert.match(runtimeHeader, /NativeJsBridgeDispatcher/);
assert.match(runtimeHeader, /NativeGodotPapiDispatcher/);
assert.match(runtimeSource, /dispatch_api_call/);
assert.match(runtimeSource, /get_node_or_null\(NodePath\("BridgeRuntime"\)\)/);
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-cpp"/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /BridgeRuntime\.dispatch is unavailable for gd-reference dispatcher mode/);
assert.match(runtimeSource, /__jsbradgeNativeInstallCommonJsBundle/);
assert.match(runtimeSource, /createGodotJsBehaviourHost/);
assert.match(runtimeSource, /__jsbradgeNativeBridgeCallJson/);
assert.match(runtimeSource, /__jsbradgeNativeBehaviourHost/);
assert.match(runtimeSource, /Promise/);

assert.match(quickjsHeader, /set_bridge_dispatcher/);
assert.match(quickjsSource, /jsbradge_quickjs_bridge_call_json/);
assert.match(quickjsSource, /JS_SetContextOpaque\(context, this\)/);
assert.match(quickjsSource, /JS_ExecutePendingJob/);

assert.match(v8Header, /set_bridge_dispatcher/);
assert.match(v8Source, /jsbradge_v8_bridge_call_json/);
assert.match(v8Source, /PerformMicrotaskCheckpoint/);

assert.match(component, /native-runtime-selection\.json/);
assert.match(component, /requestedEngine/);
assert.match(component, /runtimePlatform/);
assert.match(component, /"object": _make_object_ref/);
assert.match(component, /manifest\["manifestPath"\]/);

assert.match(scene, /native_target_smoke\.gd/);
assert.match(scene, /NativeTargetSmoke/);
assert.match(smoke, /JSBRADGE_NATIVE_TARGET_SMOKE/);
assert.match(smoke, /jsbradge-startup-summary/);
assert.match(smoke, /jsbradge-ts-dispatch-smoke/);
assert.match(smoke, /jsbradge-papi-dispatch-smoke/);
assert.match(smoke, /dispatcherBackend=native-cpp/);
assert.match(smoke, /BasketballController\.onPointerPressed/);

console.log("Native Puerts-style host regression passed.");

function read(relativePath) {
  const filePath = path.join(root, relativePath);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}
