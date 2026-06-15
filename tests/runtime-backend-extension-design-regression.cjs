#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const docsPath = path.join(root, "docs/project/native-runtime-backend-extension-contract.md");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const v8TargetEvidence = readJsonIfExists(".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json");
const jscTargetEvidence = readJsonIfExists(".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json");
const nativeTargetEvidence = readJsonIfExists(".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json");

const matrix = runtimeBackend.createNativeRuntimeCapabilityMatrix();
assert.equal(matrix.editor.quickjsNg.implemented, true);
assert.equal(matrix.windows.quickjsNg.implemented, true);
assert.equal(matrix.android.quickjsNg.implemented, true);
assert.equal(matrix.ios.javascriptCore.implemented, true);
assert.equal(matrix.macos.javascriptCore.implemented, true);

for (const [platform, capabilities] of Object.entries(matrix)) {
  for (const capability of Object.values(capabilities)) {
    assert.equal(capability.selectionPolicy, "no-fallback", `${platform}:${capability.engine} must reject fallback selection.`);
    assert.equal(capability.fallbackAllowed, false, `${platform}:${capability.engine} must not silently fallback.`);
    assert.equal(typeof capability.commercialSelectable, "boolean", `${platform}:${capability.engine} must declare commercial selectability.`);
    assert.equal(typeof capability.artifactKind, "string", `${platform}:${capability.engine} must declare runtime artifact kind.`);
    assert.equal(typeof capability.buildGate, "string", `${platform}:${capability.engine} must declare build gate.`);
    if (!capability.buildGate.startsWith("manual:")) {
      assert.ok(packageJson.scripts[capability.buildGate], `${platform}:${capability.engine} buildGate must reference an existing npm script or use manual:*`);
    }
    if (capability.implemented) {
      assert.equal(capability.status, "implemented");
      const targetEvidenceReady = capability.targetEvidenceRequired !== true || capability.targetEvidenceClosed === true;
      if (capability.dependencyStatus === "present" && targetEvidenceReady) {
        assert.equal(capability.commercialSelectable, true, `${platform}:${capability.engine} should be selectable when implemented dependencies are present.`);
      } else {
        assert.equal(capability.commercialSelectable, false, `${platform}:${capability.engine} must not be selectable before dependencies and target evidence are present.`);
      }
    } else {
      assert.equal(capability.commercialSelectable, false, `${platform}:${capability.engine} must not be selectable before implementation.`);
      assert.match(capability.status, /not-implemented|planned/);
    }
  }
}

const windowsQuickjsManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "quickjs-ng" });
assert.equal(windowsQuickjsManifest.selectionPolicy, "no-fallback");
assert.equal(windowsQuickjsManifest.fallbackApplied, false);
assert.equal(windowsQuickjsManifest.commercialSelectable, true);
assert.equal(windowsQuickjsManifest.artifactKind, "gdextension-dynamic-library");
assert.equal(windowsQuickjsManifest.buildGate, "test:godot-windows-embedded-export");

const windowsV8Manifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "v8" });
assert.equal(windowsV8Manifest.selectionPolicy, "no-fallback");
assert.equal(windowsV8Manifest.fallbackApplied, false);
assert.equal(windowsV8Manifest.commercialSelectable, v8TargetEvidence?.platforms?.windows?.closed === true);
assert.equal(windowsV8Manifest.artifactKind, "gdextension-dynamic-library");
assert.equal(windowsV8Manifest.buildGate, "test:native-v8-runtime");
assert.equal(windowsV8Manifest.targetEvidenceGate, "test:native-v8-target-evidence");
assert.equal(windowsV8Manifest.targetEvidenceStatus, v8TargetEvidence?.platforms?.windows?.closed === true ? "closed" : "pending-target-evidence");

const androidV8Manifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android", engine: "v8" });
assert.equal(androidV8Manifest.selectionPolicy, "no-fallback");
assert.equal(androidV8Manifest.fallbackApplied, false);
assert.equal(androidV8Manifest.commercialSelectable, v8TargetEvidence?.platforms?.android?.closed === true);
assert.equal(androidV8Manifest.artifactKind, "gdextension-shared-object");
assert.equal(androidV8Manifest.buildGate, "test:native-v8-runtime");
assert.equal(androidV8Manifest.targetEvidenceGate, "test:native-v8-target-evidence");
assert.equal(androidV8Manifest.targetEvidenceStatus, v8TargetEvidence?.platforms?.android?.closed === true ? "closed" : "pending-target-evidence");

const iosJscManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "javascriptcore" });
assert.equal(iosJscManifest.selectionPolicy, "no-fallback");
assert.equal(iosJscManifest.fallbackApplied, false);
assert.equal(iosJscManifest.commercialSelectable, jscTargetEvidence?.platforms?.ios?.closed === true);
assert.equal(iosJscManifest.artifactKind, "system-framework");
assert.equal(iosJscManifest.buildGate, "test:native-javascriptcore-runtime");
assert.equal(iosJscManifest.targetEvidenceGate, "test:native-jsc-target-evidence");
assert.equal(iosJscManifest.targetEvidenceStatus, jscTargetEvidence?.platforms?.ios?.closed === true ? "closed" : "pending-target-evidence");

const iosQuickjsManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "quickjs-ng" });
assert.equal(iosQuickjsManifest.commercialSelectable, nativeTargetEvidence?.platforms?.ios?.closed === true);
assert.equal(iosQuickjsManifest.targetEvidenceGate, "test:native-target-platform-evidence");
assert.equal(iosQuickjsManifest.targetEvidenceStatus, nativeTargetEvidence?.platforms?.ios?.closed === true ? "closed" : "pending-target-evidence");

const macosQuickjsManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "macos", engine: "quickjs-ng" });
assert.equal(macosQuickjsManifest.commercialSelectable, nativeTargetEvidence?.platforms?.macos?.closed === true);
assert.equal(macosQuickjsManifest.targetEvidenceGate, "test:native-target-platform-evidence");
assert.equal(macosQuickjsManifest.targetEvidenceStatus, nativeTargetEvidence?.platforms?.macos?.closed === true ? "closed" : "pending-target-evidence");

assert.ok(fs.existsSync(docsPath), "原生 runtime 后端扩展契约文档必须存在。");
const docs = fs.readFileSync(docsPath, "utf8");
assert.match(docs, /# 原生 JS Runtime 后端扩展契约/);
assert.match(docs, /不允许静默 fallback/);
assert.match(docs, /QuickJS-ng/);
assert.match(docs, /V8/);
assert.match(docs, /JavaScriptCore/);
assert.match(docs, /commercialSelectable/);
assert.match(docs, /buildGate/);
assert.match(docs, /iOS\/macOS/);
assert.match(docs, /NativeJsRuntimeBackend/);
assert.match(docs, /QuickJsRuntime/);
assert.match(docs, /get_backend_descriptor\(\)/);
assert.match(docs, /selectionStatus/);
assert.match(docs, /embeddedJsEngineIncluded/);
assert.match(docs, /runtimeContract/);
assert.match(docs, /targetEvidenceGate/);
assert.match(docs, /targetEvidenceStatus/);
assert.match(docs, /目标运行证据/);
for (const forbiddenWord of ["MVP", "demo", "样板"]) {
  assert.equal(docs.includes(forbiddenWord), false, `原生运行时后端扩展契约不能包含临时性质表述：${forbiddenWord}`);
}
assert.doesNotMatch(docs, createVisibleMojibakePattern(), "原生运行时后端扩展契约必须保持可读中文。");

function assertNativeEngineNotImplemented(platform, engine, buildGate) {
  assert.throws(
    () => runtimeBackend.createNativeRuntimeBackendManifest({ platform, engine }),
    error => {
      assert.match(error.message, /native_engine_not_implemented/);
      assert.equal(error.code, "native_engine_not_implemented");
      assert.equal(error.platform, platform);
      assert.equal(error.engine, engine);
      assert.equal(error.fallbackApplied, false);
      assert.equal(error.selectionPolicy, "no-fallback");
      assert.equal(error.buildGate, buildGate);
      assert.ok(Array.isArray(error.availableEngines));
      assert.ok(error.availableEngines.includes(engine));
      return true;
    },
  );
}

console.log("Runtime backend extension design regression passed.");

function readJsonIfExists(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}
