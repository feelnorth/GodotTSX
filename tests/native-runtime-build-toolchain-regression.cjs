#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const scannerPath = path.join(root, "tools", "native-runtime-build-toolchain", "scan-native-runtime-build-toolchain.cjs");
const reportPath = ".generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json";
const markdownPath = ".generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.md";

assert.equal(
  packageJson.scripts["generate:native-runtime-build-toolchain"],
  "node tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs",
);
assert.equal(
  packageJson.scripts["test:native-runtime-build-toolchain"],
  "node tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs && node tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs --check && node tests/native-runtime-build-toolchain-regression.cjs && node tests/native-runtime-artifact-freshness-gate-regression.cjs",
);
assert.ok(fs.existsSync(scannerPath), "native runtime build toolchain scanner must exist.");
const scannerSource = fs.readFileSync(scannerPath, "utf8");
const nativeSConstruct = fs.readFileSync(path.join(root, "native/jsbradge_runtime/SConstruct"), "utf8");
assert.match(scannerSource, /validatePythonExecutable/);
assert.match(scannerSource, /jsbradge_python_smoke_ok/);
assert.match(scannerSource, /py-scons/);
assert.match(scannerSource, /site-packages/);
assert.match(scannerSource, /isBuildableNdkRoot/, "Android NDK discovery must reject SDK entries without a buildable LLVM prebuilt toolchain.");
assert.match(scannerSource, /androidHomeArgument/, "Android build report must expose the ANDROID_HOME argument required by godot-cpp SCons.");
assert.match(scannerSource, /D:\\\\soft\\\\androidSDK/);
assert.match(scannerSource, /D:\\\\soft\\\\androidNDK/);
assert.match(
  nativeSConstruct,
  /configure_android_archive_response_file/,
  "Android native builds must configure a response-file archive command for godot-cpp static libraries on Windows.",
);
assert.match(
  nativeSConstruct,
  /\$\{TEMPFILE\(ARCOM_POSIX\)\}/,
  "Android native builds must use SCons TEMPFILE for long llvm-ar command lines.",
);
assert.match(
  nativeSConstruct,
  /\.posix/,
  "Android archive response files must use POSIX-style paths accepted by llvm-ar.",
);
assert.match(
  nativeSConstruct,
  /\/bigobj/,
  "Windows native builds must pass /bigobj because full generated typed bindings exceed the default MSVC object section limit.",
);
assert.match(
  nativeSConstruct,
  /filter_godot_cpp_scons_arguments/,
  "native runtime SConstruct must filter JsBradge-only SCons arguments before invoking godot-cpp.",
);
for (const jsbradgeOnlyArgument of ["runtime_variant", "v8_backend_root", "v8_include_dir", "v8_lib_dir", "v8_libs", "v8_defines"]) {
  assert.match(
    nativeSConstruct,
    new RegExp(`"${jsbradgeOnlyArgument}"`),
    `native runtime SConstruct must keep ${jsbradgeOnlyArgument} out of godot-cpp unknown-variable warnings.`,
  );
}
assert.ok(fs.existsSync(path.join(root, reportPath)), "native runtime build toolchain JSON report must exist.");
assert.ok(fs.existsSync(path.join(root, markdownPath)), "native runtime build toolchain Markdown report must exist.");

