#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const requireFromRoot = createRequire(path.join(root, "package.json"));
const { buildMiniGameJsResources } = requireFromRoot("./tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const gameManager = read("sample-game/basketball/JSGameManager.ts");
assert.match(gameManager, /from ["']godottsx\/godot["']/);
for (const token of ["GodotTypedApi", "wrapObject(RigidBody3D", "wrapObject(Node3D", "Vector3", "applyCentralImpulse", "addChild"]) {
  assert.ok(gameManager.includes(token), `JSGameManager.ts must use ${token}`);
}
assert.doesNotMatch(gameManager, /shoot_ball|basketball_manager/);
assert.doesNotMatch(gameManager, /\.(?:typedObjectHandle|objectHandle|handle)\b/);

const ballBehaviour = read("sample-game/basketball/JSBallBehaviour.ts");
assert.match(ballBehaviour, /from ["']godottsx\/godot["']/);
assert.doesNotMatch(ballBehaviour, /record_score|record_prescore/);

const entry = read("sample-game/basketball/entry.ts");
assert.match(entry, /from ["']godottsx\/godot["']/);

const outputDir = path.join(root, ".generated-checks", "godot-ts-basketball-generic-api");
fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({
  root,
  sourceDir: "sample-game/basketball",
  outputDir,
  commercial: true,
});
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

for (const resource of [
  "entry.js",
  "JSGameManager.js",
  "JSBallBehaviour.js",
  "godottsx/godot.js",
  "node_modules/godottsx/godot.js",
  "godottsx/godot-typed-api.js",
  "godottsx/behaviour-runtime.js",
  "godottsx/worker-runtime.js",
  "godottsx/async-module-loader.js",
  "godottsx/generated/godot.typed.generated.js",
]) {
  assert.ok(fs.existsSync(path.join(outputDir, resource)), `Missing generic Godot API resource: ${resource}`);
}

for (const resource of ["entry.js", "JSGameManager.js", "JSBallBehaviour.js"]) {
  const text = fs.readFileSync(path.join(outputDir, resource), "utf8");
  assert.match(text, /require\(["']godottsx\/godot["']\)/, `${resource} 必须保留业务源码中的 godottsx/godot 模块请求。`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(outputDir, "godottsx.minigame-resources.json"), "utf8"));
for (const resource of [
  "godottsx/godot.js",
  "node_modules/godottsx/godot.js",
  "godottsx/worker-runtime.js",
  "godottsx/async-module-loader.js",
  "godottsx/generated/godot.typed.generated.js",
]) {
  assert.ok(manifest.resources.includes(resource), `Mini-game resource manifest must include ${resource}.`);
}

const builtEntry = require(path.join(outputDir, "entry.js"));
assert.equal(typeof builtEntry.createGodotJsBehaviourHost, "function");
assert.equal(typeof builtEntry.JSGameManager, "function");
assert.equal(typeof builtEntry.JSBallBehaviour, "function");

const registerTypes = read("native/godottsx_runtime/godot/register_types.cpp");
const runtimeSources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
assert.doesNotMatch(registerTypes + runtimeSources, /GodotTSXBasketballRuntimeService|basketball_runtime_service/);

for (const scene of ["godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"]) {
  const text = read(scene);
  assert.doesNotMatch(text, /GodotTSXBasketballRuntimeService/);
  assert.match(text, /BasketballGameManager\.ts|godottsx_script/);
}

const optionalWebScene = "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn";
if (fs.existsSync(path.join(root, optionalWebScene))) {
  const text = read(optionalWebScene);
  assert.doesNotMatch(text, /GodotTSXBasketballRuntimeService/);
  assert.match(text, /BasketballGameManager\.ts|godottsx_script/);
}

console.log("Godot TS basketball generic API regression passed.");
