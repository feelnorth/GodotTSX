const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeBackend = require(path.join(root, "mini-game-host", "shared-sdk", "runtime-backend.js"));

const wechat = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "wechat",
  bundleName: "puerts-basketball",
});

assert.deepEqual(wechat.backend, {
  id: "wechat-minigame",
  kind: "minigame-host",
  engine: "wechat-jsvm",
});
assert.equal(wechat.bundleName, "puerts-basketball");
assert.equal(wechat.embeddedJsEngineIncluded, false);

const douyin = runtimeBackend.createMiniGameRuntimeBackendManifest({
  platform: "douyin",
  bundleName: "puerts-basketball",
});

assert.equal(douyin.backend.engine, "douyin-jsvm");
assert.throws(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "native/quickjs-ng.dll"]),
  /embedded_js_engine_artifact_forbidden/,
);
assert.doesNotThrow(
  () => runtimeBackend.assertNoEmbeddedJsEngineArtifacts(["godot/index.wasm", "puerts_minigame_js_resources/entry.js"]),
);

console.log("MiniGameHostBackend contract regression passed.");
