#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const shared = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
const wechat = fs.readFileSync(path.join(root, "wechat-host/godot-typed-abi-adapter.js"), "utf8");
const douyin = fs.readFileSync(path.join(root, "douyin-host/godot-typed-abi-adapter.js"), "utf8");
const manifestSource = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/commercial-manifest.js"), "utf8");
const wechatGame = fs.readFileSync(path.join(root, "wechat-host/game.js"), "utf8");
const douyinGame = fs.readFileSync(path.join(root, "douyin-host/game.js"), "utf8");
const webDispatcher = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd"), "utf8");
const webBasketballScene = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");
const nativeRuntimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");

assert.match(shared, /class TypedAbiBufferPool/);
assert.match(shared, /encodeTypedMethodCall/);
assert.match(shared, /registerCommercialSceneObject/);
assert.match(shared, /dispatchTypedSceneCommand/);
assert.doesNotMatch(shared, /dispatchTypedBasketballCommand/);
assert.match(shared, /Uint32Array/);
assert.match(shared, /Float64Array/);
assert.match(shared, /jsbradge_typed_dispatch/);
assert.doesNotMatch(shared, /papi\.object\.call/);
assert.match(wechat, /createWechatTypedAbiBridge/);
assert.match(douyin, /createDouyinTypedAbiBridge/);
assert.match(wechatGame, /typedBridge/);
assert.match(douyinGame, /__jsbradgeDouyinTypedAbiBridge/);
assert.match(manifestSource, /jsbradge-typed-abi-v1/);
assert.match(manifestSource, /typed-abi-smoke-passed/);
assert.doesNotMatch(manifestSource, /jsbradge-papi-dispatch-v1/);
assert.match(webDispatcher, /dispatcher_backend\s*:=\s*"web-wasm-typed-abi"/);
assert.match(
  nativeRuntimeSource,
  /dispatcher_backend\s*!=\s*"web-wasm-typed-abi"[\s\S]*dispatcher_backend\s*=\s*"web-wasm-typed-abi"/,
  "Web dispatcher-only initialization must accept web-wasm-typed-abi without falling back to web-wasm-cpp.",
);
assert.doesNotMatch(
  webBasketballScene,
  /dispatcher_backend\s*=\s*"web-wasm-cpp"/,
  "Basketball Web scene must not override the commercial typed ABI dispatcher back to the legacy web-wasm-cpp label.",
);

const {
  TypedAbiBufferPool,
  createTypedAbiBridge,
  dispatchTypedSceneCommand,
  encodeTypedMethodCall,
  registerCommercialSceneObject,
} = require("../mini-game-host/shared-sdk/godot-typed-abi.js");
const {
  REQUIRED_WEB_TYPED_ABI_SMOKE,
  createCommercialManifest,
  validateCommercialManifest,
} = require("../mini-game-host/shared-sdk/commercial-manifest.js");

const pool = new TypedAbiBufferPool();
const encoded = encodeTypedMethodCall(pool, 1003, 3001, 42, [{ x: 0, y: 7.5, z: -12 }]);
assert.equal(encoded.header[0], 1003);
assert.equal(encoded.header[1], 3001);
assert.equal(encoded.header[2], 42);
assert.equal(encoded.header[3], 1);
assert.equal(encoded.header[4], 20);
assert.equal(encoded.numbers[1], 7.5);

const encodedValueTypes = encodeTypedMethodCall(pool, 1002, 3011, 42, [
  { x: 12, y: 34 },
  { r: 0.1, g: 0.2, b: 0.3, a: 0.4 },
]);
assert.equal(encodedValueTypes.header[4], 19);
assert.equal(encodedValueTypes.numbers[0], 12);
assert.equal(encodedValueTypes.numbers[1], 34);
assert.equal(encodedValueTypes.header[5], 21);
assert.equal(encodedValueTypes.numbers[3], 0.1);
assert.equal(encodedValueTypes.numbers[4], 0.2);
assert.equal(encodedValueTypes.numbers[5], 0.3);
assert.equal(encodedValueTypes.numbers[6], 0.4);

for (const token of [
  "PACKED_BYTE_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
]) {
  assert.match(shared, new RegExp(`\\b${token}\\b`), `mini-game typed ABI must define ${token}`);
}

