#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  createWindowsV8BuildDescriptor,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "..");
const {inspectCurrentValidationHost} = require("./helpers/v8-validation-host.cjs");
const {inspectOfficialWindowsTemplate} = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");
require("./official-godot-receipts-regression.cjs").runReceiptRegression(false);
for (const inspect of [inspectCurrentValidationHost, inspectOfficialWindowsTemplate]) {
  const missing = path.join(root, ".generated-checks", "missing-official-godot", "missing.exe");
  assert.throws(() => inspect(missing), error => error.message.includes(missing));
}
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const validatorPath = path.join(
  root,
  "tools/engine-typed-host-build/validate-windows-stage.cjs",
);
const registry = JSON.parse(fs.readFileSync(path.join(root, "third_party/godot-engine-patches/registry.json"), "utf8"));
const patch = registry.patches.find(item => item.id === "gdextension-methodbind-release-argument-types");
assert.ok(patch);
const bytes = fs.readFileSync(path.join(root, patch.file), "utf8").replace(/\r\n/g, "\n");
assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), patch.lfSha256);
const validatorSource = fs.readFileSync(validatorPath, "utf8");
for (const marker of [
  "windowsV8RuntimeArtifactDefinition",
  "bindingProfile",
  "requireProvenance: true",
  "createWindowsV8BuildDescriptor",
  "windowsV8RuntimeBuildInputPaths",
  "engineObjectHostAbiSha256",
]) {
  assert.match(validatorSource, new RegExp(marker, "u"), `Windows V8 校验器缺少 ${marker}`);
}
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
assert.equal(createWindowsV8BuildDescriptor({ testProbes: true }).testProbes, true);
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
assert.equal(windowsV8RuntimeArtifactDefinition(root).artifactLabel, "windows-release-v8");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { testProbes: true }).artifactLabel, "windows-release-v8-test-probes");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" }).artifactLabel, "windows-release-v8-speed");
assert.equal(windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", valueFast: true }).artifactLabel, "windows-release-v8-speed-value-fast");

const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo/export_presets.cfg"), "utf8");
const windowsPreset = exportPresets.split(/^\[preset\.\d+\]\s*$/m).find(section => section.includes('name="Windows Embedded JS"'));
assert.ok(windowsPreset);
assert.match(windowsPreset, /^custom_template\/release=""\s*$/mu);
assert.match(windowsPreset, /exclude_filter="[^"]*export_templates\/\*\*/u);
const stageGate = packageJson.scripts["test:engine-typed-host-windows-stage"] || "";
for (const required of [
  "engine-typed-host-windows-stage-regression.cjs",
  "public-gdextension-migration-regression.cjs",
  "windows-runtime-variant-export-regression.cjs",
  "node tools/engine-typed-host-build/validate-windows-stage.cjs --runtime-only",
  "generate:godot-full-api-registry",
  "generate:godot-typed-bindings:windows",
  "generate:engine-typed-host-signature-analysis",
  "engine-typed-host-signature-analysis-regression.cjs",
  "engine-typed-host-regression.cjs",
  "engine-object-host-regression.cjs",
  "engine-typed-host-two-scalar-regression.cjs",
  "engine-typed-host-two-scalar-return-regression.cjs",
  "engine-typed-host-multi-scalar-regression.cjs",
  "engine-typed-host-object-singleton-regression.cjs",
  "engine-typed-host-basic-value-regression.cjs",
  "engine-typed-host-complex-container-regression.cjs",
  "engine-typed-host-full-closed-method-regression.cjs",
  "engine-typed-host-static-method-regression.cjs",
  "test:engine-object-host-runtime",
  "test:engine-object-host-arena",
]) {
  assert.match(stageGate, new RegExp(required, "u"), `Windows 阶段聚合门禁缺少 ${required}`);
}
assert.ok(
  stageGate.indexOf("generate:godot-typed-bindings") <
    stageGate.indexOf("node tools/engine-typed-host-build/validate-windows-stage.cjs --runtime-only"),
  "Windows V8 产物新鲜度必须在 binding 生成步骤之后校验",
);
assert.equal(
  (stageGate.match(/generate:godot-typed-bindings/g) || []).length,
  1,
  "Windows 阶段聚合门禁只能生成一次 typed binding。",
);
assert.doesNotMatch(stageGate, /build:|android|wechat|douyin|web|native-runtime-build-toolchain/u);

console.log("Engine Typed Host Windows V8 阶段聚合门禁契约通过。");
