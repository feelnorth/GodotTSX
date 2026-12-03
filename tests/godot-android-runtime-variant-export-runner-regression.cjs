const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const runner = fs.readFileSync(path.join(root, "tests", "run-godot-android-embedded-export.cjs"), "utf8");

assert.match(runner, /JSBRADGE_GODOT_PROJECT_PATH/);
assert.match(runner, /JSBRADGE_EXPECTED_NATIVE_RUNTIME_BACKEND/);
assert.match(runner, /JSBRADGE_ANDROID_RUNTIME_ARCH/);
assert.match(runner, /androidNativeRuntimeArch/);
assert.match(runner, /androidApkRuntimeEntryName/);
assert.match(runner, /lib\/x86_64\/libjsbradge_runtime\.so/);
assert.match(runner, /expectedRuntimeBackend/);
assert.match(runner, /runtimeBackend: expectedRuntimeBackend/);
assert.match(runner, /patchAndroidExportArchitectures/);
assert.match(runner, /architectures\/arm64-v8a/);
assert.match(runner, /architectures\/x86_64/);
assert.match(runner, /fs\.writeFileSync\(exportPresetPath, originalExportPreset/);

assert.match(runner, /prepareIsolatedGodotUserDir/);
assert.match(runner, /writeGodotEditorSettings/);
assert.match(runner, /resolveAndroidSdkPath/);
assert.match(runner, /resolveJavaSdkPath/);
assert.match(runner, /linkOrCopyDirectory/);
assert.match(runner, /APPDATA: isolatedGodotEnv\.appDataRoot/);
assert.match(runner, /export\/android\/android_sdk_path/);
assert.match(runner, /export\/android\/java_sdk_path/);
assert.match(runner, /export_templates/);
assert.match(runner, /D:\\\\soft\\\\androidSDK/);
assert.match(runner, /D:\\\\soft\\\\java17/);
assert.match(runner, /Android 启动诊断 backend：\$\{startupDiagnostics\.runtimeBackend\}/);
assert.doesNotMatch(runner, createVisibleMojibakePattern());

console.log("Godot Android runtime variant export runner 回归门禁通过。");
