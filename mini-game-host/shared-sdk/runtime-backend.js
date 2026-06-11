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
  const dependencyStatuses = readNativeRuntimeDependencyStatuses();
  return {
    editor: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-editor-commercial-runtime", "", dependencyStatuses),
      nodejs: nativeCapability("nodejs", false, "external-dev-process", "test:node-dev-backend-contract", "planned-dev-only", dependencyStatuses),
    },
    windows: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-windows-embedded-export", "", dependencyStatuses),
      v8: nativeCapability("v8", true, "gdextension-dynamic-library", "test:native-v8-runtime", "", dependencyStatuses),
    },
    android: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-shared-object", "test:godot-android-embedded-export", "", dependencyStatuses),
      v8: nativeCapability("v8", true, "gdextension-shared-object", "test:native-v8-runtime", "", dependencyStatuses),
    },
    ios: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-static-or-framework-library", "test:godot-ios-embedded-export", "", dependencyStatuses),
      javascriptCore: nativeCapability("javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime", "", dependencyStatuses),
    },
    macos: {
      quickjsNg: nativeCapability("quickjs-ng", true, "gdextension-dynamic-library", "test:godot-macos-embedded-export", "", dependencyStatuses),
      javascriptCore: nativeCapability("javascriptcore", true, "system-framework", "test:native-javascriptcore-runtime", "", dependencyStatuses),
    },
  };
}

function nativeCapability(engine, implemented, artifactKind, buildGate, status, dependencyStatuses) {
  const dependencyStatus = dependencyStatuses[engine] || "missing";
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

function readNativeRuntimeDependencyStatuses() {
  const fallback = {
    "quickjs-ng": "present",
    v8: "missing",
    javascriptcore: "missing",
    nodejs: "missing",
  };
  if (!isNodeCommonJsRuntime()) {
    return fallback;
  }
  try {
    const fs = requireNodeBuiltin("fs");
    const path = requireNodeBuiltin("path");
    const reportPath = path.resolve(
      __dirname,
      "..",
      "..",
      ".generated-checks",
      "native-runtime-backend-dependencies",
      "native-runtime-backend-dependencies.json",
    );
    if (!fs.existsSync(reportPath)) {
      return fallback;
    }
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    return {
      ...fallback,
      "quickjs-ng": dependencyStatusFromReport(report, "quickjs-ng", fallback["quickjs-ng"]),
      v8: dependencyStatusFromReport(report, "v8", fallback.v8),
      javascriptcore: dependencyStatusFromReport(report, "javascriptcore", fallback.javascriptcore),
    };
  } catch {
    return fallback;
  }
}

function isNodeCommonJsRuntime() {
  return (
    typeof process === "object" &&
    process !== null &&
    process.versions &&
    typeof process.versions.node === "string" &&
    typeof module === "object" &&
    module !== null &&
    typeof module.require === "function" &&
    typeof __dirname === "string"
  );
}

function requireNodeBuiltin(name) {
  const protocol = "node" + ":";
  return module.require(protocol + name);
}

function dependencyStatusFromReport(report, engine, fallback) {
  const status = report && report.engines && report.engines[engine] && report.engines[engine].dependencyStatus;
  return status === "present" ? "present" : fallback;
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
