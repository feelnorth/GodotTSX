#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const webScene = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"),
  "utf8",
);
assert.doesNotMatch(webScene, /\.gd"/, "web commercial release scene must not mount GDScript");
assert.match(
  webScene,
  /type="Script" path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"|script = ExtResource\("1_ts_game"\)/,
  "web commercial release scene must use the same direct TS Script resource as native/editor",
);
assert.doesNotMatch(webScene, /metadata\/jsbradge_/);
assert.match(webScene, /type="Node3D"/);
assert.equal(fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn")), false);

const typedAbi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
assert.match(typedAbi, /registerCommercialSceneObject/);
assert.match(typedAbi, /dispatchTypedSceneCommand/);
assert.doesNotMatch(typedAbi, /dispatchTypedBasketballCommand/);
assert.doesNotMatch(
  typedAbi,
  /shoot_ball|record_score|record_prescore|spawn_ball|get_shot_velocity/,
  "host typed ABI must not implement basketball business shortcuts",
);

console.log("Web commercial gdscript-free runtime regression passed.");
