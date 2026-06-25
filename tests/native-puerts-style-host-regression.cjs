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
const scriptInstance = read("native/jsbradge_runtime/godot/jsbradge_script_instance.cpp");
const component = read("godot-js-bridge-demo/addons/jsbradge_runtime/js_script_component.gd");
const scene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
const smoke = read("godot-js-bridge-demo/scripts/bridge/native_target_smoke.gd");

assert.match(backendHeader, /class NativeJsBridgeDispatcher/);
assert.match(backendHeader, /set_bridge_dispatcher\(NativeJsBridgeDispatcher \*dispatcher\)/);
assert.match(runtimeHeader, /NativeJsBridgeDispatcher/);
assert.match(runtimeHeader, /NativeGodotObjectStore/);
assert.match(runtimeHeader, /JsBradgeTypedBindingRegistry/);
assert.match(runtimeSource, /dispatch_api_call/);
assert.match(runtimeSource, /get_node_or_null\(NodePath\("BridgeRuntime"\)\)/);
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-typed-binding"/);
assert.match(runtimeSource, /typed_binding_required/);
assert.match(runtimeSource, /object_store\.register_object\(handle, object, type_hint\)/);
assert.match(runtimeSource, /result\["dispatcherContract"\]\s*=\s*"native-typed-binding"/);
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
assert.match(component, /_copy_native_runtime_selection_field/);
assert.match(component, /targetEvidenceRequired/);
assert.match(component, /targetEvidenceClosed/);
assert.match(component, /targetEvidenceGate/);
assert.match(component, /targetEvidenceStatus/);
assert.match(component, /commercialSelectable/);
assert.match(component, /runtimeBackend/);
assert.match(scriptInstance, /native-runtime-selection\.json/);
assert.match(scriptInstance, /load_native_runtime_selection_options/);
assert.match(scriptInstance, /requestedEngine/);
assert.match(scriptInstance, /runtimePlatform/);
assert.match(scriptInstance, /targetEvidenceRequired/);
assert.match(scriptInstance, /targetEvidenceClosed/);
assert.match(scriptInstance, /targetEvidenceGate/);
assert.match(scriptInstance, /targetEvidenceStatus/);
assert.match(scriptInstance, /runtimeBackend/);
assert.match(scriptInstance, /runtime->call\("initialize_runtime", runtime_options\)/);
assert.match(scriptInstance, /copy_native_runtime_selection_field\(runtime_options,\s*manifest/);
assert.match(
  component,
  /register_external_object\(object_handle,\s*_target,\s*_target\.get_class\(\)\)/,
  "JsScriptComponent 必须把挂载目标注册到 JsBradgeRuntime 的 native object store。"
);
assert.match(
  component,
  /if\s+not\s+bool\(.*\.get\("ok",\s*false\)\):/,
  "JsScriptComponent 必须在 native object 注册失败时停止启动，不能继续用无效 handle 调 TS。"
);
assert.match(component, /"object": object_ref/);
assert.match(component, /manifest\["manifestPath"\]/);

assert.doesNotMatch(scene, /native_target_smoke\.gd/);
assert.doesNotMatch(scene, /NativeTargetSmoke/);
assert.match(smoke, /JSBRADGE_NATIVE_TARGET_SMOKE/);
assert.match(smoke, /jsbradge-startup-summary/);
assert.match(smoke, /jsbradge-ts-dispatch-smoke/);
assert.match(smoke, /jsbradge-typed-binding-smoke/);
assert.match(smoke, /native-typed-binding/);
assert.doesNotMatch(smoke, /papi\.node\.get/);
assert.match(smoke, /dispatcher_backend\s*!=\s*"native-typed-binding"/);
assert.doesNotMatch(
  smoke,
  /_record_mouse_button_state/,
  "native target smoke 必须走 Godot 输入事件管线，不能写 BridgeRuntime 的旧输入缓存。"
);
assert.match(smoke, /InputEventMouseButton\.new\(\)/);
assert.match(smoke, /Input\.parse_input_event\(event\)/);
assert.match(smoke, /BasketballController\.onPointerPressed/);

console.log("Native Puerts-style host regression passed.");

function read(relativePath) {
  const filePath = path.join(root, relativePath);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}
