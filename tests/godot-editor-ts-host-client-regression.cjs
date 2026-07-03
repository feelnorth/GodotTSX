#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const clientSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd"), "utf8");
const bridgeSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"), "utf8");
const sceneSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.match(clientSource, /class_name EditorTsHostClient/);
assert.match(clientSource, /StreamPeerTCP/);
assert.match(clientSource, /send_behaviour_event/);
assert.match(clientSource, /api_call/);
assert.match(clientSource, /api_result/);
assert.match(clientSource, /runtime_log/);
assert.match(clientSource, /fatal/);
assert.match(bridgeSource, /editor_ts_host_client_path/);
assert.match(bridgeSource, /get_editor_ts_host_snapshot/);

assert.match(
  clientSource,
  /signal runtime_log\(level: String, event: String, detail: Variant\)|signal runtime_log\(level: String, event: String, detail\)/,
  "runtime_log signal must preserve arbitrary protocol detail values.",
);
assert.doesNotMatch(
  clientSource,
  /payload\.get\("detail", \{\}\)\s+if\s+typeof\(payload\.get\("detail", \{\}\)\)\s*==\s*TYPE_DICTIONARY\s+else\s+\{\}/,
  "runtime_log must not replace non-Dictionary detail values with an empty Dictionary.",
);
assert.match(
  clientSource,
  /signal fatal_error\(message: String, detail: Variant\)|signal fatal_error\(message: String, detail\)/,
  "fatal_error signal must preserve arbitrary protocol detail values.",
);
assert.match(clientSource, /response_payload\["requestId"\]\s*=\s*request_id/, "api_result payload must include requestId.");
assert.match(clientSource, /"ok":\s*false/, "api_result failure payload must include ok=false.");
assert.match(clientSource, /"error":\s*"bridge_runtime_missing"/, "api_result failure payload must include error.");
assert.match(clientSource, /"errorCode":\s*"bridge_runtime_missing"/, "api_result failure payload must include errorCode.");
assert.match(clientSource, /"details":\s*\{\}/, "api_result failure payload must include details.");

assert.match(
  clientSource,
  /@export var auto_connect\s*:=\s*false/,
  "EditorTsHostClient must default to auto_connect=false when used as a NodeDevBackend tool.",
);
assert.match(
  sceneSource,
  /\[node name="BasketballRuntimeService" type="Node3D" parent="\."\][\s\S]*?script = ExtResource\("1_ts_game"\)/,
  "basketball scene must use the commercial TS script slot.",
);
assert.doesNotMatch(
  sceneSource,
  /EditorTsHostClient|editor_ts_host_client\.gd|BridgeRuntime|js_behaviour_host\.gd|JSGameManagerHost/,
  "basketball commercial scene must not reintroduce the legacy GDScript editor TS host path.",
);
assert.doesNotMatch(
  bridgeSource,
  /Basketball|basketball|shoot_ball|record_score|record_prescore/,
  "BridgeRuntime editor TS host snapshot must remain game-agnostic.",
);

assert.match(packageJson.scripts["test:gdscript-bridge"], /test:godot-editor-ts-host-client/, "Godot editor TS host client regression must run in the GDScript bridge parent script.");

console.log("Godot Editor TS Host client static regression passed.");
