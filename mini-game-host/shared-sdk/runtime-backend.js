"use strict";

const FORBIDDEN_NATIVE_ENGINE_PATTERNS = [
  /quickjs/i,
  /quickjs-ng/i,
  /libqjs/i,
  /v8_context_snapshot/i,
  /libv8/i,
  /javascriptcore/i,
  /jsbradge_runtime\.(dll|so|dylib|a)$/i,
];

function createMiniGameRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const bundleName = String(options && options.bundleName ? options.bundleName : "");
  if (platform !== "wechat" && platform !== "douyin") {
    throw new Error(`unsupported_minigame_platform:${platform}`);
  }
  if (!bundleName) {
    throw new Error("bundleName is required");
  }
  return {
    id: platform === "wechat" ? "wechat-minigame" : "douyin-minigame",
    kind: "minigame-host",
    engine: platform === "wechat" ? "wechat-jsvm" : "douyin-jsvm",
    backend: {
      id: platform === "wechat" ? "wechat-minigame" : "douyin-minigame",
      kind: "minigame-host",
      engine: platform === "wechat" ? "wechat-jsvm" : "douyin-jsvm",
    },
    bundleName,
    embeddedJsEngineIncluded: false,
    runtimeContract: "jsbradge-jsenv-v1",
  };
}

function createNativeRuntimeBackendManifest(options) {
  const platform = String(options && options.platform ? options.platform : "");
  const requestedEngine = String(options && options.engine ? options.engine : "quickjs-ng");
  if (!/^(editor|windows|android|ios|macos)$/.test(platform)) {
    throw new Error(`unsupported_native_platform:${platform}`);
  }
  const matrix = createNativeRuntimeCapabilityMatrix();
  const availableByPlatform = {
    editor: Object.values(matrix.editor).map(entry => entry.engine),
    windows: Object.values(matrix.windows).map(entry => entry.engine),
    android: Object.values(matrix.android).map(entry => entry.engine),
    ios: Object.values(matrix.ios).map(entry => entry.engine),
    macos: Object.values(matrix.macos).map(entry => entry.engine),
  };
  const availableEngines = availableByPlatform[platform];
  if (!availableEngines.includes(requestedEngine)) {
    throw new Error(`unsupported_native_engine:${platform}:${requestedEngine}`);
  }
  const capability = Object.values(matrix[platform]).find(entry => entry.engine === requestedEngine);
  if (!capability || capability.implemented !== true) {
    throw createNativeBackendSelectionError("native_engine_not_implemented", platform, requestedEngine, availableEngines, capability);
  }
  return {
    id: `${platform}-${requestedEngine}`,
    platform,
    kind: "native-embedded",
    engine: requestedEngine,
    requestedEngine,
    availableEngines,
    embeddedJsEngineIncluded: requestedEngine !== "nodejs",
    runtimeContract: "jsbradge-jsenv-v1",
    commercialSelectable: capability.commercialSelectable,
    artifactKind: capability.artifactKind,
    buildGate: capability.buildGate,
    selectionPolicy: capability.selectionPolicy,
    fallbackAllowed: capability.fallbackAllowed,
    fallbackApplied: false,
  };
}

function createNativeRuntimeCapabilityMatrix() {
  return {
    editor: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-editor-commercial-runtime"),
      nodejs: nativeCapability("nodejs", false, "external-dev-process", "test:node-dev-backend-contract", "planned-dev-only"),
    },
    windows: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-windows-embedded-export"),
      v8: nativeCapability("v8", true, "gdextension-dynamic-library", "test:native-v8-runtime"),
    },
    android: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-shared-object", "test:godot-android-embedded-export"),
      v8: nativeCapability("v8", true, "gdextension-shared-object", "test:native-v8-runtime"),
    },
    ios: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-static-or-framework-library", "test:godot-ios-embedded-export"),
      javascriptCore: nativeCapability("javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime"),
    },
    macos: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-macos-embedded-export"),
      javascriptCore: nativeCapability("javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime"),
    },
  };
}

function nativeCapability(engine, implemented, artifactKind, buildGate, status) {
  const dependencyStatus = engine === "quickjs-ng" || engine === "javascriptcore" ? "present" : "missing";
  return {
    engine,
    implemented,
    status: status || (implemented ? "implemented" : "not-implemented"),
    commercialSelectable: implemented === true && dependencyStatus === "present",
    artifactKind,
    buildGate,
    dependencyProbe: "native-runtime-backend-dependencies",
    dependencyGate: "test:native-runtime-backend-dependencies",
    dependencyStatus,
    selectionPolicy: "no-fallback",
    fallbackAllowed: false,
  };
}

function createNativeBackendSelectionError(code, platform, engine, availableEngines, capability) {
  const error = new Error(`${code}:${platform}:${engine}`);
  error.code = code;
  error.platform = platform;
  error.engine = engine;
  error.availableEngines = availableEngines.slice();
  error.selectionPolicy = "no-fallback";
  error.fallbackAllowed = false;
  error.fallbackApplied = false;
  if (capability) {
    error.status = capability.status;
    error.commercialSelectable = capability.commercialSelectable;
    error.artifactKind = capability.artifactKind;
    error.buildGate = capability.buildGate;
    error.dependencyProbe = capability.dependencyProbe;
    error.dependencyGate = capability.dependencyGate;
    error.dependencyStatus = capability.dependencyStatus;
  }
  return error;
}

function assertNoEmbeddedJsEngineArtifacts(files) {
  for (const file of files) {
    for (const pattern of FORBIDDEN_NATIVE_ENGINE_PATTERNS) {
      if (pattern.test(file)) {
        throw new Error(`embedded_js_engine_artifact_forbidden:${file}`);
      }
    }
  }
}

module.exports = {
  createMiniGameRuntimeBackendManifest,
  createNativeRuntimeBackendManifest,
  createNativeRuntimeCapabilityMatrix,
  assertNoEmbeddedJsEngineArtifacts,
};
