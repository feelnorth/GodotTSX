#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const jsGameManager = fs.readFileSync(path.join(root, "sample-game/basketball/JSGameManager.ts"), "utf8");
const jsBallBehaviour = fs.readFileSync(path.join(root, "sample-game/basketball/JSBallBehaviour.ts"), "utf8");
const godotFacade = fs.readFileSync(path.join(root, "sample-game/basketball/godottsx/godot.d.ts"), "utf8");
const gdManagerPath = path.join(root, "godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd");
const nativeScene = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");

for (const required of ["_process()", "async shootBall", "async spawnBall", "setTimeout", "power"]) {
  assert.ok(jsGameManager.includes(required), `JSGameManager.ts must own ${required}`);
}
for (const required of ["listenSignal", '"body_entered"', "PrescoreTrigger", "ScoredTrigger", "recordPrescore", "recordScore"]) {
  assert.ok(jsBallBehaviour.includes(required), `JSBallBehaviour.ts must own ${required}`);
}
for (const required of ["ResourceLoader", "PackedScene", "instantiate", "addChild", "applyCentralImpulse"]) {
  assert.ok(
    jsGameManager.includes(required) || godotFacade.includes(required),
    `Basketball TS sample must use generic Godot typed API for ${required}`,
  );
}

for (const [label, source] of [
  ["JSGameManager.ts", jsGameManager],
  ["JSBallBehaviour.ts", jsBallBehaviour],
  ["godottsx/godot.d.ts", godotFacade],
]) {
  assert.doesNotMatch(source, /spawn_ball|get_shot_velocity|record_prescore|record_score/, `${label} must not call basketball C++ helper methods`);
  assert.doesNotMatch(source, /TYPED_METHOD_BASKETBALL/, `${label} must not define basketball typed method ids`);
}

assert.doesNotMatch(nativeScene, /GodotTSXBasketballRuntimeService/, "basketball_demo.tscn must not depend on a game-specific C++ runtime service");
assert.match(
  nativeScene,
  /type="Node3D"[\s\S]*script = ExtResource\("1_ts_game"\)/,
  "basketball_demo.tscn must mount the TS script on a regular Godot node",
);
assert.match(
  nativeScene,
  /type="Script" path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"/,
  "basketball_demo.tscn must expose a direct TS Script resource for all platforms",
);
assert.doesNotMatch(
  nativeScene,
  /metadata\/godottsx_/,
  "basketball_demo.tscn must not use metadata as a gameplay script substitute",
);
assert.equal(fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn")), false);

assert.equal(fs.existsSync(gdManagerPath), false, "commercial basketball must not keep a dev-only GDScript manager file");

console.log("Basketball business TS ownership regression passed.");
