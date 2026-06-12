const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const exportPresets = fs.readFileSync(path.join(projectPath, "export_presets.cfg"), "utf8");
const projectSettings = fs.readFileSync(path.join(projectPath, "project.godot"), "utf8");
const sconstruct = fs.readFileSync(path.join(root, "native", "jsbradge_runtime", "SConstruct"), "utf8");
const outputPaths = fs.readFileSync(path.join(root, "native", "jsbradge_runtime", "build", "scons", "output_paths.py"), "utf8");
const androidExportRunner = fs.readFileSync(path.join(root, "tests", "run-godot-android-embedded-export.cjs"), "utf8");
const iosExportRunner = fs.readFileSync(path.join(root, "tests", "run-godot-ios-embedded-export.cjs"), "utf8");
const macosExportRunner = fs.readFileSync(path.join(root, "tests", "run-godot-macos-embedded-export.cjs"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const gdextension = fs.readFileSync(
  path.join(projectPath, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
  "utf8",
);

const androidPreset = findPresetByName(exportPresets, "Android Embedded JS");
assert.ok(androidPreset, "Android Embedded JS preset not found.");
assert.equal(androidPreset.platform, "\"Android\"");
assert.equal(androidPreset.include_filter, "\"\"");
assert.match(androidPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/android\/\*\*/);
assert.match(androidPreset.exclude_filter, /addons\/jsbradge_editor\/\*\*/);
assert.match(androidPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/windows\/\*\*/);
assert.match(androidPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/\*\*\/\*\.lib/);
assert.match(androidPreset.exclude_filter, /extension_api\.json/);
assert.equal(androidPreset.export_path, "\"build/android-embedded-js/JsBradge.apk\"");
assert.equal(androidPreset["gradle_build/use_gradle_build"], "false");
assert.equal(androidPreset["package/show_as_launcher_app"], "false");
assert.equal(androidPreset["package/show_in_app_library"], "true");
assert.equal(androidPreset["package/signed"], "true");
assert.equal(androidPreset["keystore/release"], "\"\"");
assert.equal(androidPreset["keystore/release_user"], "\"\"");
assert.equal(androidPreset["keystore/release_password"], "\"\"");

const iosPreset = findPresetByName(exportPresets, "iOS Embedded JS");
assert.ok(iosPreset, "iOS Embedded JS preset not found.");
assert.equal(iosPreset.platform, "\"iOS\"");
assert.equal(iosPreset.include_filter, "\"\"");
assert.match(iosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/ios\/\*\*/);
assert.match(iosPreset.exclude_filter, /addons\/jsbradge_editor\/\*\*/);
assert.match(iosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/windows\/\*\*/);
assert.match(iosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/\*\*\/\*\.lib/);
assert.match(iosPreset.exclude_filter, /extension_api\.json/);
assert.equal(iosPreset.export_path, "\"build/ios-embedded-js/JsBradge.ipa\"");

const macosPreset = findPresetByName(exportPresets, "macOS Embedded JS");
assert.ok(macosPreset, "macOS Embedded JS preset not found.");
assert.equal(macosPreset.platform, "\"macOS\"");
assert.equal(macosPreset.include_filter, "\"addons/jsbradge_runtime/bin/macos/release/libjsbradge_runtime.dylib\"");
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/macos\/debug\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_editor\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/windows\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/android\/\*\*/);
assert.match(macosPreset.exclude_filter, /addons\/jsbradge_runtime\/bin\/ios\/\*\*/);
assert.match(macosPreset.exclude_filter, /extension_api\.json/);
assert.equal(macosPreset.export_path, "\"build/macos-embedded-js/JsBradge.zip\"");

assert.match(gdextension, /android\.release\.arm64\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/android\/release\/arm64\/libjsbradge_runtime\.so"/);
assert.match(gdextension, /ios\.release\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/ios\/release\/libjsbradge_runtime\.ios\.template_release\.xcframework"/);
assert.match(gdextension, /macos\.release\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/macos\/release\/libjsbradge_runtime\.dylib"/);
assert.match(gdextension, /\[dependencies\]/);
assert.match(gdextension, /ios\.release\s*=\s*\{\s*"res:\/\/addons\/jsbradge_runtime\/bin\/ios\/release\/libgodot-cpp\.ios\.template_release\.xcframework": ""\s*\}/s);
assert.match(projectSettings, /textures\/vram_compression\/import_etc2_astc=true/);
assert.match(sconstruct, /godot_cpp_dir = /);
assert.match(sconstruct, /from output_paths import runtime_output_path/);
assert.match(sconstruct, /str\(platform_name\) == "ios"/);
assert.match(sconstruct, /ios_simulator/);
assert.match(sconstruct, /env\.StaticLibrary\(/);
assert.match(sconstruct, /target=runtime_output_path\(platform_name, arch_name, target_name, runtime_variant, env\)/);
assert.match(sconstruct, /str\(platform_name\) == "macos"/);
assert.match(sconstruct, /env\.SharedLibrary\(/);
assert.match(outputPaths, /libjsbradge_runtime\.ios\./);
assert.match(outputPaths, /libjsbradge_runtime"\)/);
assert.match(iosExportRunner, /ensureExtensionApi/);
assert.match(iosExportRunner, /ensureGodotCpp/);
assert.match(iosExportRunner, /ensureIosNativeRuntime/);
assert.match(iosExportRunner, /GODOT_CPP_REF/);
assert.doesNotMatch(iosExportRunner, /git", \[\s*"clone",\s*"--depth",\s*"1"/s);
assert.match(iosExportRunner, /godot_cpp_checkout_must_be_git_pinned/);
assert.doesNotMatch(iosExportRunner, /candidate === path\.join\(root, "\.tools", "godot-cpp"\)/);
assert.match(iosExportRunner, /const pythonCandidates = /);
assert.match(iosExportRunner, /"-m",\s*"SCons"/);
assert.match(iosExportRunner, /xcodebuild/);
assert.match(iosExportRunner, /validateIpa/);
assert.match(iosExportRunner, /listZipEntries/);
assert.match(iosExportRunner, /jsbradge_runtime_library_init\|JsBradgeRuntime/);
assert.match(androidExportRunner, /resolveAndroidTestKeystore/);
assert.match(androidExportRunner, /zip64_not_supported/);
assert.match(androidExportRunner, /zip_central_directory_out_of_bounds/);
assert.match(macosExportRunner, /macos_embedded_export_requires_macos_runner/);
assert.match(macosExportRunner, /ensureExtensionApi/);
assert.match(macosExportRunner, /ensureGodotCpp/);
assert.match(macosExportRunner, /ensureMacosNativeRuntime/);
assert.match(macosExportRunner, /validateMacosExport/);
assert.match(macosExportRunner, /jsbradge_runtime_library_init\|JsBradgeRuntime/);
assert.match(packageJson.scripts["test:native-platform-hardening"], /test:macos-embedded-runtime/);

console.log("Native mobile export config regression passed.");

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
    if (/^\[preset\.\d+\.options\]$/.test(line)) continue;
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
