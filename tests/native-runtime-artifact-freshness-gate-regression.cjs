#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  assertNativeRuntimeArtifactFresh,
  collectNativeRuntimeSourceFiles,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-freshness-"));
try {
  const sourceDir = path.join(fixtureRoot, "native", "jsbradge_runtime", "core");
  const artifactDir = path.join(fixtureRoot, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "android", "release", "arm64");
  const sourcePath = path.join(sourceDir, "runtime.cpp");
  const buildPath = path.join(fixtureRoot, "native", "jsbradge_runtime", "SConstruct");
  const artifactPath = path.join(artifactDir, "libjsbradge_runtime.so");
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.mkdirSync(artifactDir, { recursive: true });
  fs.writeFileSync(sourcePath, "int main() { return 0; }\n", "utf8");
  fs.writeFileSync(buildPath, "env = {}\n", "utf8");
  fs.writeFileSync(artifactPath, "old artifact\n", "utf8");

  const oldTime = new Date("2026-01-01T00:00:00.000Z");
  const newTime = new Date("2026-01-02T00:00:00.000Z");
  fs.utimesSync(artifactPath, oldTime, oldTime);
  fs.utimesSync(sourcePath, newTime, newTime);
  fs.utimesSync(buildPath, newTime, newTime);

  assert.throws(
    () => assertNativeRuntimeArtifactFresh({
      root: fixtureRoot,
      artifactPath,
      artifactLabel: "android-quickjs-arm64",
    }),
    /native_runtime_artifact_stale:android-quickjs-arm64/,
  );

  const freshTime = new Date("2026-01-03T00:00:00.000Z");
  fs.utimesSync(artifactPath, freshTime, freshTime);
  const result = assertNativeRuntimeArtifactFresh({
    root: fixtureRoot,
    artifactPath,
    artifactLabel: "android-quickjs-arm64",
  });
  assert.equal(result.fresh, true);
  assert.equal(result.artifactPath, path.resolve(artifactPath));
  assert.ok(result.sourceNewestMtimeMs > 0);
  assert.ok(result.artifactNewestMtimeMs >= result.sourceNewestMtimeMs);

  const sources = collectNativeRuntimeSourceFiles(fixtureRoot).map(file => path.relative(fixtureRoot, file).replace(/\\/g, "/"));
  assert.ok(sources.includes("native/jsbradge_runtime/core/runtime.cpp"));
  assert.ok(sources.includes("native/jsbradge_runtime/SConstruct"));
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

const requiredCallSites = [
  ["tests/run-godot-android-embedded-export.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*androidNativeLib/],
  ["tests/run-godot-windows-embedded-export.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*sourceReleaseDll/],
  ["tools/native-runtime-variant/stage-native-runtime-variant.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*contract\.sourceArtifact/],
  ["tools/native-v8-target-evidence/collect-windows-target-evidence.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*runtimeArtifactPath/],
  ["tools/native-v8-target-evidence/collect-android-device-evidence.cjs", /assertNativeRuntimeArtifactFresh\(\{[\s\S]*runtimeArtifact/],
];

for (const [relativePath, pattern] of requiredCallSites) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(source, /native-runtime-artifact-freshness\.cjs/, `${relativePath} must import the native artifact freshness gate.`);
  assert.match(source, pattern, `${relativePath} must assert its target native runtime artifact is fresh before packaging or evidence collection.`);
}

console.log("Native runtime artifact freshness gate regression passed.");
