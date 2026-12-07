#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  writeNativeRuntimeArtifactProvenance,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const sconstruct = read("native/godottsx_runtime/SConstruct");
const outputPaths = read("native/godottsx_runtime/build/scons/output_paths.py");
const runtimeHeader = read("native/godottsx_runtime/core/godottsx_runtime.h");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const v8RuntimeHeader = read("native/godottsx_runtime/backends/v8/v8_runtime.h");
const v8RuntimeSource = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
const typedHeader = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.h");
const typedSource = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const runner = read("tests/run-godot-v8-native-variant-ptrcall-validation.cjs");
const headless = read("godot-js-bridge-demo/tests/headless_v8_native_variant_ptrcall_validation.gd");
const packageJson = JSON.parse(read("package.json"));

assert.match(sconstruct, /enable_test_probes/);
assert.match(sconstruct, /GODOTTSX_ENABLE_TEST_PROBES["',\s]+0/);
assert.match(sconstruct, /GODOTTSX_ENABLE_TEST_PROBES["',\s]+1/);
assert.match(outputPaths, /native-runtime-test-probes/);
assert.match(packageJson.scripts["build:native-runtime-windows-release-v8-test-probes"] || "", /test-probes/);

for (const source of [runtimeHeader, runtimeSource, v8RuntimeHeader, v8RuntimeSource, typedHeader, typedSource]) {
  assert.match(source, /#if\s+GODOTTSX_ENABLE_TEST_PROBES/);
}
assert.doesNotMatch(runtimeSource, /GODOTTSX_TASK6_CROSS_RUNTIME_PROBE/);
assert.doesNotMatch(runner, /GODOTTSX_TASK6_CROSS_RUNTIME_PROBE/);
assert.match(typedSource, /class\s+V8NativeVariantRecordRestorationGuard/);
assert.match(typedSource, /~V8NativeVariantRecordRestorationGuard\s*\(/);
assert.match(
  typedSource,
  /original\s*=\s*static_cast<GodotTSXNativeVariantRecord\s*\*>\s*\([\s\S]*?GetAlignedPointerFromInternalField\s*\(\s*0\s*\)/,
);
assert.match(
  typedSource,
  /wrapper->SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*replacement\s*\)/,
);
assert.match(
  typedSource,
  /~V8NativeVariantRecordRestorationGuard\s*\(\s*\)\s*\{[\s\S]*?wrapper->SetAlignedPointerInInternalField\s*\(\s*0\s*,\s*original\s*\)/,
);
assert.doesNotMatch(typedSource, /GodotTSXNativeVariantLease|lease->record/);
assert.match(typedSource, /is_owner_thread\s*\(\s*\)/);

assert.match(runner, /native-runtime-artifact-freshness\.cjs/);
assert.match(runner, /assertNativeRuntimeArtifactFresh/);
assert.match(runner, /requireProvenance\s*:\s*true/);
assert.match(runner, /release-v8-test-probes/);
assert.match(runner, /native-runtime-test-probes/);
assert.doesNotMatch(runner, /newestInputMtime|mtimeMs\s*>=|collectNativeBuildInputs/);
assert.match(runner, /releaseProbePurity/);
assert.match(runner, /probeMethodVisible\s*,\s*false|probeMethodVisible[^\n]*false/);
assert.match(runner, /binaryForbiddenMarkersAbsent/);

for (const marker of [
  "realInoutMutation",
  "realInoutIdentity",
  "failedInoutUnchanged",
  "failedInoutIdentity",
  "aliasConflictRejected",
  "aliasConflictUnchanged",
]) {
  assert.match(`${headless}\n${runner}`, new RegExp(marker));
}

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-task6-provenance-"));
try {
  const nativeSourceDir = path.join(fixtureRoot, "native", "godottsx_runtime", "core");
  const nativeSource = path.join(nativeSourceDir, "runtime.cpp");
  const buildInput = path.join(fixtureRoot, "windows-v8-build-input.json");
  const artifact = path.join(fixtureRoot, "godottsx_runtime.dll");
  const expectedBuild = createWindowsV8BuildDescriptor();
  fs.mkdirSync(nativeSourceDir, { recursive: true });
  fs.writeFileSync(nativeSource, "int task6_runtime_version = 1;\n", "utf8");
  fs.writeFileSync(buildInput, '{"v8":"13.6.233.17"}\n', "utf8");
  fs.writeFileSync(artifact, Buffer.from("task6-release-dll-v1"));
  writeNativeRuntimeArtifactProvenance({
    root: fixtureRoot,
    artifactPath: artifact,
    artifactLabel: "windows-release-v8",
    build: expectedBuild,
    buildInputPaths: [buildInput],
  });
  assert.equal(assertNativeRuntimeArtifactFresh({
    root: fixtureRoot,
    artifactPath: artifact,
    artifactLabel: "windows-release-v8",
    requireProvenance: true,
    expectedBuild,
    buildInputPaths: [buildInput],
  }).provenanceValid, true);
  assert.throws(
    () => assertNativeRuntimeArtifactFresh({
      root: fixtureRoot,
      artifactPath: artifact,
      artifactLabel: "windows-release-v8",
      requireProvenance: true,
      expectedBuild: { ...expectedBuild, testProbes: true },
      buildInputPaths: [buildInput],
    }),
    /native_runtime_artifact_provenance_build_mismatch:windows-release-v8/,
  );

  fs.writeFileSync(nativeSource, "int task6_runtime_version = 2;\n", "utf8");
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(artifact, future, future);
  assert.throws(
    () => assertNativeRuntimeArtifactFresh({
      root: fixtureRoot,
      artifactPath: artifact,
      artifactLabel: "windows-release-v8",
      requireProvenance: true,
      expectedBuild,
      buildInputPaths: [buildInput],
    }),
    /native_runtime_artifact_provenance_source_mismatch:windows-release-v8/,
  );

  fs.writeFileSync(nativeSource, "int task6_runtime_version = 1;\n", "utf8");
  fs.writeFileSync(buildInput, '{"v8":"13.6.233.18"}\n', "utf8");
  assert.throws(
    () => assertNativeRuntimeArtifactFresh({
      root: fixtureRoot,
      artifactPath: artifact,
      artifactLabel: "windows-release-v8",
      requireProvenance: true,
      expectedBuild,
      buildInputPaths: [buildInput],
    }),
    /native_runtime_artifact_provenance_build_input_mismatch:windows-release-v8/,
  );
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log("V8 native Variant ptrcall commercial quality regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
