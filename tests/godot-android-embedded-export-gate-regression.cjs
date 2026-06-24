const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runnerPath = path.join(root, "tests", "run-godot-android-embedded-export.cjs");
const runnerSource = fs.readFileSync(runnerPath, "utf8");

assert.match(runnerSource, /godot-process-preflight\.cjs/);
assert.match(runnerSource, /assertNoRunningGodotEditor\(\{ projectPath/);
assert.match(runnerSource, /const combinedOutput = result\.stdout \+ result\.stderr/);
assert.match(runnerSource, /GDExtension dynamic library not found/);
assert.match(runnerSource, /Failed to open[\s\S]*jsbradge_runtime\\.dll/);
assert.match(runnerSource, /~jsbradge_runtime\\.dll/);
assert.match(runnerSource, /assert\.doesNotMatch\(\s*combinedOutput/);
assert.match(runnerSource, /waitForAndroidDeviceReady\(adb\)/);
assert.match(runnerSource, /android_device_not_ready/);
assert.match(runnerSource, /\\boffline\\b/);
assert.match(runnerSource, /adb devices -l/);
assert.match(
  runnerSource,
  /const androidMainScene = "res:\/\/scenes\/basketball\/basketball_demo\.tscn"/,
  "Android embedded export must use the native basketball scene, not the Web mini-game scene.",
);
assert.match(
  runnerSource,
  /patchProjectMainScene\(originalProjectConfig, androidMainScene\)/,
  "Android embedded export must temporarily override project.godot main_scene.",
);
assert.match(
  runnerSource,
  /scenes\/basketball\/basketball_demo\.tscn\.remap/,
  "Android APK must be checked for the native basketball acceptance scene.",
);

console.log("Godot Android embedded export gate regression passed.");
