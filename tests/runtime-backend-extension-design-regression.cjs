#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const docsPath = path.join(root, "docs/project/native-runtime-backend-extension-contract.md");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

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
      if (capability.dependencyStatus === "present") {
        assert.equal(capability.commercialSelectable, true, `${platform}:${capability.engine} should be selectable when implemented dependencies are present.`);
      } else {
        assert.equal(capability.commercialSelectable, false, `${platform}:${capability.engine} must not be selectable before dependencies are present.`);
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
assert.equal(windowsV8Manifest.commercialSelectable, false);
assert.equal(windowsV8Manifest.artifactKind, "gdextension-dynamic-library");
assert.equal(windowsV8Manifest.buildGate, "test:native-v8-runtime");

const androidV8Manifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android", engine: "v8" });
assert.equal(androidV8Manifest.selectionPolicy, "no-fallback");
assert.equal(androidV8Manifest.fallbackApplied, false);
assert.equal(androidV8Manifest.commercialSelectable, false);
assert.equal(androidV8Manifest.artifactKind, "gdextension-shared-object");
assert.equal(androidV8Manifest.buildGate, "test:native-v8-runtime");

const iosJscManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "javascriptcore" });
assert.equal(iosJscManifest.selectionPolicy, "no-fallback");
assert.equal(iosJscManifest.fallbackApplied, false);
assert.equal(iosJscManifest.commercialSelectable, false);
assert.equal(iosJscManifest.artifactKind, "system-framework");
assert.equal(iosJscManifest.buildGate, "test:native-javascriptcore-runtime");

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
assert.doesNotMatch(docs, /MVP|demo|样板|锟|鍘|鍚|绔|涓|闈|瀹|瑕|鏍|戠|€|乄|丄|乵/);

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
