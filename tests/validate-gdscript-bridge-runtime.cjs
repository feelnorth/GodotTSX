const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const bridgeRuntime = read("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd");
const headlessValidation = read("godot-js-bridge-demo/tests/headless_bridge_validation.gd");
const mainScene = read("godot-js-bridge-demo/scenes/main.tscn");

for (const commandName of ["api_call", "api_batch"]) {
  assert.match(bridgeRuntime, new RegExp(`\"${commandName}\"`), `Missing command handler: ${commandName}`);
}

for (const functionName of [
  "dispatch",
  "dispatch_json",
  "_register_web_dispatcher",
  "_on_web_dispatch_json",
  "get_state_snapshot",
  "_handle_api_call",
  "_handle_api_batch",
  "_api_node_get",
  "_api_node_create",
  "_api_papi_class_create",
  "_api_object_set",
  "_api_object_get",
  "_api_object_call",
  "_api_object_release",
  "_api_object_is_valid",
  "_api_resource_load",
  "_api_scene_instantiate",
  "_api_scene_change_to_file",
  "_api_scene_reload_current",
  "_api_singleton_get",
  "_api_signal_connect",
  "_api_signal_disconnect",
  "_decode_variant",
  "_encode_variant",
  "_apply_scene_state",
  "_fail",
]) {
  assert.match(bridgeRuntime, new RegExp(`func ${functionName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\(`), `Missing function: ${functionName}`);
}

assert.match(bridgeRuntime, /JavaScriptBridge/);
assert.match(bridgeRuntime, /create_callback/);
assert.match(bridgeRuntime, /__jsbradgeDispatchJson/);
assert.match(bridgeRuntime, /window\["__jsbradgeDispatchJson"\]\s*=/);
assert.doesNotMatch(bridgeRuntime, /JavaScriptBridge\.eval/);
assert.doesNotMatch(bridgeRuntime, /window\.set\(/);

for (const errorCode of [
  "missing_type",
  "missing_payload",
  "payload_must_be_dictionary",
  "unknown_command",
  "invalid_json",
  "missing_api_operation",
  "api_params_must_be_dictionary",
  "unknown_api_operation",
  "object_handle_not_found",
  "missing_property",
  "property_not_found",
  "missing_method",
  "method_not_found",
  "singleton_not_found",
  "packed_scene_not_found",
]) {
  assert.match(bridgeRuntime, new RegExp(`\"${errorCode}\"`), `Missing error code: ${errorCode}`);
}

for (const diagnosticToken of ["errorCode", "details", "get_stack", "_api_error_context"]) {
  assert.match(bridgeRuntime, new RegExp(diagnosticToken), `Missing diagnostic token: ${diagnosticToken}`);
}

for (const variantType of [
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Projection",
  "RID",
  "Callable",
  "Signal",
]) {
  assert.match(bridgeRuntime, new RegExp(`\"${variantType}\"`), `Missing Variant codec: ${variantType}`);
}

for (const operation of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.node.get_tree",
  "papi.class.create",
  "papi.object.set",
  "papi.object.get",
  "papi.object.call",
  "papi.object.release",
  "papi.object.is_valid",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.singleton.get",
  "papi.signal.connect",
  "papi.signal.disconnect",
]) {
  assert.match(bridgeRuntime, new RegExp(`\"${operation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\"`), `Missing PAPI operation: ${operation}`);
}

assert.match(bridgeRuntime, /api_batch/);
assert.match(headlessValidation, /bridge_commercial_api_matrix/);

assert.match(mainScene, /name="Player" type="ColorRect"/);
assert.match(mainScene, /player_path = NodePath\("\.\.\/Player"\)/);
assert.match(mainScene, /status_label_path = NodePath\("\.\.\/StatusLabel"\)/);
assert.match(mainScene, /log_label_path = NodePath\("\.\.\/LogLabel"\)/);

console.log("GDScript bridge runtime validation passed.");
