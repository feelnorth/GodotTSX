import assert from "node:assert/strict";
import {
  assertNativeRuntimeEngineImplemented,
  createJsBundleManifest,
  createRuntimeSnapshot,
  getNativeRuntimeBackendCapabilities,
  validateJsBundleManifest,
  validateRuntimeBackendDescriptor,
} from "../dist/js-core/index.js";

const manifest = createJsBundleManifest({
  name: "puerts-basketball",
  entry: "entry.js",
  factory: "createGodotJsBehaviourHost",
  moduleFormat: "commonjs",
  resources: ["entry.js", "JSGameManager.js", "JSBallBehaviour.js"],
  sourceMap: false,
  runtimeContract: "jsbradge-jsenv-v1",
  supportedBackends: ["quickjs-ng", "wechat-jsvm", "douyin-jsvm", "nodejs"],
  businessLogicOwner: "typescript",
});

assert.deepEqual(validateJsBundleManifest(manifest), []);
assert.deepEqual(validateJsBundleManifest({ ...manifest, entry: "" }), ["entry is required"]);
assert.deepEqual(validateJsBundleManifest({ ...manifest, factory: "createVisualDemo" }), [
  "factory must be createGodotJsBehaviourHost",
]);
assert.deepEqual(validateJsBundleManifest({ ...manifest, businessLogicOwner: "gdscript" }), [
  "businessLogicOwner must be typescript",
]);
assert.deepEqual(validateJsBundleManifest({ ...manifest, supportedBackends: ["bogus"] }), [
  "supportedBackends contains invalid engine bogus",
]);

const nativeSnapshot = createRuntimeSnapshot({
  backend: {
    id: "editor-quickjs-ng",
    kind: "native-embedded",
    engine: "quickjs-ng",
  },
  initialized: true,
  bundleName: "puerts-basketball",
  instanceCount: 2,
  recentLogs: [],
});

assert.deepEqual(validateRuntimeBackendDescriptor(nativeSnapshot.backend), []);
assert.equal(nativeSnapshot.backend.kind, "native-embedded");
assert.equal(nativeSnapshot.initialized, true);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "wechat",
  kind: "native-embedded",
  engine: "wechat-jsvm",
}), ["engine wechat-jsvm is only valid for minigame-host"]);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "native-bogus",
  kind: "native-embedded",
  engine: "bogus",
}), ["backend.engine is invalid"]);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "native-v8-design",
  kind: "native-embedded",
  engine: "v8",
}), []);

const nativeCapabilities = getNativeRuntimeBackendCapabilities();
assert.deepEqual(
  nativeCapabilities.map((capability) => [
    capability.engine,
    capability.implemented,
    capability.commercialSelectable,
    capability.selectionPolicy,
  ]),
  [
    ["quickjs-ng", true, true, "default-native-commercial"],
    ["v8", true, false, "no-fallback"],
    ["javascriptcore", true, false, "no-fallback"],
  ],
);
assert.equal(nativeCapabilities[0].defaultEngine, true);
assert.match(nativeCapabilities[1].reason, /JSBRADGE_WITH_V8/i);
assert.match(nativeCapabilities[1].reason, /Puerts backend-v8/i);
assert.match(nativeCapabilities[1].reason, /target evidence/i);
assert.match(nativeCapabilities[2].reason, /Apple target platforms/i);
assert.match(nativeCapabilities[2].reason, /system JavaScriptCore framework/i);
assert.match(nativeCapabilities[2].reason, /target evidence/i);
assert.deepEqual(assertNativeRuntimeEngineImplemented("quickjs-ng"), {
  ok: true,
  engine: "quickjs-ng",
  selectionPolicy: "default-native-commercial",
});
assert.deepEqual(assertNativeRuntimeEngineImplemented("v8"), {
  ok: true,
  engine: "v8",
  selectionPolicy: "no-fallback",
});
assert.deepEqual(assertNativeRuntimeEngineImplemented("javascriptcore"), {
  ok: true,
  engine: "javascriptcore",
  selectionPolicy: "no-fallback",
});

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "wechat",
  kind: "minigame-host",
  engine: "wechat-jsvm",
}), []);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "douyin",
  kind: "minigame-host",
  engine: "douyin-jsvm",
}), []);

assert.deepEqual(validateRuntimeBackendDescriptor({
  id: "node",
  kind: "node-dev",
  engine: "nodejs",
}), []);

console.log("JS runtime backend contract regression passed.");
