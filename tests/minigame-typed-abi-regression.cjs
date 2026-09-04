#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sharedSource = read("mini-game-host/shared-sdk/godot-typed-abi.js");
const manifestSource = read("mini-game-host/shared-sdk/commercial-manifest.js");
const wechatAdapter = read("wechat-host/godot-typed-abi-adapter.js");
const douyinAdapter = read("douyin-host/godot-typed-abi-adapter.js");
const nativeSource = read("native/jsbradge_runtime/web/jsbradge_typed_abi_v2.cpp");

for (const token of [
  "jsbradge_typed_abi_version",
  "jsbradge_typed_abi_capabilities",
  "jsbradge_typed_abi_dispatch_v2",
  "jsbradge_typed_abi_resume_v2",
  "jsbradge_typed_abi_discard_v2",
  "jsbradge_typed_container_batch_read",
  "jsbradge_typed_container_batch_write",
]) {
  assert.match(sharedSource, new RegExp(token));
  assert.match(nativeSource, new RegExp(token));
}
assert.match(sharedSource, /RELEASE:\s*12/);
assert.match(nativeSource, /JSB_TYPED_CONTAINER_RELEASE/);
assert.doesNotMatch(nativeSource, /int32_t\s+jsbradge_typed_container_release\s*\(/);
assert.match(sharedSource, /class GodotArrayRef/);
assert.match(sharedSource, /class GodotDictionaryRef/);
assert.match(sharedSource, /WebAssembly\.Memory/);
assert.doesNotMatch(sharedSource, /\["object"\]|dispatchTypedSceneCommand|jsbradge_typed_dispatch\b/);
assert.doesNotMatch(sharedSource, /JSON\.stringify\([\s\S]{0,80}typed/i);
assert.match(manifestSource, /jsbradge-typed-abi-v2/);
assert.doesNotMatch(manifestSource, /jsbradge-typed-abi-v1|requiredSmoke/);
assert.match(wechatAdapter, /createWechatTypedAbiBridge/);
assert.match(douyinAdapter, /createDouyinTypedAbiBridge/);

const {
  TYPED_ABI_V2_REQUIRED_CAPABILITIES,
  TYPED_ABI_V2_VERSION,
  createTypedAbiBridge,
  registerCommercialSceneObject,
} = require("../mini-game-host/shared-sdk/godot-typed-abi.js");
const { createCommercialManifest, validateCommercialManifest } = require("../mini-game-host/shared-sdk/commercial-manifest.js");

assert.equal(TYPED_ABI_V2_VERSION, 2);
assert.equal(TYPED_ABI_V2_REQUIRED_CAPABILITIES, 0xff);

const wasmModule = createMockWasmModule();
const bridge = createTypedAbiBridge({ module: wasmModule });
assert.equal(bridge.abiContract, "jsbradge-typed-abi-v2");
assert.equal(bridge.callTypedMethod(1026, 0, 213012, [1]), true);
assert.deepEqual(
  registerCommercialSceneObject(bridge.registry, "scene_root", {
    className: "Node3D",
    nodePath: "/root/Main/SceneRoot",
    objectHandle: 42,
  }),
  {
    handle: "scene_root",
    className: "Node3D",
    nodePath: "/root/Main/SceneRoot",
    objectHandle: 42,
  },
);

const sample = createCommercialManifest({
  platform: "wechat",
  project: {
    id: "typed-abi-v2-regression",
    configSha256: "f".repeat(64),
    mainScene: "res://scenes/main.tscn",
  },
  commercialProbe: {
    probeId: "typed-abi-v2-regression",
    event: "ready",
    handler: "run",
    targetType: "Node3D",
    expectedResult: "passed",
  },
  webExportMetadataSha256: "d".repeat(64),
  runtimeBackend: { kind: "minigame-host", engine: "wechat-jsvm", embeddedJsEngineIncluded: false },
  scriptBusinessOwner: "typescript",
  tsBundle: { digest: "a".repeat(64) },
  scriptSlotsIncluded: true,
  godot: {
    mainScene: "res://scenes/main.tscn",
    mainPack: "godot/index.pck",
    dispatcher: {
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
        dispatcherBackend: "web-wasm-typed-abi",
        dispatcherContract: "jsbradge-typed-abi-v2",
      },
    },
  },
  renderStrategy: { mode: "godot-webgl-direct" },
});
assert.equal(sample.godot.dispatcher.contract, "jsbradge-typed-abi-v2");
assert.doesNotThrow(() => validateCommercialManifest(sample));

Promise.all([
  import("../wechat-host/godot-typed-abi-adapter.js"),
  import("../douyin-host/godot-typed-abi-adapter.js"),
]).then(([wechat, douyin]) => {
  assert.equal(wechat.createWechatTypedAbiBridge({ module: wasmModule }).abiVersion, 2);
  assert.equal(douyin.createDouyinTypedAbiBridge({ module: wasmModule }).abiVersion, 2);
  console.log("Mini-game typed ABI v2 regression passed.");
}).catch(error => {
  console.error(error);
  process.exit(1);
});

function createMockWasmModule() {
  const memory = new WebAssembly.Memory({ initial: 2 });
  let cursor = 1024;
  return {
    runtimeId: 7,
    wasmMemory: memory,
    _malloc(size) {
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + size;
      return pointer;
    },
    _free() {},
    jsbradge_typed_abi_version: () => 2,
    jsbradge_typed_abi_capabilities: () => 0xff,
    jsbradge_typed_abi_runtime_id: () => 7,
    jsbradge_typed_abi_dispatch_v2(runtimeId, requestPointer, requestSize, responsePointer) {
      assert.equal(runtimeId, 7);
      const view = new DataView(memory.buffer);
      assert.equal(view.getUint32(requestPointer, true), 0x3242534a);
      assert.ok(requestSize >= 128);
      view.setUint32(responsePointer, 0x3242534a, true);
      view.setUint32(responsePointer + 4, 2, true);
      view.setInt32(responsePointer + 8, 0, true);
      view.setUint32(responsePointer + 16, 32, true);
      view.setUint32(responsePointer + 28, 96, true);
      view.setUint32(responsePointer + 32, 1, true);
      view.setFloat64(responsePointer + 64, 1, true);
      return 0;
    },
    jsbradge_typed_container_batch_read: () => 0,
    jsbradge_typed_container_batch_write: () => 0,
    jsbradge_typed_abi_resume_v2: () => 0,
    jsbradge_typed_abi_discard_v2: () => 0,
  };
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
