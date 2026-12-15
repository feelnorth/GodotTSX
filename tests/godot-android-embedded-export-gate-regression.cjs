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
assert.match(runnerSource, /Failed to open[\s\S]*godottsx_runtime\\.dll/);
assert.match(runnerSource, /~godottsx_runtime\\.dll/);
assert.match(runnerSource, /assert\.doesNotMatch\(\s*combinedOutput/);
assert.match(runnerSource, /waitForAndroidDeviceReady\(adb, androidSerial\)/);
assert.match(runnerSource, /android_device_not_ready/);
assert.match(runnerSource, /\\boffline\\b/);
assert.match(runnerSource, /adb devices -l/);
assert.match(
  runnerSource,
  /loadProjectMainScene/,
  "Android embedded export must resolve the main scene from project configuration.",
);
assert.match(
  runnerSource,
  /patchProjectMainScene\(originalProjectConfig, androidMainScene\)/,
  "Android embedded export must temporarily override project.godot main_scene.",
);
assert.match(
  runnerSource,
  /androidMainSceneApkEntry/,
  "Android APK must be checked for the configured main scene.",
);
assert.match(runnerSource, /ANDROID_SERIAL/);
assert.doesNotMatch(runnerSource, /runtime[-_]probe/i, "The commercial Android export runner must be project-agnostic.");
assert.doesNotMatch(runnerSource, /manual-device-passed/, "An export-only gate must not synthesize device acceptance.");
assert.match(runnerSource, /deviceAcceptance: "not-run-by-export-gate"/);

console.log("Godot Android embedded export gate regression passed.");
