#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const currentHead = require("node:child_process")
  .execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" })
  .trim();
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
  assert.deepEqual(manifest.commercialManifest.godot.dispatcher.sourceAudit, {
    schemaVersion: 1,
    generatedBy: `tools/package-${id}-minigame/package-${id}-minigame.cjs`,
    sourceCommit: currentHead,
    artifactTarget: "godot/jsbradge_runtime.wasm",
    artifactSha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", `${id === "wechat" ? "wechatgame" : "douyingame"}`, "godot", "jsbradge_runtime.wasm")),
    artifactBytes: fs.statSync(path.join(root, "godot-js-bridge-demo", "build", `${id === "wechat" ? "wechatgame" : "douyingame"}`, "godot", "jsbradge_runtime.wasm")).size,
    webExportMetadataSource: "godot-js-bridge-demo/build/web/jsbradge.web-export.json",
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", `${id === "wechat" ? "wechatgame" : "douyingame"}`, "godot", "jsbradge.web-export.json")),
    ...expectedMainPackAudit(manifest, id),
    tsBundleDigest: manifest.commercialManifest.typescript.tsBundleDigest,
    dispatcherBackend: "web-wasm-cpp",
    requiredSmoke: {
      op: "papi.node.get",
      target: "BasketballController",
      dispatcherBackend: "web-wasm-cpp",
      result: "ok",
    },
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
      sourceAudit: {
        schemaVersion: 1,
        generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
        sourceCommit: "1".repeat(40),
        artifactTarget: "godot/jsbradge_runtime.wasm",
        artifactSha256: "b".repeat(64),
        artifactBytes: 2557726,
        webExportMetadataSource: "godot-js-bridge-demo/build/web/jsbradge.web-export.json",
        webExportMetadataTarget: "godot/jsbradge.web-export.json",
        webExportMetadataSha256: "d".repeat(64),
        mainPackTarget: "godot/index.pck",
        mainPackSha256: "e".repeat(64),
        mainPackBytes: 12572500,
        mainPackPackaging: "remote",
        tsBundleDigest: "a".repeat(64),
        dispatcherBackend: "web-wasm-cpp",
        requiredSmoke: {
          op: "papi.node.get",
          target: "BasketballController",
          dispatcherBackend: "web-wasm-cpp",
          result: "ok",
        },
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

const missingDispatcherSourceAudit = JSON.parse(JSON.stringify(sample));
delete missingDispatcherSourceAudit.godot.dispatcher.sourceAudit;
assert.throws(
  () => validateCommercialManifest(missingDispatcherSourceAudit),
  /dispatcher sourceAudit/,
);

const mismatchedDispatcherSourceAuditBackend = JSON.parse(JSON.stringify(sample));
mismatchedDispatcherSourceAuditBackend.godot.dispatcher.sourceAudit.dispatcherBackend = "gd-reference";
assert.throws(
  () => validateCommercialManifest(mismatchedDispatcherSourceAuditBackend),
  /web-wasm-cpp/,
);

const mismatchedDispatcherSourceAuditTsDigest = JSON.parse(JSON.stringify(sample));
mismatchedDispatcherSourceAuditTsDigest.godot.dispatcher.sourceAudit.tsBundleDigest = "f".repeat(64);
assert.throws(
  () => validateCommercialManifest(mismatchedDispatcherSourceAuditTsDigest),
  /TS bundle digest/,
);

console.log("小游戏商业 manifest 合同回归通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function fileSha256(filePath) {
  return require("node:crypto").createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function expectedMainPackAudit(manifest, id) {
  const target = id === "wechat" ? manifest.commercialManifest.godot.mainPack : "godot/index.bin";
  const asset = manifest.assets.find(item => item.target === target);
  assert.ok(asset, `${id} package must include main pack asset manifest: ${target}`);
  return {
    mainPackTarget: target,
    mainPackSha256: asset.sha256,
    mainPackBytes: asset.size,
    mainPackPackaging: asset.packaging,
  };
}
