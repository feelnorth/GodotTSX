const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runnerPath = path.join(root, "tests", "run-godot-windows-embedded-export.cjs");
const runnerSource = fs.readFileSync(runnerPath, "utf8");

assert.match(runnerSource, /const combinedOutput = result\.stdout \+ result\.stderr/);
assert.match(runnerSource, /GDExtension dynamic library not found/);
assert.match(runnerSource, /Failed to open[\s\S]*jsbradge_runtime\\.dll/);
assert.match(runnerSource, /~jsbradge_runtime\\.dll/);
assert.match(runnerSource, /assert\.doesNotMatch\(\s*combinedOutput/);
assert.match(runnerSource, /patchProjectMainScene/);
assert.match(runnerSource, /res:\/\/scenes\/basketball\/basketball_demo\.tscn/);
assert.match(runnerSource, /Restored godot-js-bridge-demo\/project\.godot after temporary Windows export main_scene override/);
assert.match(runnerSource, /spawnSync\(output/);
assert.match(runnerSource, /--log-file/, "Windows exported executable smoke must write logs inside the build directory.");
assert.match(runnerSource, /No loader found for resource[\s\S]*expected type: Script/);
assert.match(runnerSource, /outputNestedNativeDll/);
assert.match(runnerSource, /addons[\s\S]*jsbradge_runtime[\s\S]*bin[\s\S]*windows[\s\S]*release[\s\S]*jsbradge_runtime\.dll/);
assert.match(runnerSource, /Error loading extension|Cannot get class 'JsBradgeRuntime'|GDExtension dynamic library not found/);
assert.match(runnerSource, /Godot Windows embedded JS executable smoke passed/);

console.log("Godot Windows embedded export gate regression passed.");