const encodedPackedByte = encodeTypedMethodCall(pool, 1002, 3012, 42, [new Uint8Array([1, 2, 3])]);
assert.equal(encodedPackedByte.header[4], 109);
assert.equal(encodedPackedByte.objects[0] instanceof Uint8Array, true);
const encodedPackedInt64 = encodeTypedMethodCall(pool, 1002, 3013, 42, [new BigInt64Array([1n, 2n])]);
assert.equal(encodedPackedInt64.header[4], 116);
assert.equal(encodedPackedInt64.objects[0] instanceof BigInt64Array, true);
const encodedPackedString = encodeTypedMethodCall(pool, 1002, 3014, 42, [{ __godotType: "PackedStringArray", values: ["a", "b"] }]);
assert.equal(encodedPackedString.header[4], 117);
assert.deepEqual(encodedPackedString.objects[0], { __godotType: "PackedStringArray", values: ["a", "b"] });
const encodedPackedVector2 = encodeTypedMethodCall(pool, 1002, 3015, 42, [{ __godotType: "PackedVector2Array", values: [{ x: 1, y: 2 }] }]);
assert.equal(encodedPackedVector2.header[4], 113);
const encodedPackedVector4 = encodeTypedMethodCall(pool, 1002, 3017, 42, [{ __godotType: "PackedVector4Array", values: [{ x: 1, y: 2, z: 3, w: 4 }] }]);
assert.equal(encodedPackedVector4.header[4], 118);
const encodedPackedColor = encodeTypedMethodCall(pool, 1002, 3016, 42, [{ __godotType: "PackedColorArray", values: [{ r: 1, g: 0, b: 0, a: 1 }] }]);
assert.equal(encodedPackedColor.header[4], 115);

const dispatchCalls = [];
const bridge = createTypedAbiBridge({
  dispatcher: {
    jsbradge_typed_dispatch(payload) {
      dispatchCalls.push(payload);
      return { ok: true, value: "typed-ok" };
    },
  },
});
assert.equal(bridge.callTypedMethod(1003, 42, 3001, [{ x: 1, y: 2, z: 3 }]), "typed-ok");
assert.equal(dispatchCalls.length, 1);
assert.equal(dispatchCalls[0].header[1], 3001);
assert.deepEqual(
  registerCommercialSceneObject(bridge.registry, "scene_root", {
    className: "Node3D",
    nodePath: "/root/Main/SceneRoot",
    methods: { get_node: 3002 },
  }),
  {
    handle: "scene_root",
    className: "Node3D",
    nodePath: "/root/Main/SceneRoot",
    methods: { get_node: 3002 },
    properties: {},
  },
);
assert.deepEqual(dispatchTypedSceneCommand(bridge.registry, { target: "scene_root", methodId: 3002 }), {
  ok: true,
  dispatcherContract: "web-wasm-typed-abi",
  target: "scene_root",
  methodId: 3002,
});

assert.deepEqual(REQUIRED_WEB_TYPED_ABI_SMOKE, {
  op: "typed.method.call",
  target: "BasketballController",
  dispatcherBackend: "web-wasm-typed-abi",
  result: "typed-abi-smoke-passed",
});

const manifest = createCommercialManifest({
  platform: "wechat",
  runtimeBackend: { kind: "minigame-host", engine: "wechat-jsvm", embeddedJsEngineIncluded: false },
  scriptBusinessOwner: "typescript",
  tsBundle: { digest: "a".repeat(64) },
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
      },
    },
  },
  renderStrategy: { mode: "godot-webgl-direct" },
});
assert.equal(manifest.godot.dispatcher.backend, "web-wasm-typed-abi");
assert.equal(manifest.godot.dispatcher.contract, "jsbradge-typed-abi-v1");
assert.doesNotThrow(() => validateCommercialManifest(manifest));

(async () => {
  const { createWechatTypedAbiBridge } = await import("../wechat-host/godot-typed-abi-adapter.js");
  const { createDouyinTypedAbiBridge } = await import("../douyin-host/godot-typed-abi-adapter.js");
  const wechatBridge = createWechatTypedAbiBridge({ dispatcher: { jsbradge_typed_dispatch() {} } });
  const douyinBridge = createDouyinTypedAbiBridge({ dispatcher: { jsbradge_typed_dispatch() {} } });
  assert.equal(typeof wechatBridge.callTypedMethod, "function");
  assert.equal(typeof douyinBridge.callTypedMethod, "function");
  assert.deepEqual(wechatBridge.registry, {});
  assert.deepEqual(douyinBridge.registry, {});
  const wechatRegistry = {};
  const douyinRegistry = {};
  assert.deepEqual(createWechatTypedAbiBridge({ dispatcher: { jsbradge_typed_dispatch() {} }, registry: wechatRegistry }).registry, wechatRegistry);
  assert.deepEqual(createDouyinTypedAbiBridge({ dispatcher: { jsbradge_typed_dispatch() {} }, registry: douyinRegistry }).registry, douyinRegistry);
  console.log("Mini-game typed ABI regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
