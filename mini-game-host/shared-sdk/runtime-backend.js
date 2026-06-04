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
    throw new Error(`native_engine_not_implemented:${platform}:${requestedEngine}`);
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
  };
}

function createNativeRuntimeCapabilityMatrix() {
  return {
    editor: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      nodejs: { engine: "nodejs", implemented: false },
    },
    windows: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      v8: { engine: "v8", implemented: false },
    },
    android: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      v8: { engine: "v8", implemented: false },
    },
    ios: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      javascriptCore: { engine: "javascriptcore", implemented: false },
    },
    macos: {
      quickjsNg: { engine: "quickjs-ng", implemented: true },
      javascriptCore: { engine: "javascriptcore", implemented: false },
    },
  };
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
