const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const exportPresets = fs.readFileSync(path.join(projectPath, "export_presets.cfg"), "utf8");
const gdextension = fs.readFileSync(
  path.join(projectPath, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
  "utf8",
);
const sconstruct = fs.readFileSync(path.join(root, "native", "jsbradge_runtime", "SConstruct"), "utf8");
const outputPaths = fs.readFileSync(path.join(root, "native", "jsbradge_runtime", "build", "scons", "output_paths.py"), "utf8");
const macosRunner = fs.readFileSync(path.join(root, "tests", "run-godot-macos-embedded-export.cjs"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const macosPreset = findPresetByName(exportPresets, "macOS Embedded JS");
assert.ok(macosPreset, "macOS Embedded JS preset not found.");
assert.equal(macosPreset.platform, "\"macOS\"");
assert.equal(macosPreset.include_filter, "\"addons/jsbradge_runtime/bin/macos/release/libjsbradge_runtime.dylib\"");
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/macos\/debug\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/windows\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/android\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/ios\/\*\*/);
assert.equal(macosPreset.export_path, "\"build/macos-embedded-js/JsBradge.zip\"");

assert.match(gdextension, /macos\.debug\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/macos\/debug\/libjsbradge_runtime\.dylib"/);
assert.match(gdextension, /macos\.release\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/macos\/release\/libjsbradge_runtime\.dylib"/);
assert.match(sconstruct, /str\(platform_name\) == "macos"/);
assert.match(outputPaths, /str\(platform_name\) == "macos"/);
assert.match(outputPaths, /libjsbradge_runtime/);
assert.match(sconstruct, /env\.SharedLibrary\(/);
assert.match(sconstruct, /runtime_output_path\(platform_name, arch_name, target_name, runtime_variant, env\)/);

assert.equal(packageJson.scripts["test:godot-macos-embedded-export"], "node tests/run-godot-macos-embedded-export.cjs");
assert.equal(packageJson.scripts["test:macos-embedded-runtime"], "node tests/macos-embedded-runtime-regression.cjs");
assert.match(macosRunner, /macos_embedded_export_requires_macos_runner/);
assert.match(macosRunner, /ensureMacosNativeRuntime/);
assert.match(macosRunner, /validateMacosExport/);
assert.match(macosRunner, /jsbradge_runtime_library_init\|JsBradgeRuntime/);

console.log("macOS embedded runtime regression passed.");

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
