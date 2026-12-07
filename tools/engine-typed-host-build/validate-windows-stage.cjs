#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const profileArguments = process.argv.slice(2);
assert.ok(profileArguments.length <= 3 && new Set(profileArguments.map(value => value.split("=")[0])).size === profileArguments.length &&
  profileArguments.every(value => /^--binding-profile=(?:compact|speed)$/.test(value) || value === "--direct-engine-calls" || value === "--runtime-only"),
  "Windows stage validator only accepts --binding-profile=compact|speed, --direct-engine-calls and --runtime-only.");
const bindingProfile = profileArguments.find(value => value.startsWith("--binding-profile="))?.slice("--binding-profile=".length) || "compact";
const directEngineCalls = profileArguments.includes("--direct-engine-calls");
const runtimeOnly = profileArguments.includes("--runtime-only");
assert.ok(!directEngineCalls || bindingProfile === "speed",
  "--direct-engine-calls requires --binding-profile=speed.");
const buildInputPaths = windowsV8RuntimeBuildInputPaths(root);
const expectedEngineTypedHostAbiSha256 = sha256(
  path.join(root, "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h"),
);
const expectedEngineObjectHostAbiSha256 = sha256(
  path.join(root, "native/godottsx_runtime/core/godottsx_engine_object_host_abi.h"),
);
const artifacts = [false, true].map(testProbes => {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes, directEngineCalls });
  return { label: artifact.artifactLabel, path: artifact.artifactPath, testProbes };
});

const evidence = artifacts.map((artifact) => {
  const freshness = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: artifact.path,
    artifactLabel: artifact.label,
    requireProvenance: true,
    expectedBuild: createWindowsV8BuildDescriptor({ testProbes: artifact.testProbes, bindingProfile, directEngineCalls }),
    buildInputPaths,
  });
  assert.equal(freshness.fresh, true);
  assert.equal(freshness.provenanceValid, true);
  const provenance = readJson(`${artifact.path}.provenance.json`, `${artifact.label} provenance`);
  assert.equal(provenance.inputFingerprint, freshness.provenance.inputFingerprint);
  return {
    label: artifact.label,
    sha256: sha256(artifact.path),
    inputFingerprint: provenance.inputFingerprint,
    provenance,
  };
});

assert.notEqual(evidence[0].sha256, evidence[1].sha256, "正式 DLL 与 test-probes DLL 不得相同");
assert.equal(evidence[0].provenance.sourceFingerprint, evidence[1].provenance.sourceFingerprint,
  "Selected release and test-probes must come from the same Runtime source.");
for (const item of evidence) {
  assert.equal(item.provenance.engineTypedHostAbiSha256, expectedEngineTypedHostAbiSha256);
  assert.equal(item.provenance.engineObjectHostAbiSha256, expectedEngineObjectHostAbiSha256);
  console.log(`${item.label}:sha256=${item.sha256}:input=${item.inputFingerprint}`);
}

// Public deployment does not depend on these two private, non-comparator hosts.
// The canonical runner separately checks the actual common GodotJS host.
const hostEvidence = (runtimeOnly ? [] : [
  {
    label: "windows-editor",
    provenancePath: path.join(
      root,
      ".generated-checks/engine-typed-host-build/windows-editor.provenance.json",
    ),
  },
  {
    label: "windows-template-release",
    provenancePath: path.join(
      root,
      ".generated-checks/engine-typed-host-build/windows-template-release.provenance.json",
    ),
  },
]).map((host) => {
  const provenance = readJson(host.provenancePath, `${host.label} provenance`);
  assert.equal(provenance.platform, "windows");
  assert.equal(provenance.arch, "x86_64");
  assert.equal(provenance.godotJsModule, false);
  assert.equal(provenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
  assert.equal(provenance.engineTypedHostAbiSha256, expectedEngineTypedHostAbiSha256);
  assert.equal(provenance.engineObjectHostAbiSha256, expectedEngineObjectHostAbiSha256);
  assert.deepEqual(provenance.compilerEnvironment, {
    CL: "/cgthreads1",
    _CL_: null,
  });
  const artifactPath = path.join(root, provenance.artifact);
  assert.equal(sha256(artifactPath), provenance.artifactSha256, `${host.label} artifact SHA 不匹配`);
  return {
    label: host.label,
    artifactSha256: provenance.artifactSha256,
    inputFingerprint: provenance.inputFingerprint,
  };
});
for (const host of hostEvidence) {
  console.log(`${host.label}:sha256=${host.artifactSha256}:input=${host.inputFingerprint}`);
}
console.log("Windows V8 阶段产物新鲜度与来源证明校验通过。");

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取 ${label}：${message}`);
  }
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
