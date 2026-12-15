const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runnerPath = path.join(root, "tests", "run-godot-windows-embedded-export.cjs");
const runnerSource = fs.readFileSync(runnerPath, "utf8");

assert.match(runnerSource, /godot-process-preflight\.cjs/);
assert.match(runnerSource, /assertNoRunningGodotEditor\(\{ projectPath/);
assert.match(runnerSource, /const combinedOutput = result\.stdout \+ result\.stderr/);
assert.match(runnerSource, /GDExtension dynamic library not found/);
assert.match(runnerSource, /Failed to open[\s\S]*godottsx_runtime\\.dll/);
assert.match(runnerSource, /~godottsx_runtime\\.dll/);
assert.match(runnerSource, /assert\.doesNotMatch\(\s*combinedOutput/);
assert.match(runnerSource, /patchProjectMainScene/);
assert.match(runnerSource, /res:\/\/scenes\/runtime_probe\/runtime_probe\.tscn/);
assert.match(runnerSource, /已恢复 godot-js-bridge-demo\/project\.godot 的临时 Windows 导出 main_scene 覆盖/);
assert.match(runnerSource, /spawnSync\(output/);
assert.match(runnerSource, /--log-file/, "Windows exported executable smoke must write logs inside the build directory.");
assert.match(runnerSource, /No loader found for resource[\s\S]*expected type: Script/);
assert.match(runnerSource, /outputNestedNativeDll/);
assert.match(runnerSource, /addons[\s\S]*godottsx_runtime[\s\S]*bin[\s\S]*windows[\s\S]*release[\s\S]*godottsx_runtime\.dll/);
assert.match(runnerSource, /Error loading extension|Cannot get class 'GodotTSXRuntime'|GDExtension dynamic library not found/);
assert.match(runnerSource, /Godot Windows embedded JS 可执行文件 smoke 通过/);

console.log("Godot Windows embedded 导出静态门禁通过。");
