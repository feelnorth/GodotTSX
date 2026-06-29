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
  "Web release GDExtension must expose the JsBradge runtime side module.",
);

const outputPaths = read("native/jsbradge_runtime/build/scons/output_paths.py");
assert.match(outputPaths, /platform_name\) == "web"/);
assert.match(outputPaths, /bin", "web"/);

const sconstruct = read("native/jsbradge_runtime/SConstruct");
assert.match(sconstruct, /requested_platform\s*=\s*str\(ARGUMENTS\.get\("platform", "windows"\)\)/);
assert.match(sconstruct, /requested_platform\s*==\s*"web"[\s\S]*ARGUMENTS\["threads"\]\s*=\s*"no"/);
assert.match(sconstruct, /replace_flags\(env, flag_key, \["-sSIDE_MODULE=1"\], \["-sSIDE_MODULE=2"\]\)/);
assert.match(sconstruct, /jsbradge_runtime_library_init/);
assert.match(sconstruct, /-sSUPPORT_LONGJMP='emscripten'/);
assert.match(sconstruct, /canonicalize-side-module-wasm\.cjs/);

const webRuntimeWasmPath = "godot-js-bridge-demo/addons/jsbradge_runtime/bin/web/release/jsbradge_runtime.wasm";
const webRuntimeWasm = fs.readFileSync(path.join(root, webRuntimeWasmPath));
const webRuntimeAbi = auditSideModuleAbi(webRuntimeWasm, webRuntimeWasmPath);
assert.ok(
  webRuntimeAbi.exports.includes("jsbradge_runtime_library_init"),
  "Web runtime wasm must export jsbradge_runtime_library_init.",
);
const webRuntimeStrings = webRuntimeWasm.toString("latin1");
for (const token of ["JsBradgeRuntime", "prepare_papi_dispatcher", "dispatch_api_call"]) {
  assert.ok(webRuntimeStrings.includes(token), `Web runtime wasm must contain ${token}.`);
}

const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const registerTypesSource = read("native/jsbradge_runtime/godot/register_types.cpp");
assert.match(runtimeHeader, /prepare_papi_dispatcher/);
assert.match(runtimeSource, /JsBradgeRuntime::prepare_papi_dispatcher/);
assert.match(runtimeHeader, /ensure_web_papi_dispatcher/);
assert.match(runtimeHeader, /emit_web_ts_lifecycle_event/);
assert.match(runtimeSource, /JsBradgeRuntime::emit_web_ts_lifecycle_event/);
assert.match(
  runtimeSource,
  /void\s+JsBradgeRuntime::_ready\(\)\s*\{[\s\S]*register_builtin_typed_objects\(\);[\s\S]*ensure_web_papi_dispatcher\(\);[\s\S]*\}/,
  "Web self-hosted dispatcher must register built-in typed singletons without metadata lifecycle scanning.",
);
assert.doesNotMatch(runtimeHeader, /web_ts_lifecycle_records/);
assert.doesNotMatch(runtimeHeader, /scan_web_ts_lifecycle_anchors/);
assert.doesNotMatch(runtimeSource, /JsBradgeRuntime::scan_web_ts_lifecycle_anchors/);
assert.doesNotMatch(runtimeSource, /jsbradge_script_path/);
assert.match(runtimeSource, /godot\.behaviour\.start/);
assert.match(runtimeSource, /godot\.behaviour\.update/);
assert.match(runtimeSource, /godot\.behaviour\.dispose/);
assert.match(runtimeSource, /JsBradgeRuntime::register_ts_instance/);
assert.match(runtimeSource, /JsBradgeRuntime::call_typed_lifecycle/);
assert.match(runtimeSource, /__jsbradgeReceiveGodotEvent/);
assert.match(runtimeSource, /__jsbradgeDispatchJson/);
assert.match(runtimeHeader, /register_external_object/);
assert.match(runtimeSource, /JsBradgeRuntime::register_external_object/);
assert.match(runtimeSource, /web-wasm-typed-abi/);
assert.match(runtimeSource, /jsbradge-typed-abi-v1/);
assert.doesNotMatch(
  registerTypesSource,
  /#if\s+defined\(WEB_ENABLED\)[\s\S]*return\s+false;[\s\S]*#else[\s\S]*return\s+true;[\s\S]*#endif/,
  "Web must not disable JsBradge TS ScriptLanguage/ResourceLoader services.",
);
assert.match(registerTypesSource, /ClassDB::register_class<JsBradgeScript>\(\);/);
assert.match(registerTypesSource, /ClassDB::register_class<JsBradgeScriptLanguage>\(\);/);
assert.match(registerTypesSource, /ClassDB::register_class<JsBradgeScriptResourceLoader>\(\);/);
assert.match(registerTypesSource, /ResourceLoader::get_singleton\(\)->add_resource_format_loader\(jsbradge_script_resource_loader\);/);
assert.match(registerTypesSource, /JsBradgeScriptLanguage::get_or_create_singleton\(\);/);

const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
assert.match(exportPresets, /variant\/extensions_support=true/);
assert.match(exportPresets, /custom_template\/release="res:\/\/export_templates\/web_dlink_nothreads_release\.zip"/);
assertZipEntryExists(
  "godot-js-bridge-demo/export_templates/web_dlink_nothreads_release.zip",
  "godot.side.wasm",
  "Web dlink custom template must include Godot side module support.",
);
assert.doesNotMatch(exportPresets, /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/);

assert.equal(
  fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn")),
  false,
  "Commercial Web/mini-game export must not keep a separate basketball_demo_web scene.",
);
const singleBasketballScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
assert.match(singleBasketballScene, /type="JsBradgeRuntime"/);
assert.match(singleBasketballScene, /type="Script" path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"/);
assert.match(singleBasketballScene, /\[node name="BasketballRuntimeService" type="Node3D" parent="\."\][\s\S]*script = ExtResource\("1_ts_game"\)/);
assert.doesNotMatch(singleBasketballScene, /metadata\/jsbradge_/);
assert.doesNotMatch(singleBasketballScene, /JsBradgeBasketballRuntimeService|ball_spawn_point_path|prescore_trigger_path|scored_trigger_path/);
assert.doesNotMatch(singleBasketballScene, /name="BridgeRuntime"/);
assert.doesNotMatch(singleBasketballScene, /bridge_runtime\.gd/);
assert.doesNotMatch(singleBasketballScene, /web_papi_dispatcher\.gd|js_behaviour_host\.gd|basketball_game_manager\.gd|editor_ts_host_client\.gd/);
assert.doesNotMatch(singleBasketballScene, /dispatcher_backend\s*=\s*"web-wasm-cpp"/);

const webGlue = read("godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd");
assert.match(webGlue, /dispatcher_backend\s*:=\s*"web-wasm-typed-abi"/);
assert.match(webGlue, /prepare_papi_dispatcher/);
assert.match(webGlue, /__jsbradgeDispatchJson/);
assert.match(webGlue, /window\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/);
assert.match(webGlue, /global_this\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/);
assert.match(webGlue, /game_global\["__jsbradgeDispatchJson"\]\s*=\s*_web_dispatch_callback/);
assert.match(webGlue, /func _get_web_event_receiver\(\):/);
assert.match(webGlue, /"__jsbradgeReceiveGodotEvent"/);
assert.match(webGlue, /for root in \[window, global_this, game_global\]:/);
assert.match(webGlue, /receiver_root\.__jsbradgeReceiveGodotEvent\(event_json\)/);
assert.match(webGlue, /dispatch_api_call/);
assert.doesNotMatch(webGlue, /WebPapiDispatcher\.input_api/);
assert.doesNotMatch(webGlue, /JavaScriptBridge\.eval/);
assert.doesNotMatch(webGlue, /__jsbradgeDispatchJsonResult/);
assert.doesNotMatch(webGlue, /initialize_runtime|load_bundle_manifest/);

for (const file of [
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  "mini-game-host/shared-sdk/commercial-manifest.js",
]) {
  const source = read(file);
  assert.match(source, /web-wasm-typed-abi/, `${file} must record web-wasm-typed-abi dispatcher evidence.`);
  assert.doesNotMatch(source, /jsbradge-papi-dispatch-v1/, `${file} must not use the legacy PAPI dispatcher contract.`);
}

console.log("Web/WASM typed ABI dispatcher regression passed.");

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
