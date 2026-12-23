#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  androidV8RuntimeBuildInputPaths,
  assertNativeRuntimeArtifactFresh,
  collectNativeRuntimeSourceFiles,
  collectNativeRuntimeSourceFilesForBuild,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
  writeNativeRuntimeArtifactProvenance,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

assert.deepEqual(createWindowsV8BuildDescriptor(), {
  platform: "windows",
  arch: "x86_64",
  target: "template_release",
  runtimeVariant: "v8",
  lifetimeBackend: "public-gdextension-v1",
  testProbes: false,
  bindingProfile: "compact",
  directEngineCalls: false,
  valueFast: false,
});
assert.deepEqual(createWindowsV8BuildDescriptor({ testProbes: true }), {
  platform: "windows",
  arch: "x86_64",
  target: "template_release",
  runtimeVariant: "v8",
  lifetimeBackend: "public-gdextension-v1",
  testProbes: true,
  bindingProfile: "compact",
  directEngineCalls: false,
  valueFast: false,
});
assert.throws(() => createWindowsV8BuildDescriptor({ directEngineCalls: true }),
  /requires bindingProfile=speed/);
assert.equal(createWindowsV8BuildDescriptor({ bindingProfile: "speed", directEngineCalls: true }).directEngineCalls, true);
assert.throws(() => createWindowsV8BuildDescriptor({ bindingProfile: "speed", directEngineCalls: "yes" }),
  /must be boolean/);
const windowsV8Sources = collectNativeRuntimeSourceFilesForBuild(root, {
  platform: "windows",
  runtimeVariant: "v8",
}).map(filePath => path.relative(root, filePath).replace(/\\/g, "/"));
for (let index = 0; index < 20; index += 1) {
  const shard = `native/godottsx_runtime/generated/godot_typed_bindings_shard_${String(index).padStart(3, "0")}.cpp`;
  assert.ok(windowsV8Sources.includes(shard), `Windows V8 provenance 缺少 generated shard：${shard}`);
}
for (const required of [
  "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h",
  "native/godottsx_runtime/core/godottsx_engine_object_host_abi.h",
  "native/godottsx_runtime/generated/godot_v8_native_method_entries.inc",
  "native/godottsx_runtime/build/scons/runtime_sources.py",
]) {
  assert.ok(windowsV8Sources.includes(required), `Windows V8 provenance 缺少构建输入：${required}`);
}
assert.equal(
  windowsV8Sources.some(filePath => /native_godot_object_store/u.test(filePath)),
  false,
  "Windows V8 provenance 不得重新包含已否决的 ObjectDB sidecar。",
);
for (const forbidden of [
  "/backends/quickjs/",
  "/backends/javascriptcore/",
  "/third_party/quickjs-ng/",
  "/web/",
  "/core/unsupported_native_runtime_backend.cpp",
]) {
  assert.equal(
    windowsV8Sources.some(filePath => `/${filePath}`.includes(forbidden)),
    false,
    `Windows V8 provenance 源码图不得包含 ${forbidden}`,
  );
}

const windowsV8BuildInputs = windowsV8RuntimeBuildInputPaths(root)
  .map(filePath => path.relative(root, filePath).replace(/\\/g, "/"));
assert.equal(
  windowsV8BuildInputs.includes("package.json"),
  false,
  "package.json 只提供 npm 入口，不是 Windows V8 C++ 构建输入",
);
assert.ok(
  windowsV8BuildInputs.includes("tools/native-runtime-build-toolchain/build-windows-v8.cjs"),
);
assert.ok(
  windowsV8BuildInputs.includes("tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs"),
);
for (const requiredGeneratorRoot of [
  "tools/engine-typed-host-signature-analysis",
  "tools/generate-godot-typed-bindings",
  "tools/godot-full-api-registry",
  "tools/godot-ptrcall-bindings",
  "tools/godot-structured-dictionary-schema",
  "tools/godot-typed-fast-path",
]) {
  assert.ok(
    windowsV8BuildInputs.includes(requiredGeneratorRoot),
    `Windows V8 provenance 缺少生成输入根：${requiredGeneratorRoot}`,
  );
}
assert.equal(
  windowsV8BuildInputs.some(relativePath => relativePath.startsWith(".generated/")),
  false,
  "clean checkout provenance 不得依赖被忽略的 .generated 派生中间产物。",
);
assert.ok(
  windowsV8BuildInputs.includes(".tools/godot-cpp/gen/include"),
  "Windows V8 完整 provenance 必须包含 .tools/godot-cpp/gen/include。",
);
assert.ok(
  windowsV8BuildInputs.includes(".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib"),
  "Windows V8 完整 provenance 必须包含 libgodot-cpp 静态库。",
);

