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
  assertNoEmbeddedJsEngineArtifacts,
};
