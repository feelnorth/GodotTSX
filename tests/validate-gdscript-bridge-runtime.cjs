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
  "_record_mouse_button_state",
  "_record_key_state",
  "_record_touch_state",
  "_consume_touch_count",
  "_get_touch_position",
  "_get_touch_positions",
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
assert.match(bridgeRuntime, /BridgeRuntime\.web_dispatcher_skipped_non_web/);
assert.doesNotMatch(bridgeRuntime, /BridgeRuntime\.web_window_missing/);
assert.match(bridgeRuntime, /_api_handles\["Input"\]\s*=\s*Input/);
assert.match(bridgeRuntime, /_api_handles\["Engine"\]\s*=\s*Engine/);
assert.match(bridgeRuntime, /if handle == "Input":[\s\S]*?return Input/);
assert.match(bridgeRuntime, /if handle == "Engine":[\s\S]*?return Engine/);
assert.match(bridgeRuntime, /_input_mouse_down_buttons\[button\]\s*=\s*int\(_input_mouse_down_buttons\.get\(button,\s*0\)\)\s*\+\s*1/);
assert.match(bridgeRuntime, /_input_mouse_up_buttons\[button\]\s*=\s*int\(_input_mouse_up_buttons\.get\(button,\s*0\)\)\s*\+\s*1/);
assert.match(bridgeRuntime, /var _input_key_down_events: Dictionary = \{\}/);
assert.match(bridgeRuntime, /var _input_key_up_events: Dictionary = \{\}/);
assert.match(bridgeRuntime, /var _input_mouse_position := Vector2\.ZERO/);
assert.match(bridgeRuntime, /var _input_touch_positions: Dictionary = \{\}/);
assert.match(bridgeRuntime, /event is InputEventKey/);
assert.match(bridgeRuntime, /_record_key_state\(int\(key_event\.keycode\), int\(key_event\.physical_keycode\), key_event\.pressed\)/);
assert.match(bridgeRuntime, /var _input_touch_start_edges := 0/);
assert.match(bridgeRuntime, /_input_touch_start_edges \+= 1/);
assert.match(bridgeRuntime, /_input_touch_positions\[touch_index\]\s*=\s*position/);
assert.doesNotMatch(bridgeRuntime, /BridgeRuntime\.input_event/);
assert.doesNotMatch(bridgeRuntime, /BridgeRuntime\.input_api/);
assert.doesNotMatch(bridgeRuntime, /func _emit_input_probe_state/);
assert.doesNotMatch(bridgeRuntime, /func _describe_input_event/);
assert.match(bridgeRuntime, /"get_touch_count":[\s\S]*?_consume_touch_count\(\)/);
assert.match(bridgeRuntime, /"get_touch_position":[\s\S]*?_get_touch_position\(int\(args\[0\]\)\)/);
assert.match(bridgeRuntime, /"get_touch_positions":[\s\S]*?_get_touch_positions\(\)/);
assert.match(bridgeRuntime, /"get_mouse_position":[\s\S]*?_input_mouse_position/);
assert.match(bridgeRuntime, /"get_key_down":[\s\S]*?_consume_input_edge\(_input_key_down_events, int\(args\[0\]\)\)/);
assert.match(bridgeRuntime, /"get_key_up":[\s\S]*?_consume_input_edge\(_input_key_up_events, int\(args\[0\]\)\)/);
assert.match(bridgeRuntime, /"is_key_pressed":[\s\S]*?Input\.is_key_pressed\(int\(args\[0\]\)\)/);
assert.match(bridgeRuntime, /"is_physical_key_pressed":[\s\S]*?Input\.is_physical_key_pressed\(int\(args\[0\]\)\)/);
assert.match(bridgeRuntime, /func _consume_touch_count\(\) -> int:[\s\S]*?if _input_touches\.size\(\) > 0:[\s\S]*?_input_touch_start_edges = 0[\s\S]*?return _input_touches\.size\(\)[\s\S]*?if _input_touch_start_edges > 0:[\s\S]*?_input_touch_start_edges -= 1[\s\S]*?return 1[\s\S]*?return 0/);
assert.match(bridgeRuntime, /func _get_touch_position\(touch_index: int\) -> Vector2:[\s\S]*?return _input_touch_positions\.get\(touch_index, Vector2\.ZERO\)/);
assert.match(bridgeRuntime, /func _get_touch_positions\(\) -> Array:[\s\S]*?_input_touches\.keys\(\)/);
assert.doesNotMatch(bridgeRuntime, /_clear_input_edges_before\(Engine\.get_process_frames\(\)\)/);
assert.doesNotMatch(bridgeRuntime, /minigame_input|__jsbradgeMiniGameInputDispatch|__jsbradge_minigame_input/);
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
