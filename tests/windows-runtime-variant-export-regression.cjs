#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const exporter = require("../tools/native-runtime-variant/export-windows-runtime-variant.cjs");

const root = path.resolve(__dirname, "..");

const source = fs.readFileSync(path.join(root, "tools", "native-runtime-variant", "export-windows-runtime-variant.cjs"), "utf8");
assert.match(source, /cleanWindowsExportDirectory\(contract\.outputDir\)/);
assert.match(source, /materializeWindowsRuntimeArtifacts\(contract\)/);
assert.match(source, /validateWindowsRuntimeExport\(contract\)/);
assert.match(source, /exportOutput/);
assert.match(source, /windows_runtime_variant_pck_runtime_mismatch/);
assert.match(source, /windows_runtime_variant_export_runtime_loader_failed/);
assert.match(source, /selectionPolicy !== "no-fallback"/);
assert.match(source, /sourceArtifactProvenance/);
assert.match(source, /createWindowsV8BuildDescriptor/);
assert.match(source, /provenance\.build\?\.lifetimeBackend !== expectedBuild\.lifetimeBackend/);
assert.match(source, /validateWindowsRuntimePackagePurity/);
assert.match(source, /windows_runtime_variant_package_impure/);
assert.match(source, /runWindowsRuntimeExportSmoke/);
assert.match(source, /windows_runtime_variant_startup_smoke_runtime_error/);
assert.match(source, /windows_runtime_variant_startup_smoke_evidence_missing/);
assert.match(source, /resolveWindowsEngineTypedHostTemplateContract/);
assert.match(source, /windows_engine_typed_host_template_provenance_mismatch/);
assert.match(source, /engineTypedHostAbiSha256/);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-windows-runtime-export-"));
const outputDir = path.join(tempRoot, "build", "windows-embedded-js");
const staleLoadedRuntime = path.join(
  outputDir,
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release",
  "jsbradge_runtime.dll",
);
fs.mkdirSync(path.dirname(staleLoadedRuntime), { recursive: true });
fs.writeFileSync(staleLoadedRuntime, "stale non-v8 runtime\n", "utf8");

exporter.cleanWindowsExportDirectory(outputDir);
assert.equal(fs.existsSync(staleLoadedRuntime), false, "atomic export must remove a stale nested GDExtension DLL before export.");
assert.equal(fs.existsSync(outputDir), true);

assert.throws(
  () => exporter.validateWindowsRuntimePackagePurity([
    { path: "scripts/bridge/native_target_smoke.gdc" },
  ], false),
  /windows_runtime_variant_package_impure/,
);
assert.throws(
  () => exporter.validateWindowsRuntimePackagePurity([
    { path: "export_templates/windows_engine_typed_host_release.exe" },
  ], true),
  /windows_runtime_variant_package_impure/,
);

const contractProject = path.join(tempRoot, "contract-project");
const runtimePath = path.join(contractProject, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll");
const templatePath = path.join(contractProject, "export_templates/windows_engine_typed_host_release.exe");
const manifestPath = path.join(contractProject, "addons/jsbradge_runtime/native-runtime-selection.json");
const abiSha256 = "a".repeat(64);
fs.mkdirSync(path.dirname(runtimePath), { recursive: true });
fs.mkdirSync(path.dirname(templatePath), { recursive: true });
fs.writeFileSync(runtimePath, "runtime fixture\n", "utf8");
fs.writeFileSync(templatePath, "template fixture\n", "utf8");
fs.writeFileSync(path.join(contractProject, "export_presets.cfg"), [
  "[preset.1]",
  "name=\"Windows Embedded JS\"",
  "platform=\"Windows Desktop\"",
  "",
  "[preset.1.options]",
  "custom_template/release=\"res://export_templates/windows_engine_typed_host_release.exe\"",
  "",
].join("\n"));
const runtimeSha256 = sha256File(runtimePath);
const templateSha256 = sha256File(templatePath);
fs.writeFileSync(`${templatePath}.provenance.json`, `${JSON.stringify({
  schemaVersion: 1,
  platform: "windows",
  target: "template_release",
  arch: "x86_64",
  d3d12: false,
  godotJsModule: false,
  godotSourceHead: "001aa128b1cd80dc4e47e823c360bccf45ed6bad",
  customModule: "native/jsbradge_engine_typed_host",
  artifactSha256: templateSha256,
  projectArtifact: "export_templates/windows_engine_typed_host_release.exe",
  stagedArtifactSha256: templateSha256,
  engineTypedHostAbiSha256: abiSha256,
  inputFingerprint: "b".repeat(64),
}, null, 2)}\n`, "utf8");
fs.writeFileSync(manifestPath, `${JSON.stringify({
  platform: "windows",
  configuration: "release",
  selectionPolicy: "no-fallback",
  fallbackAllowed: false,
  activeArtifact: "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll",
  sourceArtifactSha256: runtimeSha256,
  sha256: runtimeSha256,
  sourceArtifactProvenance: {
    artifactSha256: runtimeSha256,
    engineTypedHostAbiSha256: abiSha256,
    build: {
      platform: "windows",
      target: "template_release",
      runtimeVariant: "v8",
      lifetimeBackend: "public-gdextension-v1",
      testProbes: false,
    },
  },
}, null, 2)}\n`, "utf8");
const contract = exporter.resolveWindowsRuntimeExportContract(
  contractProject,
  path.join(contractProject, "build/windows-embedded-js/JsBradge.exe"),
);
assert.equal(contract.engineTypedHostTemplate.sha256, templateSha256);
assert.equal(contract.engineTypedHostTemplate.engineTypedHostAbiSha256, abiSha256);
const badTemplateProvenance = JSON.parse(fs.readFileSync(`${templatePath}.provenance.json`, "utf8"));
badTemplateProvenance.engineTypedHostAbiSha256 = "c".repeat(64);
fs.writeFileSync(`${templatePath}.provenance.json`, `${JSON.stringify(badTemplateProvenance, null, 2)}\n`, "utf8");
assert.throws(
  () => exporter.resolveWindowsRuntimeExportContract(
    contractProject,
    path.join(contractProject, "build/windows-embedded-js/JsBradge.exe"),
  ),
  /windows_engine_typed_host_template_provenance_mismatch/,
);
assert.doesNotThrow(() => exporter.validateWindowsRuntimePackagePurity([
  { path: "scripts/bridge/native_target_smoke.gdc" },
  { path: "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll" },
], true));
assert.throws(
  () => exporter.validateWindowsRuntimePackagePurity([
    { path: "addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll" },
  ], true),
  /windows_runtime_variant_package_impure/,
);

console.log("Windows runtime 变体原子导出回归门禁通过。");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