const windowsV8PreBuildInputs = windowsV8RuntimeBuildInputPaths(root, {
  includeGodotCppArchive: false,
  includeGodotCppGenerated: false,
}).map(filePath => path.relative(root, filePath).replace(/\\/g, "/"));
assert.equal(
  windowsV8PreBuildInputs.includes(".tools/godot-cpp/gen/include"),
  false,
  "clean checkout Windows V8 pre-build 快照不得要求尚未生成的 .tools/godot-cpp/gen/include。",
);
assert.equal(
  windowsV8PreBuildInputs.some(relativePath => relativePath.startsWith(".tools/godot-cpp/bin/")),
  false,
  "clean checkout Windows V8 pre-build 快照不得要求尚未编译的 libgodot-cpp 静态库。",
);

const androidV8FullInputs = androidV8RuntimeBuildInputPaths(root, { arch: "arm64" })
  .map(filePath => path.relative(root, filePath).replace(/\\/g, "/"));
assert.ok(
  androidV8FullInputs.includes(".tools/godot-cpp/gen/include"),
  "Android V8 完整 provenance 必须包含 .tools/godot-cpp/gen/include。",
);
const androidV8PreBuildInputs = androidV8RuntimeBuildInputPaths(root, {
  arch: "arm64",
  includeGodotCppArchive: false,
  includeGodotCppGenerated: false,
}).map(filePath => path.relative(root, filePath).replace(/\\/g, "/"));
assert.equal(
  androidV8PreBuildInputs.includes(".tools/godot-cpp/gen/include"),
  false,
  "clean checkout Android V8 pre-build 快照不得要求尚未生成的 .tools/godot-cpp/gen/include。",
);
assert.equal(
  androidV8PreBuildInputs.some(relativePath => relativePath.startsWith(".tools/godot-cpp/bin/")),
  false,
  "clean checkout Android V8 pre-build 快照不得要求尚未编译的 libgodot-cpp 静态库。",
);

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-native-freshness-"));
try {
  const sourceDir = path.join(fixtureRoot, "native", "godottsx_runtime", "core");
  const artifactDir = path.join(fixtureRoot, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "android", "release", "arm64");
  const sourcePath = path.join(sourceDir, "runtime.cpp");
  const callbackPath = path.join(fixtureRoot, "native/godottsx_runtime/generated/godot_v8_native_method_entries.inc");
  const buildPath = path.join(fixtureRoot, "native", "godottsx_runtime", "SConstruct");
  const artifactPath = path.join(artifactDir, "libgodottsx_runtime.so");
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.mkdirSync(artifactDir, { recursive: true });
  fs.writeFileSync(sourcePath, "int main() { return 0; }\n", "utf8");
  fs.mkdirSync(path.dirname(callbackPath), { recursive: true });
  fs.copyFileSync(path.join(root, "native/godottsx_runtime/generated/godot_v8_native_method_entries.inc"), callbackPath);
  fs.writeFileSync(buildPath, "env = {}\n", "utf8");
  fs.writeFileSync(artifactPath, "old artifact\n", "utf8");

  const oldTime = new Date("2026-01-01T00:00:00.000Z");
  const newTime = new Date("2026-01-02T00:00:00.000Z");
  fs.utimesSync(artifactPath, oldTime, oldTime);
  fs.utimesSync(sourcePath, newTime, newTime);
  fs.utimesSync(buildPath, newTime, newTime);
  fs.utimesSync(callbackPath, newTime, newTime);

  assert.throws(
    () => assertNativeRuntimeArtifactFresh({
      root: fixtureRoot,
      artifactPath,
      artifactLabel: "android-quickjs-arm64",
    }),
    /native_runtime_artifact_stale:android-quickjs-arm64/,
  );

  assert.throws(
    () => writeNativeRuntimeArtifactProvenance({
      root: fixtureRoot,
      artifactPath,
      artifactLabel: "android-quickjs-arm64",
      engineTypedHostAbiPath: sourcePath,
    }),
    /native_runtime_artifact_not_rebuilt:android-quickjs-arm64/,
  );

  const freshTime = new Date("2026-01-03T00:00:00.000Z");
  fs.utimesSync(artifactPath, freshTime, freshTime);
  const written = writeNativeRuntimeArtifactProvenance({
    root: fixtureRoot,
    artifactPath,
    artifactLabel: "android-quickjs-arm64",
    engineTypedHostAbiPath: sourcePath,
  });
  assert.match(written.provenance.engineTypedHostAbiSha256, /^[0-9a-f]{64}$/u);
  fs.utimesSync(artifactPath, oldTime, oldTime);
  const contentVerifiedResult = assertNativeRuntimeArtifactFresh({
    root: fixtureRoot,
    artifactPath,
    artifactLabel: "android-quickjs-arm64",
    requireProvenance: true,
  });
  assert.equal(contentVerifiedResult.fresh, true);
  assert.equal(contentVerifiedResult.freshnessBasis, "content-provenance");
  assert.ok(
    contentVerifiedResult.artifactNewestMtimeMs
      < contentVerifiedResult.sourceNewestMtimeMs,
  );

  fs.utimesSync(artifactPath, freshTime, freshTime);
  const result = assertNativeRuntimeArtifactFresh({
    root: fixtureRoot,
    artifactPath,
    artifactLabel: "android-quickjs-arm64",
  });
  assert.equal(result.fresh, true);
  assert.equal(result.freshnessBasis, "mtime");
  assert.equal(result.artifactPath, path.resolve(artifactPath));
  assert.ok(result.sourceNewestMtimeMs > 0);
  assert.ok(result.artifactNewestMtimeMs >= result.sourceNewestMtimeMs);

  const sources = collectNativeRuntimeSourceFiles(fixtureRoot).map(file => path.relative(fixtureRoot, file).replace(/\\/g, "/"));
  assert.ok(sources.includes("native/godottsx_runtime/core/runtime.cpp"));
  assert.ok(sources.includes("native/godottsx_runtime/SConstruct"));
  // Mutate actual generated callback contents while preserving timestamps:
  // old provenance must stop authorizing the DLL even when mtime appears fresh.
  fs.appendFileSync(callbackPath, "\n// callback mapping changed after build\n");
  fs.utimesSync(callbackPath, newTime, newTime);
  assert.throws(() => assertNativeRuntimeArtifactFresh({
    root: fixtureRoot, artifactPath, artifactLabel: "android-quickjs-arm64", requireProvenance: true,
  }), /native_runtime_artifact_.*(?:stale|mismatch)/);
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

const requiredCallSites = [
  ["tests/run-godot-android-embedded-export.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*androidNativeLib/],
  ["tests/run-godot-windows-embedded-export.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*sourceReleaseDll/],
  ["tools/native-runtime-variant/stage-native-runtime-variant.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*contract\.sourceArtifact/],
];

for (const [relativePath, pattern] of requiredCallSites) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(source, /native-runtime-artifact-freshness\.cjs/, `${relativePath} must import the native artifact freshness gate.`);
  assert.match(source, pattern, `${relativePath} must assert its target native runtime artifact is fresh before packaging or evidence collection.`);
}

console.log("Native runtime artifact freshness gate regression passed.");
