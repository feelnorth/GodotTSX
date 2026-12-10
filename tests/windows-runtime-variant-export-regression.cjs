#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const exporter = require("./helpers/windows-embedded-runtime.cjs");
const runner = fs.readFileSync(path.join(__dirname, "run-godot-windows-embedded-export.cjs"), "utf8");
for (const step of ["cleanWindowsExportDirectory", "installWindowsEmbeddedRuntime", "validatePackedRuntime", "checkWindowsRuntimeSmoke", "inspectOfficialWindowsTemplate", "inspectCurrentValidationHost"]) assert.ok(runner.includes(step + "("), step);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-windows-runtime-export-"));
const outputDir = path.join(tempRoot, "build", "windows-embedded-js");
const staleLoadedRuntime = path.join(
  outputDir,
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release",
  "godottsx_runtime.dll",
);
fs.mkdirSync(path.dirname(staleLoadedRuntime), { recursive: true });
fs.writeFileSync(staleLoadedRuntime, "stale non-v8 runtime\n", "utf8");

exporter.cleanWindowsExportDirectory(tempRoot, outputDir);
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

const resource = exporter.runtimeRelativePath;
const source = path.join(tempRoot, resource);
const selectionFile = path.join(tempRoot, "addons/godottsx_runtime/native-runtime-selection.json");
const bytes = Buffer.from("export fixture");
const sha = crypto.createHash("sha256").update(bytes).digest("hex");
const md5 = crypto.createHash("md5").update(bytes).digest("hex");
const build = {runtimeVariant: "v8", platform: "windows", target: "template_release", lifetimeBackend: "public-gdextension-v1", testProbes: false, bindingProfile: "compact"};
const receipt = {artifactSha256: sha, build};
const selection = {platform: "windows", configuration: "release", activeArtifact: resource, selectionPolicy: "no-fallback", fallbackAllowed: false, engine: "v8", sha256: sha, sourceArtifactSha256: sha, sourceArtifactProvenance: receipt};
fs.mkdirSync(path.dirname(source), {recursive: true});
fs.writeFileSync(source, bytes);
fs.writeFileSync(selectionFile, JSON.stringify(selection));
const rootDll = path.join(outputDir, path.basename(source));
fs.writeFileSync(rootDll, "stale");
assert.throws(() => exporter.installWindowsEmbeddedRuntime(tempRoot, outputDir), assert.AssertionError);
fs.writeFileSync(rootDll, bytes);
const selected = exporter.installWindowsEmbeddedRuntime(tempRoot, outputDir);
assert.deepEqual(fs.readFileSync(staleLoadedRuntime), bytes);
exporter.validatePackedRuntime([{path: resource, size: bytes.length, md5}], selected);
for (const entries of [[], [{path: resource, size: bytes.length - 1, md5}], [{path: resource, size: bytes.length, md5: "0".repeat(32)}]]) assert.throws(() => exporter.validatePackedRuntime(entries, selected), assert.AssertionError);
for (const change of [{selectionPolicy: "fallback"}, {fallbackAllowed: true}, {sourceArtifactSha256: "0".repeat(64)}, {sourceArtifactProvenance: {...receipt, build: {...build, lifetimeBackend: "unknown"}}}]) {
  fs.writeFileSync(selectionFile, JSON.stringify({...selection, ...change}));
  assert.throws(() => exporter.readSelectedRuntime(tempRoot), assert.AssertionError);
}
fs.writeFileSync(selectionFile, JSON.stringify({engine: "v8", bindingProfile: "compact"}));
fs.writeFileSync(source + ".provenance.json", JSON.stringify(receipt));
assert.equal(exporter.readSelectedRuntime(tempRoot).sha256, sha);
assert.throws(() => exporter.checkWindowsRuntimeSmoke("Error loading extension", false), /startup_smoke_runtime_error/);
assert.throws(() => exporter.checkWindowsRuntimeSmoke("", true), /startup_smoke_evidence_missing/);
assert.doesNotThrow(() => exporter.validateWindowsRuntimePackagePurity([
  { path: "scripts/bridge/native_target_smoke.gdc" },
  { path: "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll" },
], true));
assert.throws(
  () => exporter.validateWindowsRuntimePackagePurity([
    { path: "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll" },
  ], true),
  /windows_runtime_variant_package_impure/,
);

fs.rmSync(tempRoot, {recursive: true, force: true});
console.log("官方 Windows 导出包纯度、加载证据和 DLL 校验通过。");
