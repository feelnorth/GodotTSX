#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const extensionRoot = path.join(root, "native", "godottsx_benchmark_evidence");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const {
  resolveBenchmarkEvidenceExtensionEvidence,
} = require(path.join(root, "tools", "windows-v8-benchmark-core", "report-writer.cjs"));

for (const relativePath of [
  "SConstruct",
  "src/godottsx_benchmark_evidence.cpp",
  "src/godottsx_benchmark_evidence.h",
  "src/register_types.cpp",
  "src/register_types.h",
  "godottsx_benchmark_evidence.gdextension",
]) {
  assert.ok(fs.existsSync(path.join(extensionRoot, relativePath)), `${relativePath} missing`);
}

assert.equal(
  packageJson.scripts?.["build:windows-benchmark-evidence-extension"],
  "node tools/windows-v8-benchmark-core/build-windows-evidence-extension.cjs",
);

const descriptorEvidence = {
  path: "project/addons/godottsx_benchmark_evidence/godottsx_benchmark_evidence.gdextension",
  bytes: 376,
  sha256: "a".repeat(64),
};
const libraryEvidence = {
  path: "project/addons/godottsx_benchmark_evidence/bin/windows/release/godottsx_benchmark_evidence.dll",
  bytes: 324608,
  sha256: "b".repeat(64),
};
assert.deepEqual(
  resolveBenchmarkEvidenceExtensionEvidence({ files: [descriptorEvidence, libraryEvidence] }),
  { descriptor: descriptorEvidence, library: libraryEvidence },
);
for (const invalidManifest of [
  { files: [descriptorEvidence] },
  { files: [libraryEvidence] },
  { files: [descriptorEvidence, descriptorEvidence, libraryEvidence] },
  { files: [descriptorEvidence, { ...libraryEvidence, sha256: "invalid" }] },
]) {
  assert.throws(
    () => resolveBenchmarkEvidenceExtensionEvidence(invalidManifest),
    /evidence extension|descriptor|library|sha-256|manifest/i,
  );
}

const reportWriterSource = fs.readFileSync(
  path.join(root, "tools", "windows-v8-benchmark-core", "report-writer.cjs"),
  "utf8",
);
assert.match(reportWriterSource, /evidenceExtension:\s*resolveBenchmarkEvidenceExtensionEvidence\(generatedInputs\)/u);
const source = fs.readFileSync(
  path.join(extensionRoot, "src", "godottsx_benchmark_evidence.cpp"),
  "utf8",
);
for (const required of [
  "CreateFileW",
  "GetNamedPipeServerProcessId",
  "GODOTTSX_WINDOWS_RAW_STREAM_PIPE_NAME",
  "GODOTTSX_WINDOWS_JOB_SUPERVISOR_PID",
  "named-pipe-raw-stream-v1",
  "JSB1",
  "OKAY",
]) {
  assert.match(source, new RegExp(required), `Evidence extension is missing ${required}`);
}
assert.match(
  source,
  /header\[0\]\s*=\s*'J';[\s\S]*header\[1\]\s*=\s*'R';[\s\S]*header\[2\]\s*=\s*'A';[\s\S]*header\[3\]\s*=\s*'W';/u,
);
assert.match(source, /server_process_id\s*!=\s*expected_supervisor_pid/u);
assert.doesNotMatch(
  source,
  /powershell|FileAccess|rawSamplePath|fopen|ofstream|measure_native_node3d|native-godot-cpp-node3d/iu,
);

for (const runnerName of ["godottsx-runner.cjs", "godotjs-runner.cjs"]) {
  const runnerSource = fs.readFileSync(
    path.join(root, "tools", "windows-v8-benchmark-core", runnerName),
    "utf8",
  );
  assert.match(runnerSource, /stageBenchmarkEvidenceExtension/u);
  assert.match(runnerSource, /publish_raw_sample/u);
  assert.doesNotMatch(
    runnerSource,
    /GODOTTSX_WINDOWS_RAW_ATTESTATION_CLIENT|nativeObjectLifecycleControl|measure_native_node3d/u,
  );
}

assert.equal(
  fs.existsSync(
    path.join(
      root,
      "tools",
      "windows-v8-benchmark-core",
      "windows-raw-writer-attestation-client.ps1",
    ),
  ),
  false,
  "The deprecated PowerShell parent-attestation client must be removed",
);

console.log("Windows benchmark evidence extension regression tests passed.");
