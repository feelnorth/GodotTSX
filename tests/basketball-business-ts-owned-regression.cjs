#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const jsGameManager = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSGameManager.ts"), "utf8");
const jsBallBehaviour = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSBallBehaviour.ts"), "utf8");
const gdManager = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd"), "utf8");

for (const required of ["async Update", "async shootBall", "async spawnBall", "setTimeout", "power"]) {
  assert.ok(jsGameManager.includes(required), `JSGameManager.ts must own ${required}`);
}
for (const required of ["OnTriggerEnter", "record_prescore", "record_score"]) {
  assert.ok(jsBallBehaviour.includes(required), `JSBallBehaviour.ts must own ${required}`);
}

assert.doesNotMatch(gdManager, /func _input\(/, "commercial basketball manager must not own input");
assert.doesNotMatch(gdManager, /func release_press\(/, "commercial basketball manager must not own release power");
assert.doesNotMatch(gdManager, /func shoot_ball\(/, "commercial basketball manager must not own shooting");
assert.doesNotMatch(gdManager, /_respawn_remaining_sec/, "commercial basketball manager must not own respawn timing");
assert.doesNotMatch(gdManager, /func spawn_ball\(/, "GDScript must not own ball spawning in commercial runtime");
assert.doesNotMatch(gdManager, /func get_shot_velocity\(/, "GDScript must not own shot velocity in commercial runtime");
assert.doesNotMatch(gdManager, /func record_score\(/, "GDScript must not own score mutation in commercial runtime");

console.log("Basketball business TS ownership regression passed.");
