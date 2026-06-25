#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const webScene = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn"),
  "utf8",
);
assert.doesNotMatch(webScene, /\.gd"/, "web commercial release scene must not mount GDScript");
assert.match(webScene, /type="Node3D"/);

const typedAbi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
assert.match(typedAbi, /registerCommercialSceneObject/);
assert.match(typedAbi, /dispatchTypedBasketballCommand/);
assert.doesNotMatch(
  typedAbi,
  /shoot_ball|record_score|record_prescore/,
  "host typed ABI must not implement basketball business shortcuts",
);

console.log("Web commercial gdscript-free runtime regression passed.");
