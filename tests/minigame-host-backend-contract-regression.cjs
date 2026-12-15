const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeBackend = require(path.join(root, "mini-game-host", "shared-sdk", "runtime-backend.js"));

const wechat = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "wechat",
  bundleName: "runtime-probe",
});

assert.deepEqual(wechat.backend, {
  id: "wechat-minigame",
  kind: "minigame-host",
  engine: "wechat-jsvm",
});
assert.equal(wechat.kind, "minigame-host");
assert.equal(wechat.engine, "wechat-jsvm");
assert.equal(wechat.bundleName, "runtime-probe");
assert.equal(wechat.embeddedJsEngineIncluded, false);

const douyin = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "douyin",
  bundleName: "runtime-probe",
});

assert.equal(douyin.backend.engine, "douyin-jsvm");
assert.equal(douyin.kind, "minigame-host");
assert.equal(douyin.engine, "douyin-jsvm");

const windows = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows" });
assert.deepEqual(pickManifestContractFields(windows), {
  id: "windows-v8",
  platform: "windows",
  kind: "native-embedded",
  engine: "v8",
  requestedEngine: "v8",
  availableEngines: ["quickjs-ng", "v8"],
  embeddedJsEngineIncluded: true,
  runtimeContract: "godottsx-jsenv-v1",
});
assert.equal(windows.commercialSelectable, false);
assert.equal(windows.artifactKind, "gdextension-dynamic-library");
assert.equal(windows.buildGate, "test:windows-v8-development-stage");
assert.equal(windows.selectionPolicy, "no-fallback");
assert.equal(windows.fallbackAllowed, false);
assert.equal(windows.fallbackApplied, false);

const android = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android" });
assert.equal(android.kind, "native-embedded");
assert.equal(android.engine, "v8");

assert.throws(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "native/quickjs-ng.dll"]),
  /embedded_js_engine_artifact_forbidden/,
);
assert.doesNotThrow(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "godottsx_minigame_js_resources/entry.js"]),
);

function pickManifestContractFields(manifest) {
  return {
    id: manifest.id,
    platform: manifest.platform,
    kind: manifest.kind,
    engine: manifest.engine,
    requestedEngine: manifest.requestedEngine,
    availableEngines: manifest.availableEngines,
    embeddedJsEngineIncluded: manifest.embeddedJsEngineIncluded,
    runtimeContract: manifest.runtimeContract,
  };
}

console.log("MiniGameHostBackend contract regression passed.");
