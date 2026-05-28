#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const clientSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd"), "utf8");
const bridgeSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"), "utf8");
const sceneSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");

assert.match(clientSource, /class_name EditorTsHostClient/);
assert.match(clientSource, /StreamPeerTCP/);
assert.match(clientSource, /send_behaviour_event/);
assert.match(clientSource, /api_call/);
assert.match(clientSource, /api_result/);
assert.match(clientSource, /runtime_log/);
assert.match(clientSource, /fatal/);
assert.match(bridgeSource, /editor_ts_host_client_path/);
assert.match(bridgeSource, /get_editor_ts_host_snapshot/);
assert.match(sceneSource, /EditorTsHostClient/);

console.log("Godot Editor TS Host client static regression passed.");
