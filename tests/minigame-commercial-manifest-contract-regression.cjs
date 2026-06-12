#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const {
  createCommercialManifest,
  FINAL_COMMERCIAL_BLOCKERS,
  validateCommercialManifest,
} = require("../mini-game-host/shared-sdk/commercial-manifest.js");

assert.deepEqual(FINAL_COMMERCIAL_BLOCKERS, [
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
  "ios-device-validation-required",
  "macos-runner-validation-required",
]);

assert.equal(
  packageJson.scripts["test:minigame-commercial-manifest-contract"],
  "node tests/minigame-commercial-manifest-contract-regression.cjs",
);

for (const [id, manifestPath, expectedEngine] of [
  ["wechat", "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json", "wechat-jsvm"],
  ["douyin", "godot-js-bridge-demo/build/douyingame/jsbradge.package.json", "douyin-jsvm"],
]) {
  const manifest = readJson(manifestPath);
  assert.ok(manifest.commercialManifest, `${id} package must include commercialManifest.`);
  validateCommercialManifest(manifest.commercialManifest);
  assert.equal(manifest.commercialManifest.schemaVersion, 1);
  assert.equal(manifest.commercialManifest.platform, id);
  assert.equal(manifest.commercialManifest.runtimeBackend.kind, "minigame-host");
  assert.equal(manifest.commercialManifest.runtimeBackend.engine, expectedEngine);
  assert.equal(manifest.commercialManifest.runtimeBackend.embeddedJsEngineIncluded, false);
  assert.equal(manifest.commercialManifest.typescript.businessOwner, "typescript");
  assert.match(manifest.commercialManifest.typescript.tsBundleDigest, /^[a-f0-9]{64}$/);
  assert.equal(manifest.commercialManifest.typescript.scriptSlotsIncluded, true);
  assert.equal(manifest.commercialManifest.godot.dispatcher.backend, "web-wasm-cpp");
  assert.equal(manifest.commercialManifest.godot.dispatcher.contract, "jsbradge-papi-dispatch-v1");
  assert.equal(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
  assert.equal(manifest.commercialManifest.godot.dispatcher.gdscriptSemanticFallbackAllowed, false);
  assert.deepEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
    target: "godot/jsbradge_runtime.wasm",
    sha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", `${id === "wechat" ? "wechatgame" : "douyingame"}`, "godot", "jsbradge_runtime.wasm")),
    size: fs.statSync(path.join(root, "godot-js-bridge-demo", "build", `${id === "wechat" ? "wechatgame" : "douyingame"}`, "godot", "jsbradge_runtime.wasm")).size,
    compressedTarget: id === "wechat" ? "godot/jsbradge_runtime.wasm.br" : null,
    compressedSha256: id === "wechat"
      ? fileSha256(path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "jsbradge_runtime.wasm.br"))
      : null,
    compressedSize: id === "wechat"
      ? fs.statSync(path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "jsbradge_runtime.wasm.br")).size
      : null,
  });
  assert.deepEqual(manifest.commercialManifest.godot.dispatcher.requiredSmoke, {
    op: "papi.node.get",
    target: "BasketballController",
    dispatcherBackend: "web-wasm-cpp",
    result: "ok",
  });
  assert.equal(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
  assert.equal(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
  assert.equal(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
  assert.equal(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
  assert.equal(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
  assert.equal(manifest.commercialManifest.currentPlatformCommercialBaselineClosed, true);
  assert.equal(manifest.commercialManifest.finalCommercialClosed, false);
  assert.deepEqual(manifest.commercialManifest.finalBlockers, FINAL_COMMERCIAL_BLOCKERS);
}

const sample = createCommercialManifest({
  platform: "wechat",
  runtimeBackend: { kind: "minigame-host", engine: "wechat-jsvm", embeddedJsEngineIncluded: false },
  scriptBusinessOwner: "typescript",
  tsBundle: { digest: "a".repeat(64) },
  godot: {
    mainScene: "res://scenes/main.tscn",
    mainPack: "godot/index.pck",
    dispatcher: {
      backend: "web-wasm-cpp",
      contract: "jsbradge-papi-dispatch-v1",
      owner: "godot-web-wasm",
      gdscriptSemanticFallbackAllowed: false,
      artifact: {
        target: "godot/jsbradge_runtime.wasm",
        sha256: "b".repeat(64),
        size: 2557726,
        compressedTarget: "godot/jsbradge_runtime.wasm.br",
        compressedSha256: "c".repeat(64),
        compressedSize: 454261,
      },
    },
  },
  renderStrategy: { mode: "godot-webgl-direct" },
});
assert.doesNotThrow(() => validateCommercialManifest(sample));

const missingSmoke = JSON.parse(JSON.stringify(sample));
delete missingSmoke.godot.dispatcher.requiredSmoke;
assert.throws(
  () => validateCommercialManifest(missingSmoke),
  /dispatcher smoke/,
);

const wrongSmokeBackend = JSON.parse(JSON.stringify(sample));
wrongSmokeBackend.godot.dispatcher.requiredSmoke.dispatcherBackend = "gd-reference";
assert.throws(
  () => validateCommercialManifest(wrongSmokeBackend),
  /web-wasm-cpp/,
);

const missingDispatcherArtifact = JSON.parse(JSON.stringify(sample));
delete missingDispatcherArtifact.godot.dispatcher.artifact;
assert.throws(
  () => validateCommercialManifest(missingDispatcherArtifact),
  /dispatcher artifact/,
);

const wrongDispatcherArtifactHash = JSON.parse(JSON.stringify(sample));
wrongDispatcherArtifactHash.godot.dispatcher.artifact.sha256 = "not-a-sha";
assert.throws(
  () => validateCommercialManifest(wrongDispatcherArtifactHash),
  /dispatcher artifact/,
);

console.log("小游戏商业 manifest 合同回归通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function fileSha256(filePath) {
  return require("node:crypto").createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
