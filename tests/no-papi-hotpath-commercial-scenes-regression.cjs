#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const commercialScenes = [
  "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn",
  "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn",
];

for (const scene of commercialScenes) {
  const text = fs.readFileSync(path.join(root, scene), "utf8");
  assert.doesNotMatch(text, /web_papi_dispatcher\.gd|bridge_runtime\.gd|js_behaviour_host\.gd/i, `${scene} must not mount GDScript PAPI hot path`);
}

for (const file of [
  "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd",
  "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd",
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /shoot_ball|record_score|record_prescore|linear_velocity/, `${file} must not contain basketball business shortcut`);
}

console.log("No PAPI hotpath commercial scene regression passed.");
