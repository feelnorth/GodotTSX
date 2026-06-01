const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const componentPath = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "js_script_component.gd");
const hostPath = path.join(root, "godot-js-bridge-demo", "scripts", "bridge", "js_behaviour_host.gd");

const component = fs.readFileSync(componentPath, "utf8");
assert.match(component, /class_name JsScriptComponent/);
assert.match(component, /@export var bundle_manifest_path/);
assert.match(component, /@export var js_class_name/);
assert.match(component, /@export var runtime_path/);
assert.match(component, /func _ready\(\)/);
assert.match(component, /dispatch_behaviour_event/);

const host = fs.readFileSync(hostPath, "utf8");
assert.match(host, /editor_ts_host_client_path/);
assert.match(host, /runtime_backend_path/);
assert.match(host, /native-embedded|runtime_backend/);
assert.doesNotMatch(host, /shoot_ball|record_score|record_prescore/);

console.log("JS script component regression passed.");