const report = readJson(reportPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs");
assert.equal(typeof report.reproducibleNativeBuildReady, "boolean");
assert.equal(typeof report.toolchainReady, "boolean");
assert.equal(typeof report.artifactsFreshAgainstSources, "boolean");
assert.ok(Array.isArray(report.blockingReasons), "report must include blockingReasons.");
assert.equal(report.godotCpp.path, ".tools/godot-cpp/SConstruct");
assert.equal(report.godotCpp.exists, true);
assert.equal(report.nativeRuntime.sconstruct, "native/jsbradge_runtime/SConstruct");
assert.ok(report.nativeRuntime.sources.includes("native/jsbradge_runtime/core/jsbradge_runtime.cpp"));
assert.ok(
  !report.nativeRuntime.sources.some(source => /gameplay\/jsbradge_basketball_runtime_service\.(?:cpp|h)$/i.test(source)),
  "native runtime artifact freshness must not include sample gameplay service sources.",
);
assert.ok(
  report.nativeRuntime.sources.includes("native/jsbradge_runtime/SConstruct"),
  "native runtime artifact freshness must include SConstruct changes.",
);
assert.ok(
  report.nativeRuntime.sources.includes("native/jsbradge_runtime/build/scons/runtime_sources.py"),
  "native runtime artifact freshness must include build helper changes.",
);
assert.ok(
  report.nativeRuntime.sources.includes("native/jsbradge_runtime/generated/godot_typed_bindings.cpp"),
  "native runtime artifact freshness must include generated typed binding sources compiled by SCons.",
);
assert.ok(
  report.nativeRuntime.sources.includes("native/jsbradge_runtime/generated/godot_typed_bindings.h"),
  "native runtime artifact freshness must include generated typed binding headers compiled by SCons.",
);
assert.ok(
  report.nativeRuntime.sources.includes("native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c"),
  "native runtime artifact freshness must include bundled C backend sources.",
);
assert.ok(report.nativeRuntime.sources.includes("native/jsbradge_runtime/core/unsupported_native_runtime_backend.cpp"));
assert.ok(report.nativeRuntime.sources.includes("native/jsbradge_runtime/core/unsupported_native_runtime_backend.h"));
assert.ok(report.nativeRuntime.sources.every(source => fs.existsSync(path.join(root, source))), "all reported native runtime sources must exist.");
assert.equal(report.reproducibleNativeBuildReady, true, "native runtime build toolchain gate must fail before this regression when artifacts are stale.");
assert.equal(report.toolchainReady, true, "native runtime toolchain must be ready for commercial native builds.");
assert.equal(report.artifactsFreshAgainstSources, true, "native runtime artifacts must be fresh against native sources.");
assert.match(scannerSource, /Native runtime build toolchain is not ready/);

assert.equal(report.tools.python.kind, "python");
assert.equal(typeof report.tools.python.available, "boolean");
assert.ok(Array.isArray(report.tools.python.candidates));
if (report.tools.python.available) {
  assert.match(report.tools.python.version, /Python 3\./, "native build toolchain must use Python 3+ for SCons 4.x.");
}
assert.ok(
  report.tools.python.candidates.some(candidate => /py-scons[\\/]Scripts[\\/]python\.exe/i.test(candidate)),
  "toolchain scanner must check the project-bundled py-scons Python before falling back to global Python launchers.",
);
assert.equal(report.tools.scons.kind, "scons");
assert.equal(typeof report.tools.scons.available, "boolean");
assert.ok(Array.isArray(report.tools.scons.candidates));
assert.ok(
  report.tools.scons.candidates.some(candidate => /py-scons[\\/]Scripts[\\/]scons\.exe/i.test(candidate)),
  "toolchain scanner must check the project-bundled py-scons SCons before falling back to global SCons.",
);
assert.ok(
  report.tools.scons.candidates.some(candidate => /py-scons[\\/]Lib[\\/]site-packages/i.test(candidate)),
  "toolchain scanner must support NDK Python plus project-bundled SCons site-packages.",
);

assert.equal(report.androidBuild.kind, "android-ndk");
assert.equal(typeof report.androidBuild.available, "boolean");
assert.ok(Array.isArray(report.androidBuild.candidates), "Android build report must include checked NDK candidates.");
assert.ok(
  report.androidBuild.candidates.some(candidate => /D:[\\/]soft[\\/]androidSDK[\\/]ndk[\\/]/i.test(candidate.path)),
  "Android NDK discovery must include D:/soft/androidSDK/ndk installations.",
);
assert.ok(
  report.androidBuild.candidates.some(candidate => /D:[\\/]soft[\\/]androidNDK[\\/]/i.test(candidate.path)),
  "Android NDK discovery must include D:/soft/androidNDK installations.",
);
assert.ok(report.androidBuild.selectedVersion === "" || /^\d+\.\d+\.\d+$/.test(report.androidBuild.selectedVersion));
assert.ok(report.androidBuild.sconsArgument === "" || /^ndk_version=\d+\.\d+\.\d+$/.test(report.androidBuild.sconsArgument));
assert.equal(report.androidBuild.available, report.androidBuild.selectedVersion !== "");
if (report.androidBuild.available) {
  assert.ok(fs.existsSync(report.androidBuild.selectedPath), "selected Android NDK path must exist.");
  assert.ok(fs.existsSync(report.androidBuild.toolchainPrebuiltDir), "selected Android NDK must include an accessible LLVM prebuilt toolchain.");
  assert.match(report.androidBuild.androidHomeArgument, /^ANDROID_HOME=.+/, "Android build report must expose an ANDROID_HOME SCons argument.");
  assert.ok(report.androidBuild.sconsArguments.includes(report.androidBuild.sconsArgument));
  assert.ok(report.androidBuild.sconsArguments.includes(report.androidBuild.androidHomeArgument));
}

for (const artifactId of ["windowsReleaseDll", "windowsDebugDll", "androidReleaseSo", "androidReleaseV8So"]) {
  const artifact = report.artifacts[artifactId];
  assert.ok(artifact, `missing artifact report: ${artifactId}`);
  assert.equal(typeof artifact.exists, "boolean");
  assert.equal(typeof artifact.freshAgainstSources, "boolean");
  if (artifact.exists) {
    assert.match(artifact.sha256, /^[0-9a-f]{64}$/);
    assert.ok(artifact.sizeBytes > 0);
    assert.ok(artifact.mtimeMs > 0);
  }
}

assert.match(
  report.artifacts.androidReleaseV8So.path,
  /godot-js-bridge-demo\/addons\/jsbradge_runtime\/bin\/android\/release-v8\/arm64\/libjsbradge_runtime\.so/,
  "Android V8 runtime artifact must be tracked so stale V8 GDExtension builds cannot pass the native build gate.",
);

if (!report.tools.python.available || !report.tools.scons.available) {
  assert.equal(report.toolchainReady, false);
  assert.equal(report.reproducibleNativeBuildReady, false);
  assert.ok(report.blockingReasons.includes("native-build-toolchain-missing"));
}

if (!report.artifactsFreshAgainstSources) {
  assert.equal(report.reproducibleNativeBuildReady, false);
  assert.ok(report.blockingReasons.includes("native-artifacts-stale-or-missing"));
}

const markdown = fs.readFileSync(path.join(root, markdownPath), "utf8");
assert.match(markdown, /# 原生 runtime 可复现构建工具链报告/);
assert.match(markdown, /Python/);
assert.match(markdown, /SCons/);
assert.match(markdown, /godot-cpp/);
assert.match(markdown, /unsupported_native_runtime_backend/);
assert.match(markdown, /reproducibleNativeBuildReady/);
assert.doesNotMatch(markdown, /完整最终商业级已完成|V8 已完成|JSC 已完成/);

console.log("Native runtime build toolchain regression passed.");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}
