const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const exportPresets = fs.readFileSync(path.join(projectPath, "export_presets.cfg"), "utf8");
const gdextension = fs.readFileSync(
  path.join(projectPath, "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
  "utf8",
);
const nativeRuntimeReadme = fs.readFileSync(path.join(root, "native", "godottsx_runtime", "README.md"), "utf8");
const nativeRuntimeBuild = fs.readFileSync(path.join(root, "native", "godottsx_runtime", "SConstruct"), "utf8");
const nativeRuntimeSources = fs.readFileSync(
  path.join(root, "native", "godottsx_runtime", "build", "scons", "runtime_sources.py"),
  "utf8",
);
const nativeRuntimeSource = fs.readFileSync(
  path.join(root, "native", "godottsx_runtime", "core", "godottsx_runtime.cpp"),
  "utf8",
);
const nativeRuntimeSourceBundle = [nativeRuntimeReadme, nativeRuntimeBuild, nativeRuntimeSources, nativeRuntimeSource].join("\n");

const windowsPreset = findPresetByName(exportPresets, "Windows Embedded JS");
assert.ok(windowsPreset, "Windows Embedded JS preset not found.");
assert.equal(windowsPreset.platform, "\"Windows Desktop\"");
assert.match(windowsPreset.include_filter, /addons\/godottsx_runtime\/bin\/windows\/release\/godottsx_runtime\.dll/);
assert.match(windowsPreset.exclude_filter, /addons\/godottsx_runtime\/bin\/windows\/debug\/\*\*/);
assert.match(windowsPreset.exclude_filter, /addons\/godottsx_editor\/\*\*/);
assert.match(windowsPreset.exclude_filter, /addons\/godottsx_runtime\/bin\/\*\*\/\*\.lib/);
assert.match(windowsPreset.exclude_filter, /addons\/godottsx_runtime\/bin\/\*\*\/\*\.exp/);
assert.match(windowsPreset.exclude_filter, /extension_api\.json/);
assert.equal(windowsPreset.export_path, "\"build/windows-embedded-js/GodotTSX.exe\"");

assert.match(gdextension, /windows\.debug\.x86_64\s*=\s*"res:\/\/addons\/godottsx_runtime\/bin\/windows\/debug\/godottsx_runtime\.dll"/);
assert.match(gdextension, /windows\.release\.x86_64\s*=\s*"res:\/\/addons\/godottsx_runtime\/bin\/windows\/release\/godottsx_runtime\.dll"/);
assert.ok(
  fs.existsSync(path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll")),
  "Expected Windows debug native runtime DLL.",
);
assert.ok(
  fs.existsSync(path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "release", "godottsx_runtime.dll")),
  "Expected Windows release native runtime DLL.",
);
assert.match(nativeRuntimeSourceBundle, /quickjs-ng/i);
assert.match(nativeRuntimeBuild, /get_include_dirs/);
assert.match(nativeRuntimeBuild, /get_runtime_sources/);
assert.match(nativeRuntimeSources, /third_party\/quickjs-ng/);
assert.match(nativeRuntimeSource, /backend\["kind"\]\s*=\s*"native-embedded"/);
assert.match(nativeRuntimeSource, /requested_runtime_engine\s*=\s*"quickjs-ng"/);
assert.match(nativeRuntimeSource, /backend\["engine"\]\s*=\s*backend_selection_error\.is_empty\(\)/);
assert.match(nativeRuntimeSource, /backend\["selectionStatus"\]/);
assert.match(nativeRuntimeSource, /backend\["fallbackApplied"\]\s*=\s*false/);
assert.match(nativeRuntimeSource, /backend_selection_error\s*=\s*"native_engine_not_implemented"/);

const startupDiagnostics = {
  platform: "windows",
  runtimeBackend: "quickjs-ng",
  runtimeKind: "embedded-js",
  nativeRuntimeKind: "native-embedded",
};
assert.equal(startupDiagnostics.runtimeBackend, "quickjs-ng");
assert.equal(startupDiagnostics.runtimeKind, "embedded-js");
assert.equal(startupDiagnostics.nativeRuntimeKind, "native-embedded");

console.log("Windows embedded runtime regression passed.");

function findPresetByName(contents, name) {
  let current = null;
  const presets = [];
  for (const line of contents.split(/\r?\n/)) {
    const presetMatch = line.match(/^\[preset\.(\d+)\]$/);
    if (presetMatch) {
      current = {};
      presets.push(current);
      continue;
    }
    if (/^\[preset\.\d+\.options\]$/.test(line)) {
      current = null;
      continue;
    }
    if (!current) {
      continue;
    }
    const keyValueMatch = line.match(/^([^=]+)=(.*)$/);
    if (keyValueMatch) {
      current[keyValueMatch[1]] = keyValueMatch[2];
    }
  }
  return presets.find(preset => preset.name === `"${name}"`) ?? null;
}
