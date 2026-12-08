#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

require("./v8-module-source-data-regression.cjs").run({ compile: false });

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const behaviour = read("js-core/behaviour-runtime.ts");
const runtime = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const language = read("native/godottsx_runtime/godot/godottsx_script_language.cpp");
const fixture = read("godot-js-bridge-demo/tests/headless_windows_v8_commonjs_script_instance_lifecycle_validation.gd");
const runner = read("tools/windows-v8-runtime-validation/run-commonjs-script-instance-lifecycle.cjs");

assert.match(behaviour, /methodId === 5[\s\S]*status:\s*"exited_tree"/u);
assert.doesNotMatch(
  behaviour.match(/if \(methodId === 5\)[\s\S]*?\n\s*\}/u)?.[0] || "",
  /destroyBehaviour|instances\.delete/u,
);
assert.match(behaviour, /unregisterTypedInstance[\s\S]*return this\.unregisterNativeTypedInstance\(handle\)/u);
assert.match(behaviour, /registered\.timers\.suspend\(\);[\s\S]*registered\.instance\[cleanupHook\]\?\.\(\)/u);
assert.match(runtime, /methodId === 5 \? '_exit_tree'/u);
assert.match(runtime, /methodId === 5 \? 'exitTree'/u);
assert.doesNotMatch(runtime, /methodId === 5 \? 'dispose'/u);
assert.match(behaviour, /methodId === 7[\s\S]*?gdclassHooks\.notification/u);
assert.match(runtime, /typeof instance\.dispose === 'function'/u);
assert.match(language, /entry\["name"\]\s*=\s*name/u);
assert.match(language, /entry\["value"\]\s*=\s*value/u);
assert.doesNotMatch(language, /constants\["GODOTTSX_SCRIPT_LANGUAGE_VERSION"\]/u);

for (const marker of [
  "engine-typed-host-required",
  "JSGameManager",
  "JSBallBehaviour",
  "basketball-ts-manager-exit-tree",
  "basketball-ts-manager-destroyed",
  "reload_bundle",
  "initialPayloadStoreTotal",
  "finalPayloadStoreTotal",
  "releasedPayloadStoreCount",
  "windows_v8_commonjs_script_instance_lifecycle_validation_passed",
]) {
  assert.match(fixture, new RegExp(marker, "u"), `动态 fixture 缺少 ${marker}`);
}
assert.doesNotMatch(
  `${fixture}\n${runner}`,
  /(?:initial|final|released)ObjectStore/u,
  "CommonJS 生命周期契约不得恢复已经退出的 Object Store 字段名",
);
for (const marker of [
  "assertNativeRuntimeArtifactFresh",
  "createWindowsV8BuildDescriptor",
  "build: runtimeEvidence.provenance.build",
  "sourceFingerprint",
  "inputFingerprint",
  "worktreeStatusSha256",
  "buildMiniGameJsResources",
  "node_modules/godottsx/godot.js",
  "stagedNativeJsResources",
  "--recovery-mode",
  "--import",
  "importLog",
]) {
  assert.match(runner, new RegExp(marker, "u"), `runner 缺少 ${marker}`);
}
assert.equal(
  packageJson.scripts["test:windows-v8-commonjs-script-instance-lifecycle"],
  "node tools/windows-v8-runtime-validation/run-commonjs-script-instance-lifecycle.cjs",
);

console.log("Windows V8 CommonJS ScriptInstance 生命周期回归契约通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
