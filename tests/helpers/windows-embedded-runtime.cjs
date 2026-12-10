"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const runtimeRelativePath = "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll";
const digest = (algorithm, bytes) => crypto.createHash(algorithm).update(bytes).digest("hex");

function cleanWindowsExportDirectory(project, outputDir) {
  const base = path.resolve(project, "build");
  const target = path.resolve(outputDir);
  assert.ok(target.startsWith(base + path.sep), target);
  fs.rmSync(target, {recursive: true, force: true});
  fs.mkdirSync(target, {recursive: true});
}

function readSelectedRuntime(project) {
  const selection = JSON.parse(fs.readFileSync(path.join(project, "addons/godottsx_runtime/native-runtime-selection.json"), "utf8"));
  const source = path.join(project, runtimeRelativePath);
  const bytes = fs.readFileSync(source);
  const sha256 = digest("sha256", bytes);
  const staged = selection.activeArtifact !== undefined;
  if (staged) {
    assert.equal(selection.platform, "windows");
    assert.equal(selection.configuration, "release");
    assert.equal(selection.activeArtifact, runtimeRelativePath);
    assert.equal(selection.selectionPolicy, "no-fallback");
    assert.equal(selection.fallbackAllowed, false);
    assert.equal(selection.sha256, sha256, source);
    assert.equal(selection.sourceArtifactSha256, sha256, source);
  }
  const provenance = staged ? selection.sourceArtifactProvenance : JSON.parse(fs.readFileSync(source + ".provenance.json", "utf8"));
  assert.equal(selection.engine, "v8");
  assert.equal(provenance.artifactSha256, sha256, source);
  assert.equal(provenance.build.runtimeVariant, "v8");
  assert.equal(provenance.build.platform, "windows");
  assert.equal(provenance.build.target, "template_release");
  assert.equal(provenance.build.lifetimeBackend, "public-gdextension-v1");
  assert.equal(provenance.build.testProbes, false);
  if (!staged) assert.equal(provenance.build.bindingProfile, selection.bindingProfile);
  return {source, bytes, sha256, nativeTargetSmoke: selection.nativeTargetSmoke === true};
}

function installWindowsEmbeddedRuntime(project, exportDir) {
  const selected = readSelectedRuntime(project);
  const rootDll = path.join(exportDir, path.basename(selected.source));
  assert.equal(digest("sha256", fs.readFileSync(rootDll)), selected.sha256, rootDll);
  const target = path.join(exportDir, runtimeRelativePath);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(selected.source, target);
  assert.equal(digest("sha256", fs.readFileSync(target)), selected.sha256, target);
  return selected;
}

function validatePackedRuntime(entries, selected) {
  const entry = entries.find(item => item.path === runtimeRelativePath);
  assert.ok(entry, "PCK 缺少 " + runtimeRelativePath);
  assert.equal(entry.size, selected.bytes.length, entry.path);
  assert.equal(entry.md5, digest("md5", selected.bytes), entry.path);
  validateWindowsRuntimePackagePurity(entries, selected.nativeTargetSmoke);
}

function validateWindowsRuntimePackagePurity(entries, nativeTargetSmoke) {
  const forbiddenPatterns = [
    /^tests\//,
    /^tools\//,
    /^scenes\/native_script_slot\//,
    /^addons\/godottsx_editor\//,
    /^export_templates\//,
    /^addons\/godottsx_runtime\/bin\/windows\/debug(?:-v8)?\//,
    /(?:^|\/)extension_api\.json$/,
    /\.(?:lib|exp)$/,
    /(?:^|\/)~[^/]*$/,
    /(?:^|\/)scripts\/bridge\/(?!native_target_smoke\.gd(?:c|\.remap)?$)[^/]+\.gd(?:c|\.remap)?$/,
    /(?:^|\/)addons\/godottsx_runtime\/[^/]+\.gd(?:c|\.remap)?$/,
  ];
  if (!nativeTargetSmoke) {
    forbiddenPatterns.push(/(?:^|\/)native_target_smoke\.gd(?:c|\.remap)?$/);
  }
  for (const entry of entries) {
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(entry.path)) {
        throw new Error(`windows_runtime_variant_package_impure:${entry.path}`);
      }
    }
  }
}

function listPckEntries(pckPath) {
  const buffer = fs.readFileSync(pckPath);
  if (buffer.subarray(0, 4).toString("latin1") !== "GDPC") {
    throw new Error("windows_runtime_variant_pck_header_invalid");
  }
  const directoryOffset = Number(buffer.readBigUInt64LE(32));
  if (directoryOffset <= 0 || directoryOffset >= buffer.length) {
    throw new Error("windows_runtime_variant_pck_directory_invalid");
  }
  let cursor = directoryOffset;
  const entryCount = buffer.readUInt32LE(cursor);
  cursor += 4;
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    const pathLength = buffer.readUInt32LE(cursor);
    cursor += 4;
    const rawPath = buffer.subarray(cursor, cursor + pathLength);
    cursor += pathLength;
    const nulIndex = rawPath.indexOf(0);
    const pathBytes = nulIndex >= 0 ? rawPath.subarray(0, nulIndex) : rawPath;
    const entryPath = pathBytes.toString("utf8");
    cursor += 8;
    const size = Number(buffer.readBigUInt64LE(cursor));
    cursor += 8;
    const md5 = buffer.subarray(cursor, cursor + 16).toString("hex");
    cursor += 16;
    const flags = buffer.readUInt32LE(cursor);
    cursor += 4;
    entries.push({ path: entryPath, size, md5, flags });
  }
  if (cursor !== buffer.length) {
    throw new Error("windows_runtime_variant_pck_directory_trailing_data");
  }
  return entries;
}

function checkWindowsRuntimeSmoke(output, nativeTargetSmoke) {
  if (/GDExtension dynamic library not found|Error loading extension|Cannot get class 'GodotTSXRuntime'|No loader found for resource|Failed loading (?:resource|scene)|v8_runtime_dependency_missing|SCRIPT ERROR|\bERROR:/.test(output)) {
    throw new Error("windows_runtime_variant_startup_smoke_runtime_error");
  }
  if (nativeTargetSmoke) {
    for (const requiredLine of [
      "[godottsx-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled",
      "[godottsx-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed",
      "[godottsx-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok",
    ]) {
      if (!output.includes(requiredLine)) {
        throw new Error(`windows_runtime_variant_startup_smoke_evidence_missing:${requiredLine}`);
      }
    }
  }
}

module.exports = {checkWindowsRuntimeSmoke, cleanWindowsExportDirectory, installWindowsEmbeddedRuntime, listPckEntries, readSelectedRuntime, runtimeRelativePath, validatePackedRuntime, validateWindowsRuntimePackagePurity};
